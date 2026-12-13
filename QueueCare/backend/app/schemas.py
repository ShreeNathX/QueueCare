from datetime import datetime
from typing import Literal

from pydantic import BaseModel, ConfigDict, Field


QueueStatus = Literal["waiting", "called", "in_service", "completed", "cancelled", "no_show"]


class PublicAppConfig(BaseModel):
    clinic_id: str
    clinic_name: str
    services: list[str]


class QueueEntryCreate(BaseModel):
    display_name: str = Field(min_length=1, max_length=80)
    service: str = Field(min_length=1, max_length=80)


class QueueStatusUpdate(BaseModel):
    status: Literal["called", "in_service", "completed", "cancelled", "no_show"]


class QueueEntryRead(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    ticket_code: str
    display_name: str
    service: str
    status: QueueStatus
    created_at: datetime
    eta_minutes: int | None


class QueueResponse(BaseModel):
    items: list[QueueEntryRead]
    next_cursor: int | None
    waiting_count: int
    in_service_count: int
    average_service_minutes: int


class PatientCheckInResponse(BaseModel):
    ticket_code: str
    access_token: str
    status: QueueStatus
    eta_minutes: int | None
    created_at: datetime


class PatientTicketRead(BaseModel):
    ticket_code: str
    service: str
    status: QueueStatus
    eta_minutes: int | None
    created_at: datetime
