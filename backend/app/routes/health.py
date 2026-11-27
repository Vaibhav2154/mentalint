from fastapi import APIRouter

from app.config import get_settings
from app.schemas import HealthResponse

router = APIRouter(tags=["health"])


@router.get("/health", response_model=HealthResponse)
async def health_check() -> HealthResponse:
    """Return backend readiness, telemetry store mode, and configured AI models."""
    settings = get_settings()
    return HealthResponse(
        status="ok",
        telemetry_store=settings.resolved_telemetry_store,
        gemini_api_key_configured=settings.gemini_api_key_configured,
        live_model=settings.gemini_live_model,
        synth_model=settings.gemini_synth_model,
    )
