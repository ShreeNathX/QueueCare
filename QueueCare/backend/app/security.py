import secrets

from fastapi import Header, HTTPException, status

from app.config import settings


def require_staff_token(x_staff_token: str = Header(default="")) -> None:
    if not secrets.compare_digest(x_staff_token, settings.staff_api_token):
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="A valid staff token is required.",
        )
