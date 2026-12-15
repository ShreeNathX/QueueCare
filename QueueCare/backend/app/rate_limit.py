import hashlib

from fastapi import Depends, HTTPException, Request, status
from redis.asyncio import Redis

from app.config import settings
from app.tenancy import require_configured_clinic_id


def staff_login_key(request: Request, email: str) -> str:
    client_ip = request.client.host if request.client else "unknown"
    email_digest = hashlib.sha256(email.encode("utf-8")).hexdigest()[:24]
    return f"queuecare:staff-login:{client_ip}:{email_digest}"


async def check_staff_login_limit(request: Request, email: str) -> str:
    redis: Redis = request.app.state.redis
    key = staff_login_key(request, email)
    attempts = int(await redis.get(key) or 0)
    if attempts >= settings.staff_login_attempt_limit:
        raise HTTPException(
            status_code=status.HTTP_429_TOO_MANY_REQUESTS,
            detail="Too many sign-in attempts. Wait a few minutes and try again.",
            headers={"Retry-After": str(settings.staff_login_window_seconds)},
        )
    return key


async def record_failed_staff_login(request: Request, key: str) -> None:
    redis: Redis = request.app.state.redis
    async with redis.pipeline(transaction=True) as pipeline:
        pipeline.incr(key)
        pipeline.expire(key, settings.staff_login_window_seconds)
        await pipeline.execute()


async def clear_staff_login_failures(request: Request, key: str) -> None:
    redis: Redis = request.app.state.redis
    await redis.delete(key)


async def limit_patient_checkins(
    request: Request,
    clinic_id: str = Depends(require_configured_clinic_id),
) -> None:
    redis: Redis = request.app.state.redis
    client_ip = request.client.host if request.client else "unknown"
    key = f"queuecare:checkin:{clinic_id}:{client_ip}"

    async with redis.pipeline(transaction=True) as pipeline:
        pipeline.incr(key)
        pipeline.expire(key, settings.checkin_rate_window_seconds)
        count, _ = await pipeline.execute()

    if count > settings.checkin_rate_limit:
        raise HTTPException(
            status_code=status.HTTP_429_TOO_MANY_REQUESTS,
            detail="Too many check-ins from this connection. Try again shortly.",
            headers={"Retry-After": str(settings.checkin_rate_window_seconds)},
        )
