import hashlib
import secrets
from contextlib import asynccontextmanager
from datetime import datetime, time, timedelta, timezone
from pathlib import Path
from zoneinfo import ZoneInfo

from fastapi import Depends, FastAPI, Header, HTTPException, Query, Request, Response, status
from fastapi.middleware.cors import CORSMiddleware
from fastapi.staticfiles import StaticFiles
from redis.asyncio import Redis
from sqlalchemy import delete, func, select, update
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session
from starlette.concurrency import run_in_threadpool

from app.config import settings
from app.database import get_session
from app.models import AccountState, QueueEntry, StaffSession, StaffUser
from app.rate_limit import (
    check_staff_login_limit,
    clear_staff_login_failures,
    limit_patient_checkins,
    record_failed_staff_login,
)
from app.schemas import (
    AdminBootstrap,
    BootstrapStatus,
    PublicAppConfig,
    PatientCheckInResponse,
    PatientTicketRead,
    QueueEntryCreate,
    QueueEntryRead,
    QueueResponse,
    QueueStatusUpdate,
    StaffLogin,
    StaffPasswordUpdate,
    StaffSessionRead,
    StaffUserCreate,
    StaffUserRead,
    StaffUserUpdate,
)
from app.security import (
    clear_staff_cookie,
    create_staff_session,
    hash_password,
    require_admin,
    require_bootstrap_token,
    require_csrf_token,
    require_staff_session,
    verify_password,
)
from app.tenancy import require_configured_clinic_id


@asynccontextmanager
async def lifespan(application: FastAPI):
    redis = Redis.from_url(settings.redis_url, decode_responses=True)
    try:
        await redis.ping()
        application.state.redis = redis
        yield
    finally:
        await redis.aclose()


is_production = settings.app_env == "production"
app = FastAPI(
    title="QueueCare API",
    version="0.3.0",
    lifespan=lifespan,
    docs_url=None if is_production else "/docs",
    redoc_url=None if is_production else "/redoc",
    openapi_url=None if is_production else "/openapi.json",
)
app.add_middleware(
    CORSMiddleware,
    allow_origins=settings.allowed_origins,
    allow_credentials=False,
    allow_methods=["GET", "POST", "PATCH"],
    allow_headers=["Content-Type", "X-Staff-Token", "X-CSRF-Token", "X-Ticket-Token"],
)


@app.middleware("http")
async def add_security_headers(request: Request, call_next):
    response = await call_next(request)
    response.headers.setdefault("X-Content-Type-Options", "nosniff")
    response.headers.setdefault("X-Frame-Options", "DENY")
    response.headers.setdefault("Referrer-Policy", "strict-origin-when-cross-origin")
    response.headers.setdefault("Permissions-Policy", "camera=(), microphone=(), geolocation=()")
    if request.url.scheme == "https":
        response.headers.setdefault("Strict-Transport-Security", "max-age=15552000")
    if request.url.path.startswith("/api/"):
        response.headers.setdefault("Cache-Control", "no-store")
    return response


def utc_day_bounds() -> tuple[datetime, datetime]:
    clinic_tz = ZoneInfo(settings.clinic_timezone)
    today = datetime.now(clinic_tz).date()
    tomorrow = today + timedelta(days=1)
    start = datetime.combine(today, time.min, tzinfo=clinic_tz).astimezone(timezone.utc)
    end = datetime.combine(tomorrow, time.min, tzinfo=clinic_tz).astimezone(timezone.utc)
    return start, end


def expire_stale_entries(session: Session, clinic_id: str, day_start: datetime) -> None:
    # Close unfinished visits at the clinic's local day boundary before serving today's queue.
    no_shows = session.execute(
        update(QueueEntry)
        .where(
            QueueEntry.clinic_id == clinic_id,
            QueueEntry.created_at < day_start,
            QueueEntry.status.in_(("waiting", "called")),
        )
        .values(status="no_show")
    )
    unfinished_visits = session.execute(
        update(QueueEntry)
        .where(
            QueueEntry.clinic_id == clinic_id,
            QueueEntry.created_at < day_start,
            QueueEntry.status == "in_service",
        )
        .values(status="cancelled")
    )
    if no_shows.rowcount or unfinished_visits.rowcount:
        session.commit()


