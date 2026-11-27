"""
Tests for GET /api/health, Settings resolution, Pydantic schemas,
POST /api/session/token, and /api/telemetry/* routes.
"""

from __future__ import annotations

import base64
import time
from unittest.mock import AsyncMock, patch

import pytest
from fastapi.testclient import TestClient

from app.config import Settings
from app.main import app
from app.schemas import SessionTokenResponse, TelemetryBatchRequest, TelemetryEvent


@pytest.fixture(scope="module")
def client():
    with TestClient(app) as c:
        yield c


# ---------------------------------------------------------------------------
# Settings & credential resolution
# ---------------------------------------------------------------------------


def test_settings_auto_store_falls_back_to_memory_without_adc(
    monkeypatch: pytest.MonkeyPatch, tmp_path
) -> None:
    for var in (
        "FIRESTORE_EMULATOR_HOST",
        "K_SERVICE",
        "GOOGLE_CLOUD_AGENT_ENGINE",
        "GCE_METADATA_HOST",
        "GOOGLE_APPLICATION_CREDENTIALS",
    ):
        monkeypatch.delenv(var, raising=False)
    monkeypatch.setenv("CLOUDSDK_CONFIG", str(tmp_path))

    s = Settings(
        telemetry_store_mode="auto",
        google_cloud_project="projects/536984680123",
    )
    assert s.normalized_gcp_project == "536984680123"
    assert s.resolved_telemetry_store == "memory"


def test_settings_auto_store_uses_firestore_when_adc_present(
    monkeypatch: pytest.MonkeyPatch, tmp_path
) -> None:
    adc_file = tmp_path / "application_default_credentials.json"
    adc_file.write_text("{}", encoding="utf-8")
    monkeypatch.setenv("CLOUDSDK_CONFIG", str(tmp_path))

    s = Settings(
        telemetry_store_mode="auto",
        google_cloud_project="projects/my-proj",
    )
    assert s.normalized_gcp_project == "my-proj"
    assert s.resolved_telemetry_store == "firestore"


def test_settings_rejects_placeholder_gemini_key() -> None:
    assert Settings(gemini_api_key="").gemini_api_key_configured is False
    assert Settings(gemini_api_key="your-gemini-api-key-here").gemini_api_key_configured is False
    assert Settings(gemini_api_key="AIzaSyRealKeyExample123").gemini_api_key_configured is True


# ---------------------------------------------------------------------------
# Health endpoint & error envelopes
# ---------------------------------------------------------------------------


def test_health_returns_200(client: TestClient) -> None:
    resp = client.get("/api/health")
    assert resp.status_code == 200


def test_health_response_shape(client: TestClient) -> None:
    data = client.get("/api/health").json()
    assert data["status"] == "ok"
    assert data["telemetry_store"] in ("memory", "firestore")
    assert isinstance(data["gemini_api_key_configured"], bool)
    assert "live_model" in data
    assert "synth_model" in data


def test_404_returns_error_envelope(client: TestClient) -> None:
    resp = client.get("/api/nonexistent")
    assert resp.status_code == 404
    data = resp.json()
    assert "error" in data
    assert "code" in data["error"]
    assert "message" in data["error"]


# ---------------------------------------------------------------------------
# TelemetryEvent schema validation
# ---------------------------------------------------------------------------


def test_telemetry_event_valid() -> None:
    evt = TelemetryEvent(
        event_id="evt_001",
        session_id="sess_test",
        timestamp_ms=1_700_000_000_000,
        event_type="hesitation_pause",
        payload={"preceding_pause_ms": 3650, "active_mode": "canvas"},
    )
    assert evt.event_id == "evt_001"
    assert evt.event_type == "hesitation_pause"


def test_telemetry_event_rejects_oversized_snapshot() -> None:
    big_bytes = b"X" * (260 * 1024)
    big_b64 = base64.b64encode(big_bytes).decode()
    with pytest.raises(Exception):
        TelemetryEvent(
            event_id="evt_bad",
            session_id="sess_test",
            timestamp_ms=1_700_000_000_000,
            event_type="stroke_erase",
            payload={
                "target_id": "s1",
                "duration_since_creation_ms": 2000,
                "preceding_pause_ms": 3100,
                "snapshot_before_b64": big_b64,
            },
        )


