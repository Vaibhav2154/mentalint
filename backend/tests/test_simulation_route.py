"""
Tests for POST /api/simulation/generate and gemini_service unit behaviors.

Mocks `gemini_service` / `genai.Client` for deterministic CI testing.
An optional live smoke test is gated behind a real GEMINI_API_KEY.
"""

from __future__ import annotations

import asyncio
import base64
import os
from types import SimpleNamespace
from unittest.mock import AsyncMock, MagicMock, patch

import pytest
from fastapi.testclient import TestClient

from app.main import app
from app.prompts import build_synthesis_user_prompt
from app.schemas import (
    GeminiSimulationOutput,
    SimulationGenerateRequest,
    TelemetryEvent,
)
from app.services import gemini_service


@pytest.fixture(scope="module")
def client():
    with TestClient(app) as c:
        yield c


# ---------------------------------------------------------------------------
# Helpers
# ---------------------------------------------------------------------------


def _valid_sim_output() -> GeminiSimulationOutput:
    return GeminiSimulationOutput(
        diagnosed_misconception="Heavier objects fall faster in vacuum",
        erased_valid_intuition="Student drew equal downward arrows initially",
        cognitive_friction_signal="3.5 s hesitation followed by erasing 1 kg arrow",
        reasoning_trace=[
            "1. Equal arrows drawn — valid intuition.",
            "2. Hesitation at mass labels.",
            "3. 1 kg arrow erased — Aristotelian misconception adopted.",
            "4. Counter-example: vacuum drop tube with mass sliders.",
        ],
        simulation_html="""<!DOCTYPE html>
<html>
<head><title>Demo</title></head>
<body>
<canvas id="c" width="400" height="300"></canvas>
<button id="play">Play</button>
<script>
document.addEventListener("DOMContentLoaded", () => {
  const btn = document.getElementById("play");
  btn.onclick = () => { btn.textContent = "Running"; };
});
</script>
</body>
</html>""",
    )


VALID_REQUEST_BODY = {
    "session_id": "sess_test_sim",
    "problem_id": "physics-freefall",
    "trigger_source": "manual",
    "live_tool_args": None,
    "transcript_excerpt": "I think the heavier one falls faster.",
    "snapshot_before_b64": None,
    "snapshot_after_b64": None,
    "recent_events": [],
}


# ---------------------------------------------------------------------------
# Route tests — mocked synthesis
# ---------------------------------------------------------------------------


def test_simulation_generate_mocked(client: TestClient) -> None:
    """Generation succeeds with mocked Gemini and returns CSP-hardened HTML."""
    with patch(
        "app.routes.simulation.gemini_service.generate_simulation",
        new_callable=AsyncMock,
        return_value=_valid_sim_output(),
    ):
        resp = client.post("/api/simulation/generate", json=VALID_REQUEST_BODY)
    assert resp.status_code == 200, resp.text
    data = resp.json()
    assert data["simulation_id"].startswith("sim_")
    assert data["session_id"] == "sess_test_sim"
    assert data["fallback_used"] is False
    assert "Content-Security-Policy" in data["simulation_html"]
    assert "MENTALINT_SIM_ERROR" in data["simulation_html"]


def test_simulation_fallback_on_synthesis_error_is_hardened(client: TestClient) -> None:
    """When Gemini raises, fallback is returned with CSP + error bridge + curated diagnosis."""
    with patch(
        "app.routes.simulation.gemini_service.generate_simulation",
        new_callable=AsyncMock,
        side_effect=RuntimeError("Upstream timeout"),
    ):
        resp = client.post("/api/simulation/generate", json=VALID_REQUEST_BODY)
    assert resp.status_code == 200
    data = resp.json()
    assert data["fallback_used"] is True
    assert "Content-Security-Policy" in data["simulation_html"]
    assert "MENTALINT_SIM_ERROR" in data["simulation_html"]
    assert "vacuum" in data["diagnosed_misconception"].lower()
    assert len(data["reasoning_trace"]) >= 3


def test_simulation_fallback_on_invalid_html_is_hardened(client: TestClient) -> None:
    """When Gemini returns unsafe HTML, HtmlValidator triggers hardened fallback."""
    bad_output = _valid_sim_output()
    bad_output.simulation_html = (
        '<html><body><script src="https://cdn.example.com/lib.js"></script></body></html>'
    )
    with patch(
        "app.routes.simulation.gemini_service.generate_simulation",
        new_callable=AsyncMock,
        return_value=bad_output,
    ):
        resp = client.post("/api/simulation/generate", json=VALID_REQUEST_BODY)
    assert resp.status_code == 200
    data = resp.json()
    assert data["fallback_used"] is True
    assert len(data["validation_warnings"]) > 0
    assert "Content-Security-Policy" in data["simulation_html"]
    assert "MENTALINT_SIM_ERROR" in data["simulation_html"]


def test_simulation_response_contains_all_fields(client: TestClient) -> None:
    with patch(
        "app.routes.simulation.gemini_service.generate_simulation",
        new_callable=AsyncMock,
        return_value=_valid_sim_output(),
    ):
        data = client.post("/api/simulation/generate", json=VALID_REQUEST_BODY).json()
    required = {
        "simulation_id",
        "session_id",
        "diagnosed_misconception",
        "erased_valid_intuition",
        "cognitive_friction_signal",
        "reasoning_trace",
        "simulation_html",
        "generation_ms",
        "validation_warnings",
        "fallback_used",
    }
    assert required.issubset(data.keys())