def current_status_counts(
    session: Session,
    clinic_id: str,
    day_start: datetime,
    day_end: datetime,
) -> dict[str, int]:
    rows = session.execute(
        select(QueueEntry.status, func.count())
        .where(
            QueueEntry.clinic_id == clinic_id,
            QueueEntry.created_at >= day_start,
            QueueEntry.created_at < day_end,
        )
        .group_by(QueueEntry.status)
    ).all()
    return dict(rows)


def waiting_position_subquery(clinic_id: str, day_start: datetime, day_end: datetime):
    # Use the database ID to make positions deterministic when check-ins share a timestamp.
    return (
        select(
            QueueEntry.id.label("entry_id"),
            func.row_number()
            .over(order_by=(QueueEntry.created_at, QueueEntry.id))
            .label("position"),
        )
        .where(
            QueueEntry.clinic_id == clinic_id,
            QueueEntry.status == "waiting",
            QueueEntry.created_at >= day_start,
            QueueEntry.created_at < day_end,
        )
        .subquery()
    )


def recent_average_service_minutes(session: Session, clinic_id: str) -> int:
    durations = session.execute(
        select(QueueEntry.service_started_at, QueueEntry.completed_at)
        .where(
            QueueEntry.clinic_id == clinic_id,
            QueueEntry.status == "completed",
            QueueEntry.service_started_at.is_not(None),
            QueueEntry.completed_at.is_not(None),
        )
        .order_by(QueueEntry.completed_at.desc())
        .limit(50)
    ).all()

    minutes = [
        (completed_at - started_at).total_seconds() / 60
        for started_at, completed_at in durations
        if completed_at > started_at
    ]
    if not minutes:
        return 10
    return max(1, round(sum(minutes) / len(minutes)))


def estimate_wait(
    entry_status: str,
    position: int | None,
    status_counts: dict[str, int],
    average_minutes: int,
) -> int | None:
    if entry_status == "waiting" and position is not None:
        people_ahead = position - 1 + status_counts.get("called", 0) + status_counts.get("in_service", 0)
        return max(0, people_ahead * average_minutes)
    if entry_status in {"called", "in_service"}:
        return 0
    return None


@app.get("/health")
def health() -> dict[str, str]:
    return {"status": "ok"}


@app.get("/api/config", response_model=PublicAppConfig)
def get_public_config() -> PublicAppConfig:
    return PublicAppConfig(
        clinic_id=settings.default_clinic_id,
        clinic_name=settings.clinic_name,
        services=settings.service_options,
    )


@app.get("/health/ready")
async def readiness(request: Request, session: Session = Depends(get_session)) -> dict[str, str]:
    session.scalar(select(1))
    await request.app.state.redis.ping()
    return {"status": "ready", "database": "ok", "cache": "ok"}


def lock_account_state(session: Session) -> AccountState:
    # Serialize bootstrap and account changes so simultaneous requests cannot bypass access rules.
    account_state = session.scalar(
        select(AccountState).where(AccountState.id == 1).with_for_update()
    )
    if account_state is None:
        raise HTTPException(status_code=503, detail="Account setup is unavailable. Retry after the service restarts.")
    return account_state


def staff_session_response(user: StaffUser, csrf_token: str) -> StaffSessionRead:
    return StaffSessionRead(user=user, csrf_token=csrf_token)


# Check unknown emails against a real hash so login timing reveals less about existing accounts.
DUMMY_PASSWORD_HASH = hash_password("QueueCare invalid sign-in timing value")


@app.get("/api/auth/bootstrap-status", response_model=BootstrapStatus)
def get_bootstrap_status(session: Session = Depends(get_session)) -> BootstrapStatus:
    account_state = session.get(AccountState, 1)
    if account_state is None:
        raise HTTPException(status_code=503, detail="Account setup is unavailable. Retry after the service restarts.")
    return BootstrapStatus(required=not account_state.admin_created)


