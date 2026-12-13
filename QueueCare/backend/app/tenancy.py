from fastapi import HTTPException, Query, status

from app.config import settings


def require_configured_clinic_id(
    clinic_id: str = Query(default=settings.default_clinic_id, min_length=1, max_length=80),
) -> str:
    if clinic_id != settings.default_clinic_id:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Clinic was not found.")
    return clinic_id
