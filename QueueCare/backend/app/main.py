import hashlib
import secrets
from contextlib import asynccontextmanager
from datetime import datetime, time, timedelta, timezone
from pathlib import Path
from zoneinfo import ZoneInfo

from fastapi import Depends, FastAPI, Header, HTTPException, Query, Request, status
from fastapi.middleware.cors import CORSMiddleware
from fastapi.staticfiles import StaticFiles
from redis.asyncio import Redis
from sqlalchemy import func, select, update
from sqlalchemy.orm import Session

from app.config import settings
from app.database import get_session
from app.models import QueueEntry
from app.rate_limit import limit_patient_checkins
from app.schemas import (
    PublicAppConfig,
    PatientCheckInResponse,
    PatientTicketRead,
    QueueEntryCreate,
    QueueEntryRead,
    QueueResponse,
    QueueStatusUpdate,
)
from app.security import require_staff_token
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
    version="0.2.0",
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
    allow_headers=["Content-Type", "X-Staff-Token", "X-Ticket-Token"],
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


@app.get("/api/queue", response_model=QueueResponse, dependencies=[Depends(require_staff_token)])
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
    dependencies=[Depends(require_staff_token)],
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
    dependencies=[Depends(require_staff_token)],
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
    dependencies=[Depends(require_staff_token)],
)
def call_next_waiting_entry(
    clinic_id: str = Depends(require_configured_clinic_id),
    session: Session = Depends(get_session),
) -> QueueEntryRead:
    day_start, day_end = utc_day_bounds()
    expire_stale_entries(session, clinic_id, day_start)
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