@app.post(
    "/api/auth/bootstrap",
    response_model=StaffSessionRead,
    status_code=status.HTTP_201_CREATED,
)
def bootstrap_administrator(
    admin_data: AdminBootstrap,
    response: Response,
    _authorized: None = Depends(require_bootstrap_token),
    session: Session = Depends(get_session),
) -> StaffSessionRead:
    account_state = lock_account_state(session)
    if account_state.admin_created:
        raise HTTPException(status_code=409, detail="Administrator setup has already been completed.")

    administrator = StaffUser(
        email=admin_data.email,
        full_name=admin_data.full_name,
        password_hash=hash_password(admin_data.password),
        role="admin",
        is_active=True,
    )
    account_state.admin_created = True
    session.add(administrator)
    try:
        session.commit()
    except IntegrityError as error:
        session.rollback()
        raise HTTPException(status_code=409, detail="An account with this email already exists.") from error

    csrf_token = create_staff_session(session, administrator, response)
    return staff_session_response(administrator, csrf_token)


@app.post("/api/auth/login", response_model=StaffSessionRead)
async def login_staff(
    login_data: StaffLogin,
    request: Request,
    response: Response,
    session: Session = Depends(get_session),
) -> StaffSessionRead:
    rate_key = await check_staff_login_limit(request, login_data.email)
    staff_user = session.scalar(select(StaffUser).where(StaffUser.email == login_data.email))
    password_hash = staff_user.password_hash if staff_user is not None else DUMMY_PASSWORD_HASH
    password_matches = await run_in_threadpool(verify_password, login_data.password, password_hash)
    if not password_matches or staff_user is None or not staff_user.is_active:
        await record_failed_staff_login(request, rate_key)
        raise HTTPException(status_code=401, detail="Email or password is incorrect.")

    await clear_staff_login_failures(request, rate_key)
    csrf_token = create_staff_session(session, staff_user, response)
    return staff_session_response(staff_user, csrf_token)


@app.get("/api/auth/session", response_model=StaffSessionRead)
def get_staff_session(
    request: Request,
    staff_user: StaffUser = Depends(require_staff_session),
) -> StaffSessionRead:
    return staff_session_response(staff_user, request.state.staff_session.csrf_token)


@app.post("/api/auth/logout", dependencies=[Depends(require_csrf_token)])
def logout_staff(
    request: Request,
    response: Response,
    session: Session = Depends(get_session),
) -> dict[str, str]:
    session.execute(
        delete(StaffSession).where(StaffSession.id == request.state.staff_session.id)
    )
    session.commit()
    clear_staff_cookie(response)
    return {"status": "signed out"}


@app.get(
    "/api/staff/users",
    response_model=list[StaffUserRead],
    dependencies=[Depends(require_admin)],
)
def list_staff_users(session: Session = Depends(get_session)) -> list[StaffUser]:
    return list(session.scalars(select(StaffUser).order_by(StaffUser.role, StaffUser.full_name)).all())


@app.post(
    "/api/staff/users",
    response_model=StaffUserRead,
    status_code=status.HTTP_201_CREATED,
    dependencies=[Depends(require_admin), Depends(require_csrf_token)],
)
def create_staff_user(
    user_data: StaffUserCreate,
    session: Session = Depends(get_session),
) -> StaffUser:
    lock_account_state(session)
    staff_user = StaffUser(
        email=user_data.email,
        full_name=user_data.full_name,
        password_hash=hash_password(user_data.password),
        role=user_data.role,
        is_active=True,
    )
    session.add(staff_user)
    try:
        session.commit()
    except IntegrityError as error:
        session.rollback()
        raise HTTPException(status_code=409, detail="An account with this email already exists.") from error
    session.refresh(staff_user)
    return staff_user


