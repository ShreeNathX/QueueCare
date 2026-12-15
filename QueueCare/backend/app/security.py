import hashlib
import hmac
import secrets
from datetime import datetime, timedelta, timezone

from fastapi import Cookie, Depends, Header, HTTPException, Request, Response, status
from sqlalchemy import delete, select
from sqlalchemy.orm import Session

from app.config import settings
from app.database import get_session
from app.models import StaffSession, StaffUser
from app.rate_limit import check_staff_login_limit, clear_staff_login_failures, record_failed_staff_login


SESSION_COOKIE_NAME = "queuecare_session"
SESSION_DURATION = timedelta(hours=12)
PASSWORD_ITERATIONS = 600_000


def hash_password(password: str) -> str:
    salt = secrets.token_bytes(16)
    digest = hashlib.pbkdf2_hmac(
        "sha256", password.encode("utf-8"), salt, PASSWORD_ITERATIONS
    )
    return f"pbkdf2_sha256${PASSWORD_ITERATIONS}${salt.hex()}${digest.hex()}"


def verify_password(password: str, encoded: str) -> bool:
    try:
        algorithm, iterations_text, salt_hex, digest_hex = encoded.split("$", 3)
        if algorithm != "pbkdf2_sha256":
            return False
        iterations = int(iterations_text)
        if iterations < 100_000 or iterations > 1_000_000:
            return False
        expected = bytes.fromhex(digest_hex)
        calculated = hashlib.pbkdf2_hmac(
            "sha256", password.encode("utf-8"), bytes.fromhex(salt_hex), iterations
        )
    except (ValueError, TypeError):
        return False
    return hmac.compare_digest(calculated, expected)


def hash_session_token(token: str) -> str:
    return hashlib.sha256(token.encode("utf-8")).hexdigest()


def create_staff_session(
    session: Session,
    staff_user: StaffUser,
    response: Response,
) -> str:
    session_token = secrets.token_urlsafe(48)
    csrf_token = secrets.token_urlsafe(32)
    now = datetime.now(timezone.utc)
    expires_at = now + SESSION_DURATION
    session.execute(delete(StaffSession).where(StaffSession.expires_at <= now))
    # Store only a digest server-side; the raw session token is sent in the HTTP-only cookie.
    session.add(
        StaffSession(
            user_id=staff_user.id,
            token_hash=hash_session_token(session_token),
            csrf_token=csrf_token,
            expires_at=expires_at,
        )
    )
    session.commit()
    response.set_cookie(
        SESSION_COOKIE_NAME,
        session_token,
        max_age=int(SESSION_DURATION.total_seconds()),
        expires=expires_at,
        path="/api",
        secure=settings.app_env == "production",
        httponly=True,
        samesite="lax",
    )
    return csrf_token


def clear_staff_cookie(response: Response) -> None:
    response.delete_cookie(
        SESSION_COOKIE_NAME,
        path="/api",
        secure=settings.app_env == "production",
        httponly=True,
        samesite="lax",
    )


async def require_bootstrap_token(
    request: Request,
    x_staff_token: str = Header(default=""),
) -> None:
    rate_key = await check_staff_login_limit(request, "initial-administrator-setup")
    if not secrets.compare_digest(x_staff_token, settings.staff_api_token):
        await record_failed_staff_login(request, rate_key)
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="The one-time administrator setup key is invalid.",
        )
    await clear_staff_login_failures(request, rate_key)


def require_staff_session(
    request: Request,
    session: Session = Depends(get_session),
    session_token: str = Cookie(default="", alias=SESSION_COOKIE_NAME),
) -> StaffUser:
    if not session_token or len(session_token) > 128:
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Sign in to continue.")

    staff_session = session.scalar(
        select(StaffSession).where(StaffSession.token_hash == hash_session_token(session_token))
    )
    now = datetime.now(timezone.utc)
    if staff_session is None or staff_session.expires_at <= now:
        if staff_session is not None:
            session.delete(staff_session)
            session.commit()
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Your session has expired. Sign in again.")

    staff_user = session.get(StaffUser, staff_session.user_id)
    if staff_user is None or not staff_user.is_active:
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="This staff account is inactive.")

    request.state.staff_session = staff_session
    return staff_user


def require_csrf_token(
    request: Request,
    staff_user: StaffUser = Depends(require_staff_session),
    x_csrf_token: str = Header(default=""),
) -> StaffUser:
    staff_session: StaffSession = request.state.staff_session
    if not x_csrf_token or not hmac.compare_digest(x_csrf_token, staff_session.csrf_token):
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Refresh this page and try again.",
        )
    return staff_user


def require_admin(staff_user: StaffUser = Depends(require_staff_session)) -> StaffUser:
    if staff_user.role != "admin":
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Administrator access is required.")
    return staff_user