def test_telemetry_batch_max_events() -> None:
    with pytest.raises(Exception):
        TelemetryBatchRequest(
            session_id="sess_test",
            events=[
                TelemetryEvent(
                    event_id=f"e{i}",
                    session_id="sess_test",
                    timestamp_ms=1_700_000_000_000,
                    event_type="stroke_add",
                    payload={"target_id": f"s{i}", "tool": "pen", "point_count": 5},
                )
                for i in range(51)
            ],
        )


# ---------------------------------------------------------------------------
# Session token routes
# ---------------------------------------------------------------------------


def test_session_token_success_generates_session_id(client: TestClient) -> None:
    async def _fake_mint(session_id: str, problem_id: str) -> SessionTokenResponse:
        return SessionTokenResponse(
            session_id=session_id,
            ephemeral_token="auth_tokens/test_jwt_123",
            expires_at_ms=1_732_683_004_500,
            live_model="gemini-3.8-live",
            ws_url="wss://generativelanguage.googleapis.com/ws/test",
        )

    with patch("app.routes.session.gemini_service.mint_ephemeral_token", side_effect=_fake_mint):
        resp = client.post("/api/session/token", json={"problem_id": "physics-freefall"})

    assert resp.status_code == 200, resp.text
    data = resp.json()
    assert data["session_id"].startswith("sess_")
    assert data["ephemeral_token"] == "auth_tokens/test_jwt_123"
    assert data["live_model"] == "gemini-3.8-live"


def test_session_token_503_error_envelope_when_unavailable(client: TestClient) -> None:
    with patch(
        "app.routes.session.gemini_service.mint_ephemeral_token",
        new_callable=AsyncMock,
        side_effect=RuntimeError("GEMINI_API_KEY is not configured"),
    ):
        resp = client.post(
            "/api/session/token",
            json={"problem_id": "physics-freefall", "session_id": "sess_custom1"},
        )

    assert resp.status_code == 503
    data = resp.json()
    assert data["error"]["code"] == "EPHEMERAL_TOKEN_FAILED"
    assert data["error"]["details"]["session_id"] == "sess_custom1"


# ---------------------------------------------------------------------------
# Telemetry log & query routes
# ---------------------------------------------------------------------------


def test_telemetry_log_and_get_round_trip(client: TestClient) -> None:
    now_ms = int(time.time() * 1_000)
    batch = {
        "session_id": "sess_route_tel",
        "events": [
            {
                "event_id": "evt_r1",
                "session_id": "sess_route_tel",
                "timestamp_ms": now_ms - 5_000,
                "event_type": "hesitation_pause",
                "payload": {"preceding_pause_ms": 3400, "active_mode": "canvas"},
            },
            {
                "event_id": "evt_r2",
                "session_id": "sess_route_tel",
                "timestamp_ms": now_ms - 1_000,
                "event_type": "stroke_erase",
                "payload": {
                    "target_id": "vec_1",
                    "duration_since_creation_ms": 4000,
                    "preceding_pause_ms": 3400,
                },
            },
        ],
    }

    post_resp = client.post("/api/telemetry/log", json=batch)
    assert post_resp.status_code == 200, post_resp.text
    assert post_resp.json() == {"session_id": "sess_route_tel", "accepted_count": 2}

    get_resp = client.get("/api/telemetry/sess_route_tel?window_sec=30")
    assert get_resp.status_code == 200
    body = get_resp.json()
    assert body["session_id"] == "sess_route_tel"
    assert body["window_sec"] == 30
    assert [e["event_id"] for e in body["events"]] == ["evt_r1", "evt_r2"]


def test_telemetry_log_empty_batch_returns_422_envelope(client: TestClient) -> None:
    resp = client.post("/api/telemetry/log", json={"session_id": "sess_bad", "events": []})
    assert resp.status_code == 422
    assert resp.json()["error"]["code"] == "VALIDATION_ERROR"
