"""
POST /api/session/token — mint a Gemini Live ephemeral auth token.
"""

from __future__ import annotations

from fastapi import APIRouter, HTTPException, Request

from app.schemas import SessionTokenRequest, SessionTokenResponse
from app.services import gemini_service, telemetry_store as ts_module

import uuid

router = APIRouter(tags=["session"])


@router.post("/session/token", response_model=SessionTokenResponse)
async def create_session_token(
    body: SessionTokenRequest,
    request: Request,
) -> SessionTokenResponse:
    """
    Mint a short-lived ephemeral token for direct browser→Gemini Live WSS.
    Also registers the session in TelemetryStore.

    Returns 503 if GEMINI_API_KEY is missing or token creation fails
    (the frontend catches this and falls back to silent heuristic mode).
    """
    # Resolve or generate session_id
    session_id = body.session_id or f"sess_{uuid.uuid4().hex[:8]}"

    # Register the session in TelemetryStore (best-effort)
    store: ts_module.TelemetryStore = request.app.state.telemetry_store
    await store.create_session(session_id, body.problem_id)

    # Mint ephemeral token
    try:
        token_resp = await gemini_service.mint_ephemeral_token(
            session_id=session_id,
            problem_id=body.problem_id,
        )
    except RuntimeError as exc:
        raise HTTPException(
            status_code=503,
            detail={
                "code": "EPHEMERAL_TOKEN_FAILED",
                "message": str(exc),
                "details": {"session_id": session_id},
            },
        ) from exc

    return token_resp