@app.patch(
    "/api/staff/users/{user_id}",
    response_model=StaffUserRead,
    dependencies=[Depends(require_admin), Depends(require_csrf_token)],
)
def update_staff_user(
    user_id: int,
    user_data: StaffUserUpdate,
    current_admin: StaffUser = Depends(require_admin),
    session: Session = Depends(get_session),
) -> StaffUser:
    changes = user_data.model_dump(exclude_unset=True)
    if not changes:
        raise HTTPException(status_code=422, detail="Choose an account change first.")

    lock_account_state(session)
    staff_user = session.scalar(select(StaffUser).where(StaffUser.id == user_id).with_for_update())
    if staff_user is None:
        raise HTTPException(status_code=404, detail="Staff account was not found.")
    if staff_user.id == current_admin.id and (
        changes.get("is_active") is False
        or (changes.get("role") is not None and changes["role"] != staff_user.role)
    ):
        raise HTTPException(status_code=409, detail="Ask another administrator to change your own access.")

    removes_active_admin = staff_user.role == "admin" and staff_user.is_active and (
        changes.get("is_active") is False or changes.get("role") == "staff"
    )
    if removes_active_admin:
        active_admins = session.scalar(
            select(func.count()).select_from(StaffUser).where(
                StaffUser.role == "admin", StaffUser.is_active.is_(True)
            )
        )
        if active_admins <= 1:
            raise HTTPException(status_code=409, detail="QueueCare needs at least one active administrator.")

    for field, value in changes.items():
        setattr(staff_user, field, value)
    if changes.get("is_active") is False:
        session.execute(delete(StaffSession).where(StaffSession.user_id == staff_user.id))
    session.commit()
    session.refresh(staff_user)
    return staff_user


@app.post(
    "/api/staff/users/{user_id}/password",
    dependencies=[Depends(require_admin), Depends(require_csrf_token)],
)
def reset_staff_password(
    user_id: int,
    password_data: StaffPasswordUpdate,
    request: Request,
    current_admin: StaffUser = Depends(require_admin),
    session: Session = Depends(get_session),
) -> dict[str, str]:
    lock_account_state(session)
    staff_user = session.scalar(select(StaffUser).where(StaffUser.id == user_id).with_for_update())
    if staff_user is None:
        raise HTTPException(status_code=404, detail="Staff account was not found.")

    staff_user.password_hash = hash_password(password_data.password)
    current_session_id = request.state.staff_session.id if staff_user.id == current_admin.id else None
    sessions_to_clear = delete(StaffSession).where(StaffSession.user_id == staff_user.id)
    if current_session_id is not None:
        sessions_to_clear = sessions_to_clear.where(StaffSession.id != current_session_id)
    session.execute(sessions_to_clear)
    session.commit()
    return {"status": "password updated"}


@app.get("/api/queue", response_model=QueueResponse, dependencies=[Depends(require_staff_session)])
def get_queue(
    clinic_id: str = Depends(require_configured_clinic_id),
    limit: int = Query(default=50, ge=1, le=100),
    after_id: int | None = Query(default=None, ge=1),
    session: Session = Depends(get_session),
) -> QueueResponse:
    day_start, day_end = utc_day_bounds()
    expire_stale_entries(session, clinic_id, day_start)
    common_filters = (
        QueueEntry.clinic_id == clinic_id,
        QueueEntry.created_at >= day_start,
        QueueEntry.created_at < day_end,
    )
    positions = waiting_position_subquery(clinic_id, day_start, day_end)
    statement = (
        select(QueueEntry, positions.c.position)
        .outerjoin(positions, QueueEntry.id == positions.c.entry_id)
        .where(
            *common_filters,
            QueueEntry.status.in_(("waiting", "called", "in_service")),
        )
        .order_by(QueueEntry.id)
        .limit(limit + 1)
    )
    if after_id is not None:
        statement = statement.where(QueueEntry.id > after_id)

    rows = session.execute(statement).all()
    has_more = len(rows) > limit
    page = rows[:limit]
    status_counts = current_status_counts(session, clinic_id, day_start, day_end)
    average_minutes = recent_average_service_minutes(session, clinic_id)

    items = [
        QueueEntryRead(
            id=entry.id,
            ticket_code=f"Q-{entry.id:05d}",
            display_name=entry.display_name,
            service=entry.service,
            status=entry.status,
            created_at=entry.created_at,
            eta_minutes=estimate_wait(entry.status, position, status_counts, average_minutes),
        )
        for entry, position in page
    ]
    return QueueResponse(
        items=items,
        next_cursor=page[-1][0].id if has_more and page else None,
        waiting_count=status_counts.get("waiting", 0),
        in_service_count=status_counts.get("in_service", 0),
        average_service_minutes=average_minutes,
    )