def test_simulation_all_problem_ids_including_freeform(client: TestClient) -> None:
    """Hardened fallback sims exist for all 4 ProblemId variants."""
    with patch(
        "app.routes.simulation.gemini_service.generate_simulation",
        new_callable=AsyncMock,
        side_effect=RuntimeError("forced fallback"),
    ):
        for pid in ("physics-freefall", "physics-incline", "cs-c-pointer-swap", "freeform"):
            body = {**VALID_REQUEST_BODY, "problem_id": pid, "session_id": f"sess_{pid}"}
            resp = client.post("/api/simulation/generate", json=body)
            assert resp.status_code == 200
            data = resp.json()
            assert data["fallback_used"] is True
            assert len(data["simulation_html"]) > 500
            assert "Content-Security-Policy" in data["simulation_html"]
            assert "MENTALINT_SIM_ERROR" in data["simulation_html"]


# ---------------------------------------------------------------------------
# Unit tests for prompts & gemini_service
# ---------------------------------------------------------------------------


def test_prompt_redacts_base64_snapshots() -> None:
    b64_payload = base64.b64encode(b"\xff\xd8\xff\xd9" * 100).decode()
    prompt = build_synthesis_user_prompt(
        problem_id="physics-freefall",
        trigger_source="heuristic",
        live_tool_args=None,
        transcript_excerpt=None,
        telemetry_events=[
            {
                "event_type": "stroke_erase",
                "timestamp_ms": 1_700_000_000_000,
                "payload": {
                    "target_id": "vec_1",
                    "snapshot_before_b64": b64_payload,
                    "snapshot_after_b64": b64_payload,
                },
            }
        ],
    )
    assert b64_payload not in prompt
    assert "<jpeg_snapshot_attached>" in prompt


def test_gemini_service_mint_ephemeral_token_uses_async_v1alpha(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    monkeypatch.setenv("GEMINI_API_KEY", "AIzaSyFakeTestKeyForUnitTest")
    from app.config import get_settings

    get_settings.cache_clear()

    fake_create = AsyncMock(return_value=SimpleNamespace(name="auth_tokens/mock_token_123"))
    fake_client = MagicMock()
    fake_client.aio.auth_tokens.create = fake_create

    with patch("app.services.gemini_service._get_client", return_value=fake_client):
        resp = asyncio.run(gemini_service.mint_ephemeral_token("sess_1", "physics-freefall"))

    assert resp.ephemeral_token == "auth_tokens/mock_token_123"
    assert resp.session_id == "sess_1"
    cfg = fake_create.call_args.kwargs["config"]
    assert cfg.uses == 1
    assert cfg.http_options.api_version == "v1alpha"


def test_gemini_service_generate_simulation_extracts_event_snapshots(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    monkeypatch.setenv("GEMINI_API_KEY", "AIzaSyFakeTestKeyForUnitTest")
    from app.config import get_settings

    get_settings.cache_clear()

    tiny_jpeg_b64 = base64.b64encode(b"\xff\xd8\xff\xe0test\xff\xd9").decode()
    expected = _valid_sim_output()

    fake_generate = AsyncMock(return_value=SimpleNamespace(parsed=expected, text=None))
    fake_client = MagicMock()
    fake_client.aio.models.generate_content = fake_generate

    req = SimulationGenerateRequest(
        session_id="sess_1",
        problem_id="physics-freefall",
        trigger_source="heuristic",
    )
    events = [
        TelemetryEvent(
            event_id="evt_erase_1",
            session_id="sess_1",
            timestamp_ms=1_700_000_000_000,
            event_type="stroke_erase",
            payload={
                "target_id": "v1",
                "duration_since_creation_ms": 2000,
                "preceding_pause_ms": 3500,
                "snapshot_before_b64": f"data:image/jpeg;base64,{tiny_jpeg_b64}",
                "snapshot_after_b64": tiny_jpeg_b64,
            },
        )
    ]

    with patch("app.services.gemini_service._get_client", return_value=fake_client):
        out = asyncio.run(gemini_service.generate_simulation(req, events))

    assert out.diagnosed_misconception == expected.diagnosed_misconception
    call_kwargs = fake_generate.call_args.kwargs
    parts = call_kwargs["contents"][0].parts
    # 1 prompt text + 2*(label text + image bytes) = 5 parts
    assert len(parts) == 5
    assert parts[2].inline_data.mime_type == "image/jpeg"
    assert parts[4].inline_data.mime_type == "image/jpeg"


# ---------------------------------------------------------------------------
# Live smoke test (skipped unless a real GEMINI_API_KEY is configured)
# ---------------------------------------------------------------------------


def _has_real_api_key() -> bool:
    from app.config import Settings

    s = Settings()
    key = s.gemini_api_key.strip()
    return (
        s.gemini_api_key_configured
        and not key.startswith("test")
        and not key.startswith("AIzaSyFake")
        and "placeholder" not in key.lower()
    )


@pytest.mark.skipif(
    not _has_real_api_key(),
    reason="GEMINI_API_KEY not configured or is a placeholder — skipping live smoke test",
)
def test_simulation_live_smoke(client: TestClient) -> None:
    """Live end-to-end: mints ephemeral token and synthesizes simulation via Gemini API."""
    tok_resp = client.post(
        "/api/session/token",
        json={"problem_id": "physics-freefall", "session_id": "sess_live_smoke"},
    )
    assert tok_resp.status_code == 200, tok_resp.text
    tok_data = tok_resp.json()
    assert tok_data["ephemeral_token"].startswith("auth_tokens/")

    resp = client.post("/api/simulation/generate", json=VALID_REQUEST_BODY)
    assert resp.status_code == 200
    data = resp.json()
    assert data["fallback_used"] is False
    assert len(data["simulation_html"]) > 200
    assert "MENTALINT_SIM_ERROR" in data["simulation_html"]
