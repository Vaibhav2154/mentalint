"""
POST /api/simulation/generate — diagnose misconception and synthesize simulation.

Pipeline:
  1. Register/ensure session in TelemetryStore.
  2. Fetch last 30s of stored telemetry, merge with client-supplied events, sort chronologically.
  3. Call gemini_service.generate_simulation() (gemini-4-hydrogen, thinking=HIGH).
  4. Validate and harden the returned simulation_html via HtmlValidator.
  5. On validation failure or any upstream error, fall back to curated simulation (also hardened).
  6. Persist artifact and return SimulationGenerateResponse.
"""

from __future__ import annotations

import time
import uuid

from fastapi import APIRouter, Request

from app.schemas import SimulationGenerateRequest, SimulationGenerateResponse
from app.services import gemini_service, telemetry_store as ts_module
from app.services.fallback_sims import get_fallback_diagnosis, get_fallback_simulation
from app.services.html_validator import HtmlValidator
from app.services.problem_catalog import get_problem_catalog

router = APIRouter(tags=["simulation"])

_validator = HtmlValidator()


def _hardened_fallback_html(problem_id: str, pattern_slug: str | None = None) -> str:
    """Return curated fallback simulation HTML hardened with CSP and error bridge."""
    raw_fallback = get_fallback_simulation(problem_id, pattern_slug=pattern_slug)
    validated = _validator.validate_and_harden(raw_fallback)
    return validated.html


@router.post("/simulation/generate", response_model=SimulationGenerateResponse)
async def generate_simulation(
    body: SimulationGenerateRequest,
    request: Request,
) -> SimulationGenerateResponse:
    """Synthesize a diagnostic breakdown and self-contained counter-example simulation."""
    store: ts_module.TelemetryStore = request.app.state.telemetry_store
    start_ms = int(time.time() * 1_000)
    simulation_id = f"sim_{uuid.uuid4().hex[:8]}"
    validation_warnings: list[str] = []
    fallback_used = False

    # 1. Ensure session exists before persisting simulation / incrementing counter
    await store.create_session(body.session_id, body.problem_id)

    # 2. Fetch stored telemetry, merge with client-supplied events, and sort chronologically
    stored_events = await store.get_events(body.session_id, window_sec=30)
    stored_ids = {e.event_id for e in stored_events}
    merged_events = list(stored_events) + [
        e for e in body.recent_events if e.event_id not in stored_ids
    ]
    merged_events.sort(key=lambda e: e.timestamp_ms)

    # 3. Attempt Gemini synthesis
    gemini_output = None
    try:
        gemini_output = await gemini_service.generate_simulation(body, merged_events)
    except Exception as exc:
        validation_warnings.append(f"SYNTHESIS_ERROR: {exc}")
        fallback_used = True

    catalog_entry = get_problem_catalog().get(body.problem_id)
    pattern_slug = (
        str(catalog_entry["pattern_slug"])
        if catalog_entry and catalog_entry.get("pattern_slug")
        else None
    )

    # 4. Validate HTML if synthesis succeeded, else return hardened fallback
    if gemini_output is not None:
        result = _validator.validate_and_harden(gemini_output.simulation_html)
        if result.is_valid:
            final_html = result.html
        else:
            validation_warnings.extend(result.warnings)
            fallback_used = True
            final_html = _hardened_fallback_html(body.problem_id, pattern_slug=pattern_slug)
    else:
        final_html = _hardened_fallback_html(body.problem_id, pattern_slug=pattern_slug)

    # 5. Resolve diagnostic fields (live output or curated problem fallback)
    if gemini_output is None:
        diag = get_fallback_diagnosis(
            body.problem_id,
            body.trigger_source,
            catalog_entry=catalog_entry,
        )
        diagnosed_misconception = str(diag["diagnosed_misconception"])
        erased_valid_intuition = str(diag["erased_valid_intuition"])
        cognitive_friction_signal = str(diag["cognitive_friction_signal"])
        reasoning_trace = list(diag["reasoning_trace"])  # type: ignore[arg-type]
    else:
        diagnosed_misconception = gemini_output.diagnosed_misconception
        erased_valid_intuition = gemini_output.erased_valid_intuition
        cognitive_friction_signal = gemini_output.cognitive_friction_signal
        reasoning_trace = gemini_output.reasoning_trace

    generation_ms = int(time.time() * 1_000) - start_ms

    # 6. Persist artifact
    artifact = {
        "trigger_source": body.trigger_source,
        "diagnosed_misconception": diagnosed_misconception,
        "erased_valid_intuition": erased_valid_intuition,
        "cognitive_friction_signal": cognitive_friction_signal,
        "reasoning_trace": reasoning_trace,
        "simulation_html": final_html,
        "generation_ms": generation_ms,
        "fallback_used": fallback_used,
        "validation_warnings": validation_warnings,
    }
    await store.save_simulation(body.session_id, simulation_id, artifact)
    await store.increment_simulation_count(body.session_id)

    return SimulationGenerateResponse(
        simulation_id=simulation_id,
        session_id=body.session_id,
        diagnosed_misconception=diagnosed_misconception,
        erased_valid_intuition=erased_valid_intuition,
        cognitive_friction_signal=cognitive_friction_signal,
        reasoning_trace=reasoning_trace,
        simulation_html=final_html,
        generation_ms=generation_ms,
        validation_warnings=validation_warnings,
        fallback_used=fallback_used,
    )