@app.post(
    "/api/queue",
    response_model=QueueEntryRead,
    status_code=status.HTTP_201_CREATED,
    dependencies=[Depends(require_csrf_token)],
)
def create_queue_entry(
    entry_data: QueueEntryCreate,
    clinic_id: str = Depends(require_configured_clinic_id),
    session: Session = Depends(get_session),
) -> QueueEntryRead:
    display_name = entry_data.display_name.strip()
    service = entry_data.service.strip()
    if not display_name or not service:
        raise HTTPException(status_code=422, detail="Name and service are required.")
    if service not in settings.service_options:
        raise HTTPException(status_code=422, detail="Choose one of the clinic's available services.")

    entry = QueueEntry(clinic_id=clinic_id, display_name=display_name, service=service, status="waiting")
    session.add(entry)
    session.commit()
    session.refresh(entry)
    return QueueEntryRead(
        id=entry.id,
        ticket_code=f"Q-{entry.id:05d}",
        display_name=entry.display_name,
        service=entry.service,
        status=entry.status,
        created_at=entry.created_at,
        eta_minutes=None,
    )


@app.patch(
    "/api/queue/{entry_id}",
    response_model=QueueEntryRead,
    dependencies=[Depends(require_csrf_token)],
)
def update_queue_status(
    entry_id: int,
    update_data: QueueStatusUpdate,
    clinic_id: str = Depends(require_configured_clinic_id),
    session: Session = Depends(get_session),
) -> QueueEntryRead:
    entry = session.scalar(
        select(QueueEntry)
        .where(QueueEntry.id == entry_id, QueueEntry.clinic_id == clinic_id)
        .with_for_update()
    )
    if entry is None:
        raise HTTPException(status_code=404, detail="Queue entry was not found.")

    allowed_transitions = {
        "waiting": {"called", "cancelled", "no_show"},
        "called": {"in_service", "cancelled", "no_show"},
        "in_service": {"completed"},
        "completed": set(),
        "cancelled": set(),
        "no_show": set(),
    }
    if update_data.status not in allowed_transitions[entry.status]:
        raise HTTPException(
            status_code=409,
            detail=f"Cannot move an entry from {entry.status} to {update_data.status}.",
        )

    now = datetime.now(timezone.utc)
    entry.status = update_data.status
    if update_data.status == "called":
        entry.called_at = now
    elif update_data.status == "in_service":
        entry.service_started_at = now
    elif update_data.status == "completed":
        entry.completed_at = now

    session.commit()
    session.refresh(entry)
    return QueueEntryRead(
        id=entry.id,
        ticket_code=f"Q-{entry.id:05d}",
        display_name=entry.display_name,
        service=entry.service,
        status=entry.status,
        created_at=entry.created_at,
        eta_minutes=0 if entry.status in {"called", "in_service"} else None,
    )


@app.post(
    "/api/queue/call-next",
    response_model=QueueEntryRead,
    dependencies=[Depends(require_csrf_token)],
)
def call_next_waiting_entry(
    clinic_id: str = Depends(require_configured_clinic_id),
    session: Session = Depends(get_session),
) -> QueueEntryRead:
    day_start, day_end = utc_day_bounds()
    expire_stale_entries(session, clinic_id, day_start)
    # SKIP LOCKED lets concurrent desks claim different patients without waiting on each other.
    entry = session.scalar(
        select(QueueEntry)
        .where(
            QueueEntry.clinic_id == clinic_id,
            QueueEntry.status == "waiting",
            QueueEntry.created_at >= day_start,
            QueueEntry.created_at < day_end,
        )
        .order_by(QueueEntry.created_at, QueueEntry.id)
        .limit(1)
        .with_for_update(skip_locked=True)
    )
    if entry is None:
        raise HTTPException(status_code=409, detail="There are no visitors waiting to be called.")

    entry.status = "called"
    entry.called_at = datetime.now(timezone.utc)
    session.commit()
    session.refresh(entry)
    return QueueEntryRead(
        id=entry.id,
        ticket_code=f"Q-{entry.id:05d}",
        display_name=entry.display_name,
        service=entry.service,
        status=entry.status,
        created_at=entry.created_at,
        eta_minutes=0,
    )


