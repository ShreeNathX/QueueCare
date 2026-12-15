from typing import Literal
from urllib.parse import urlparse
from zoneinfo import ZoneInfo, ZoneInfoNotFoundError

from pydantic import Field, field_validator, model_validator
from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    app_env: Literal["development", "production"] = "development"
    database_url: str = "postgresql+psycopg://queuecare:queuecare@localhost:5432/queuecare"
    redis_url: str = "redis://localhost:6379/0"
    staff_api_token: str = "local-demo-token"
    cors_origins: str = "http://localhost:5173"
    default_clinic_id: str = Field(default="clinic-main", min_length=1, max_length=80)
    clinic_name: str = Field(default="QueueCare Clinic", min_length=1, max_length=80)
    available_services: str = "General visit,Follow-up,Prescription pickup"
    clinic_timezone: str = Field(default="Asia/Kolkata", min_length=1, max_length=80)
    db_pool_size: int = Field(default=5, gt=0)
    db_max_overflow: int = Field(default=5, ge=0)
    web_concurrency: int = Field(default=2, ge=1, le=8)
    checkin_rate_limit: int = Field(default=120, gt=0)
    checkin_rate_window_seconds: int = Field(default=60, gt=0)
    staff_login_attempt_limit: int = Field(default=5, gt=0)
    staff_login_window_seconds: int = Field(default=900, gt=0)

    model_config = SettingsConfigDict(env_file=".env", extra="ignore")

    @field_validator("database_url", mode="before")
    @classmethod
    def add_psycopg_driver(cls, value: str) -> str:
        if value.startswith("postgresql://"):
            return value.replace("postgresql://", "postgresql+psycopg://", 1)
        return value

    @field_validator("clinic_name")
    @classmethod
    def normalize_clinic_name(cls, value: str) -> str:
        normalized = value.strip()
        if not normalized:
            raise ValueError("CLINIC_NAME cannot be blank.")
        return normalized

    @field_validator("default_clinic_id")
    @classmethod
    def normalize_clinic_id(cls, value: str) -> str:
        normalized = value.strip()
        if not normalized:
            raise ValueError("DEFAULT_CLINIC_ID cannot be blank.")
        return normalized

    @field_validator("available_services")
    @classmethod
    def validate_available_services(cls, value: str) -> str:
        services = [service.strip() for service in value.split(",") if service.strip()]
        if not services or len(services) > 20:
            raise ValueError("AVAILABLE_SERVICES must contain between 1 and 20 services.")
        if any(len(service) > 80 for service in services):
            raise ValueError("Each available service must be 80 characters or fewer.")
        if len({service.casefold() for service in services}) != len(services):
            raise ValueError("AVAILABLE_SERVICES cannot contain duplicate names.")
        return ",".join(services)

    @field_validator("clinic_timezone")
    @classmethod
    def validate_clinic_timezone(cls, value: str) -> str:
        normalized = value.strip()
        try:
            ZoneInfo(normalized)
        except (ZoneInfoNotFoundError, ValueError) as error:
            raise ValueError("CLINIC_TIMEZONE must be a valid IANA timezone.") from error
        return normalized

    @model_validator(mode="after")
    def validate_production_settings(self):
        if self.app_env == "production":
            if (
                len(self.staff_api_token) < 32
                or len(set(self.staff_api_token)) < 8
                or self.staff_api_token in {
                    "local-demo-token",
                    "replace-with-a-long-random-token",
                }
            ):
                raise ValueError("Production requires a private STAFF_API_TOKEN of at least 32 characters.")

            database_host = urlparse(self.database_url.replace("postgresql+psycopg://", "postgresql://", 1)).hostname
            redis_host = urlparse(self.redis_url).hostname
            if database_host in {None, "localhost", "127.0.0.1"}:
                raise ValueError("Production requires a remote PostgreSQL DATABASE_URL.")
            if redis_host in {None, "localhost", "127.0.0.1"}:
                raise ValueError("Production requires a remote Redis-compatible REDIS_URL.")
            origins = [urlparse(origin) for origin in self.allowed_origins]
            if not origins or any(origin.scheme != "https" or not origin.hostname for origin in origins):
                raise ValueError("Production CORS_ORIGINS must list specific HTTPS origins.")

        return self

    @property
    def allowed_origins(self) -> list[str]:
        return [origin.strip() for origin in self.cors_origins.split(",") if origin.strip()]

    @property
    def service_options(self) -> list[str]:
        return self.available_services.split(",")


settings = Settings()
