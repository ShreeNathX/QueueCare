from fastapi import HTTPException, Query, Request, status
from redis.asyncio import Redis

from app.config import settings


async def limit_patient_checkins(
    request: Request,
    clinic_id: str = Query(default=settings.default_clinic_id, min_length=1, max_length=80),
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
