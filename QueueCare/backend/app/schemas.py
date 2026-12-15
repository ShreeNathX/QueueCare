from datetime import datetime
from typing import Literal

from pydantic import BaseModel, ConfigDict, Field, field_validator


QueueStatus = Literal["waiting", "called", "in_service", "completed", "cancelled", "no_show"]


def normalize_email(value: str) -> str:
    normalized = value.strip().casefold()
    local, separator, domain = normalized.rpartition("@")
    if (
        not separator
        or not local
        or "." not in domain
        or domain.startswith(".")
        or domain.endswith(".")
        or any(character.isspace() for character in normalized)
    ):
        raise ValueError("Enter a valid email address.")
    return normalized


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


class StaffLogin(BaseModel):
    email: str = Field(min_length=5, max_length=254)
    password: str = Field(min_length=1, max_length=128)

    @field_validator("email")
    @classmethod
    def normalize_email(cls, value: str) -> str:
        return normalize_email(value)


class AdminBootstrap(BaseModel):
    email: str = Field(min_length=5, max_length=254)
    full_name: str = Field(min_length=1, max_length=80)
    password: str = Field(min_length=12, max_length=128)

    @field_validator("email")
    @classmethod
    def normalize_email(cls, value: str) -> str:
        return normalize_email(value)

    @field_validator("full_name")
    @classmethod
    def trim_name(cls, value: str) -> str:
        normalized = value.strip()
        if not normalized:
            raise ValueError("Enter the administrator's name.")
        return normalized


class StaffUserCreate(BaseModel):
    email: str = Field(min_length=5, max_length=254)
    full_name: str = Field(min_length=1, max_length=80)
    role: Literal["admin", "staff"] = "staff"
    password: str = Field(min_length=12, max_length=128)

    @field_validator("email")
    @classmethod
    def normalize_email(cls, value: str) -> str:
        return normalize_email(value)

    @field_validator("full_name")
    @classmethod
    def trim_name(cls, value: str) -> str:
        normalized = value.strip()
        if not normalized:
            raise ValueError("Enter the staff member's name.")
        return normalized


class StaffUserUpdate(BaseModel):
    full_name: str | None = Field(default=None, min_length=1, max_length=80)
    role: Literal["admin", "staff"] | None = None
    is_active: bool | None = None

    @field_validator("full_name")
    @classmethod
    def trim_name(cls, value: str | None) -> str | None:
        if value is None:
            return None
        normalized = value.strip()
        if not normalized:
            raise ValueError("Name cannot be blank.")
        return normalized


class StaffPasswordUpdate(BaseModel):
    password: str = Field(min_length=12, max_length=128)


class StaffUserRead(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    email: str
    full_name: str
    role: Literal["admin", "staff"]
    is_active: bool
    created_at: datetime


class StaffSessionRead(BaseModel):
    user: StaffUserRead
    csrf_token: str


class BootstrapStatus(BaseModel):
    required: bool
