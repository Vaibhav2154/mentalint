"""
Telemetry routes:
  POST /api/telemetry/log           — batch ingest process-level events
  GET  /api/telemetry/{session_id}  — retrieve recent events by time window
"""

from __future__ import annotations

from fastapi import APIRouter, HTTPException, Query, Request

from app.schemas import (
    TelemetryBatchRequest,
    TelemetryBatchResponse,
    TelemetryWindowResponse,
)
from app.services import telemetry_store as ts_module

router = APIRouter(tags=["telemetry"])


@router.post("/telemetry/log", response_model=TelemetryBatchResponse)
async def log_telemetry(
    body: TelemetryBatchRequest,
    request: Request,
) -> TelemetryBatchResponse:
    """Ingest a batch of validated telemetry events and append them to the store."""
    store: ts_module.TelemetryStore = request.app.state.telemetry_store

    # Ensure the session record exists (creates silently if first batch)
    await store.create_session(body.session_id, problem_id="freeform")
    await store.append_events(body.session_id, body.events)

    return TelemetryBatchResponse(
        session_id=body.session_id,
        accepted_count=len(body.events),
    )


@router.get("/telemetry/{session_id}", response_model=TelemetryWindowResponse)
async def get_telemetry(
    session_id: str,
    request: Request,
    window_sec: int = Query(default=30, ge=1, le=600),
) -> TelemetryWindowResponse:
    """Return events from the last `window_sec` seconds for a session."""
    store: ts_module.TelemetryStore = request.app.state.telemetry_store
    events = await store.get_events(session_id, window_sec=window_sec)
    return TelemetryWindowResponse(
        session_id=session_id,
        window_sec=window_sec,
        events=events,
    )
