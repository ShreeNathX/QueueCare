from fastapi import Depends, HTTPException, Request, status
from redis.asyncio import Redis

from app.config import settings
from app.tenancy import require_configured_clinic_id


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
