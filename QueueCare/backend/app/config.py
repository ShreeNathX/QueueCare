from pydantic import field_validator
from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    database_url: str = "postgresql+psycopg://queuecare:queuecare@localhost:5432/queuecare"
    redis_url: str = "redis://localhost:6379/0"
    staff_api_token: str = "local-demo-token"
    cors_origins: str = "http://localhost:5173"
    default_clinic_id: str = "demo-clinic"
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

    @property
    def allowed_origins(self) -> list[str]:
        return [origin.strip() for origin in self.cors_origins.split(",") if origin.strip()]


settings = Settings()
