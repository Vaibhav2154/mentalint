"""
Gemini service: ephemeral token minting and simulation synthesis.

Provides two public async functions:
- `mint_ephemeral_token(session_id, problem_id)` -> SessionTokenResponse
- `generate_simulation(request, telemetry_events)` -> GeminiSimulationOutput
"""

from __future__ import annotations

import base64
import datetime
import warnings

from app.config import get_settings
from app.prompts import SYNTHESIS_SYSTEM_PROMPT, build_synthesis_user_prompt
from app.schemas import (
    GeminiSimulationOutput,
    SessionTokenResponse,
    SimulationGenerateRequest,
    TelemetryEvent,
)

# ---------------------------------------------------------------------------
# Constants
# ---------------------------------------------------------------------------

_LIVE_WS_URL: str = (
    "wss://generativelanguage.googleapis.com/ws/"
    "google.ai.generativelanguage.v1alpha.GenerativeService"
    ".BidiGenerateContentConstrained"
)

_TOKEN_TTL_SECONDS: int = 60 * 30  # 30 minutes
_NEW_SESSION_TTL_MINUTES: int = 5


# ---------------------------------------------------------------------------
# Helpers
# ---------------------------------------------------------------------------


def _get_client():
    """Return a configured `google.genai.Client` instance."""
    from google import genai  # type: ignore[import]

    settings = get_settings()
    return genai.Client(api_key=settings.gemini_api_key)


def _strip_data_url_prefix(b64_str: str) -> str:
    """Strip an optional `data:image/...;base64,` prefix from a base64 string."""
    stripped = b64_str.strip()
    if stripped.startswith("data:") and ";base64," in stripped:
        return stripped.split(";base64,", 1)[1]
    return stripped


def _resolve_snapshots(
    request: SimulationGenerateRequest,
    telemetry_events: list[TelemetryEvent],
) -> tuple[str | None, str | None]:
    """Return (before_b64, after_b64), falling back to recent telemetry event payloads."""
    before = request.snapshot_before_b64 or None
    after = request.snapshot_after_b64 or None

    if before and after:
        return before, after

    for evt in reversed(telemetry_events):
        if not before:
            candidate = evt.payload.get("snapshot_before_b64")
            if isinstance(candidate, str) and candidate.strip():
                before = candidate
        if not after:
            candidate = evt.payload.get("snapshot_after_b64")
            if isinstance(candidate, str) and candidate.strip():
                after = candidate
        if before and after:
            break

    return before, after


# ---------------------------------------------------------------------------
# Ephemeral token minting
# ---------------------------------------------------------------------------


async def mint_ephemeral_token(
    session_id: str,
    problem_id: str,
) -> SessionTokenResponse:
    """
    Mint a short-lived ephemeral auth token for direct browser->Gemini Live WSS.

    Raises:
        RuntimeError: If GEMINI_API_KEY is not configured or the API call fails.
    """
    from google.genai import types  # type: ignore[import]

    settings = get_settings()
    if not settings.gemini_api_key_configured:
        raise RuntimeError("GEMINI_API_KEY is not configured")

    client = _get_client()

    now = datetime.datetime.now(datetime.timezone.utc)
    expire_dt = now + datetime.timedelta(seconds=_TOKEN_TTL_SECONDS)
    new_session_dt = now + datetime.timedelta(minutes=_NEW_SESSION_TTL_MINUTES)

    try:
        with warnings.catch_warnings():
            warnings.simplefilter("ignore")
            token_response = await client.aio.auth_tokens.create(
                config=types.CreateAuthTokenConfig(
                    uses=1,
                    expire_time=expire_dt,
                    new_session_expire_time=new_session_dt,
                    http_options=types.HttpOptions(api_version="v1alpha"),
                )
            )
        ephemeral_token = token_response.name
        if not ephemeral_token:
            raise ValueError("Empty ephemeral token name returned by Gemini API")
        expires_at_ms = int(expire_dt.timestamp() * 1_000)
    except Exception as exc:
        raise RuntimeError(f"Failed to mint ephemeral token: {exc}") from exc

    return SessionTokenResponse(
        session_id=session_id,
        ephemeral_token=ephemeral_token,
        expires_at_ms=expires_at_ms,
        live_model=settings.gemini_live_model,
        ws_url=_LIVE_WS_URL,
    )


# ---------------------------------------------------------------------------
# Simulation synthesis
# ---------------------------------------------------------------------------


async def generate_simulation(
    request: SimulationGenerateRequest,
    telemetry_events: list[TelemetryEvent],
) -> GeminiSimulationOutput:
    """
    Call gemini-4-hydrogen with thinking_level=HIGH to synthesize a diagnosis
    and self-contained interactive simulation HTML.

    Raises:
        RuntimeError: On API key missing, model error, or schema parse failure.
    """
    from google.genai import types  # type: ignore[import]

    settings = get_settings()
    if not settings.gemini_api_key_configured:
        raise RuntimeError("GEMINI_API_KEY is not configured")

    client = _get_client()

    events_as_dicts = [e.model_dump() for e in telemetry_events]
    user_prompt_text = build_synthesis_user_prompt(
        problem_id=request.problem_id,
        trigger_source=request.trigger_source,
        live_tool_args=request.live_tool_args,
        transcript_excerpt=request.transcript_excerpt,
        telemetry_events=events_as_dicts,
        language=request.language,
        problem_context=(
            request.problem_context.model_dump(exclude_none=True)
            if request.problem_context
            else None
        ),
    )

    parts: list[types.Part] = [types.Part.from_text(text=user_prompt_text)]

    snapshot_before, snapshot_after = _resolve_snapshots(request, telemetry_events)
    for b64_field, label in (
        (snapshot_before, "Image 1 — Workspace BEFORE erasure/deletion:"),
        (snapshot_after, "Image 2 — Workspace AFTER erasure/deletion:"),
    ):
        if b64_field:
            try:
                raw_bytes = base64.b64decode(
                    _strip_data_url_prefix(b64_field),
                    validate=True,
                )
            except Exception:
                continue
            parts.append(types.Part.from_text(text=label))
            parts.append(types.Part.from_bytes(data=raw_bytes, mime_type="image/jpeg"))

    try:
        response = await client.aio.models.generate_content(
            model=settings.gemini_synth_model,
            contents=[types.Content(role="user", parts=parts)],
            config=types.GenerateContentConfig(
                system_instruction=SYNTHESIS_SYSTEM_PROMPT,
                response_mime_type="application/json",
                response_schema=GeminiSimulationOutput,
                thinking_config=types.ThinkingConfig(
                    thinking_level=types.ThinkingLevel.HIGH
                ),
            ),
        )
    except Exception as exc:
        raise RuntimeError(f"Gemini synthesis API call failed: {exc}") from exc

    try:
        if isinstance(response.parsed, GeminiSimulationOutput):
            return response.parsed
        raw_text = response.text
        if not raw_text:
            raise ValueError("Empty text response from Gemini synthesis model")
        return GeminiSimulationOutput.model_validate_json(raw_text)
    except Exception as exc:
        raise RuntimeError(
            f"Failed to parse GeminiSimulationOutput from response: {exc}"
        ) from exc