@app.post(
    "/api/patient/check-in",
    response_model=PatientCheckInResponse,
    status_code=status.HTTP_201_CREATED,
    dependencies=[Depends(limit_patient_checkins)],
)
def patient_check_in(
    entry_data: QueueEntryCreate,
    clinic_id: str = Depends(require_configured_clinic_id),
    session: Session = Depends(get_session),
) -> PatientCheckInResponse:
    display_name = entry_data.display_name.strip()
    service = entry_data.service.strip()
    if not display_name or not service:
        raise HTTPException(status_code=422, detail="Name and service are required.")
    if service not in settings.service_options:
        raise HTTPException(status_code=422, detail="Choose one of the available services.")

    day_start, day_end = utc_day_bounds()
    expire_stale_entries(session, clinic_id, day_start)
    access_token = secrets.token_urlsafe(32)
    token_hash = hashlib.sha256(access_token.encode("utf-8")).hexdigest()
    entry = QueueEntry(
        clinic_id=clinic_id,
        display_name=display_name,
        service=service,
        access_token_hash=token_hash,
        status="waiting",
    )
    session.add(entry)
    session.commit()
    session.refresh(entry)

    status_counts = current_status_counts(session, clinic_id, day_start, day_end)
    positions = waiting_position_subquery(clinic_id, day_start, day_end)
    position = session.scalar(select(positions.c.position).where(positions.c.entry_id == entry.id))
    average_minutes = recent_average_service_minutes(session, clinic_id)

    return PatientCheckInResponse(
        ticket_code=f"Q-{entry.id:05d}",
        access_token=access_token,
        status=entry.status,
        eta_minutes=estimate_wait(entry.status, position, status_counts, average_minutes),
        created_at=entry.created_at,
    )


@app.get("/api/patient/ticket", response_model=PatientTicketRead)
def get_patient_ticket(
    x_ticket_token: str = Header(default=""),
    session: Session = Depends(get_session),
) -> PatientTicketRead:
    if not x_ticket_token or len(x_ticket_token) > 128:
        raise HTTPException(status_code=404, detail="Ticket was not found.")

    token_hash = hashlib.sha256(x_ticket_token.encode("utf-8")).hexdigest()
    entry = session.scalar(select(QueueEntry).where(QueueEntry.access_token_hash == token_hash))
    if entry is None:
        raise HTTPException(status_code=404, detail="Ticket was not found.")

    day_start, day_end = utc_day_bounds()
    if entry.created_at < day_start:
        raise HTTPException(status_code=404, detail="Ticket was not found.")
    expire_stale_entries(session, entry.clinic_id, day_start)
    session.refresh(entry)
    status_counts = current_status_counts(session, entry.clinic_id, day_start, day_end)
    positions = waiting_position_subquery(entry.clinic_id, day_start, day_end)
    position = session.scalar(select(positions.c.position).where(positions.c.entry_id == entry.id))
    average_minutes = recent_average_service_minutes(session, entry.clinic_id)

    return PatientTicketRead(
        ticket_code=f"Q-{entry.id:05d}",
        service=entry.service,
        status=entry.status,
        eta_minutes=estimate_wait(entry.status, position, status_counts, average_minutes),
        created_at=entry.created_at,
    )


web_directory = Path(__file__).resolve().parent.parent / "static"
if web_directory.exists():
    app.mount("/", StaticFiles(directory=web_directory, html=True), name="web")
