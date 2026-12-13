from typing import Literal
from urllib.parse import urlparse

from pydantic import field_validator, model_validator
from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    app_env: Literal["development", "production"] = "development"
    database_url: str = "postgresql+psycopg://queuecare:queuecare@localhost:5432/queuecare"
    redis_url: str = "redis://localhost:6379/0"
    staff_api_token: str = "local-demo-token"
    cors_origins: str = "http://localhost:5173"
    default_clinic_id: str = "clinic-main"
    clinic_timezone: str = "Asia/Kolkata"
    db_pool_size: int = 5
    db_max_overflow: int = 5
    checkin_rate_limit: int = 120
    checkin_rate_window_seconds: int = 60

    model_config = SettingsConfigDict(env_file=".env", extra="ignore")

    @field_validator("database_url", mode="before")
    @classmethod
    def add_psycopg_driver(cls, value: str) -> str:
        if value.startswith("postgresql://"):
            return value.replace("postgresql://", "postgresql+psycopg://", 1)
        return value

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


settings = Settings()
