"""
Tests for InMemoryTelemetryStore: session lifecycle, event append/query, simulations.
"""

from __future__ import annotations

import asyncio
import time

import pytest

from app.schemas import TelemetryEvent
from app.services.telemetry_store import InMemoryTelemetryStore


# ---------------------------------------------------------------------------
# Helpers
# ---------------------------------------------------------------------------


def _make_event(event_id: str, offset_ms: int = 0) -> TelemetryEvent:
    return TelemetryEvent(
        event_id=event_id,
        session_id="sess_test",
        timestamp_ms=int(time.time() * 1_000) + offset_ms,
        event_type="stroke_add",
        payload={"target_id": event_id, "tool": "pen", "point_count": 3},
    )


@pytest.fixture
def store() -> InMemoryTelemetryStore:
    return InMemoryTelemetryStore()


# ---------------------------------------------------------------------------
# Session lifecycle
# ---------------------------------------------------------------------------


def test_create_session(store: InMemoryTelemetryStore) -> None:
    asyncio.run(store.create_session("s1", "physics-freefall"))
    assert "s1" in store._sessions
    assert store._sessions["s1"]["problem_id"] == "physics-freefall"
    assert store._sessions["s1"]["simulation_count"] == 0


def test_create_session_idempotent(store: InMemoryTelemetryStore) -> None:
    asyncio.run(store.create_session("s1", "physics-freefall"))
    created_at = store._sessions["s1"]["created_at_ms"]
    asyncio.run(store.create_session("s1", "physics-incline"))
    assert store._sessions["s1"]["created_at_ms"] == created_at
    assert store._sessions["s1"]["problem_id"] == "physics-freefall"


def test_touch_session_updates_timestamp(store: InMemoryTelemetryStore) -> None:
    asyncio.run(store.create_session("s1", "physics-freefall"))
    old_ts = store._sessions["s1"]["last_active_at_ms"]
    time.sleep(0.01)
    asyncio.run(store.touch_session("s1"))
    assert store._sessions["s1"]["last_active_at_ms"] >= old_ts


# ---------------------------------------------------------------------------
# Event append and retrieval
# ---------------------------------------------------------------------------


def test_append_and_retrieve_events(store: InMemoryTelemetryStore) -> None:
    async def _run() -> list[TelemetryEvent]:
        await store.create_session("s1", "physics-freefall")
        await store.append_events("s1", [_make_event("e1"), _make_event("e2")])
        return await store.get_events("s1", window_sec=60)

    retrieved = asyncio.run(_run())
    assert len(retrieved) == 2
    assert {e.event_id for e in retrieved} == {"e1", "e2"}


def test_get_events_respects_window(store: InMemoryTelemetryStore) -> None:
    async def _run() -> list[TelemetryEvent]:
        await store.create_session("s1", "physics-freefall")
        old_event = TelemetryEvent(
            event_id="old",
            session_id="s1",
            timestamp_ms=int(time.time() * 1_000) - 120_000,
            event_type="stroke_add",
            payload={"target_id": "old", "tool": "pen", "point_count": 1},
        )
        recent_event = _make_event("recent")
        await store.append_events("s1", [old_event, recent_event])
        return await store.get_events("s1", window_sec=30)

    retrieved = asyncio.run(_run())
    ids = {e.event_id for e in retrieved}
    assert "recent" in ids
    assert "old" not in ids


def test_empty_session_returns_empty_events(store: InMemoryTelemetryStore) -> None:
    events = asyncio.run(store.get_events("nonexistent", window_sec=30))
    assert events == []


# ---------------------------------------------------------------------------
# Simulation artifacts
# ---------------------------------------------------------------------------


def test_save_simulation(store: InMemoryTelemetryStore) -> None:
    async def _run() -> None:
        await store.create_session("s1", "physics-freefall")
        await store.save_simulation(
            "s1",
            "sim_001",
            {"simulation_html": "<html></html>", "trigger_source": "manual"},
        )

    asyncio.run(_run())
    assert len(store._simulations["s1"]) == 1
    assert store._simulations["s1"][0]["simulation_id"] == "sim_001"


def test_increment_simulation_count(store: InMemoryTelemetryStore) -> None:
    async def _run() -> None:
        await store.create_session("s1", "physics-freefall")
        await store.increment_simulation_count("s1")
        await store.increment_simulation_count("s1")

    asyncio.run(_run())
    assert store._sessions["s1"]["simulation_count"] == 2


def test_firestore_store_create_session_preserves_existing_doc(monkeypatch: pytest.MonkeyPatch) -> None:
    """Verify FirestoreTelemetryStore.create_session is idempotent and never clobbers fields."""
    from unittest.mock import MagicMock

    from google.api_core.exceptions import AlreadyExists

    from app.services.telemetry_store import FirestoreTelemetryStore

    fake_doc_ref = MagicMock()
    fake_doc_ref.create.side_effect = [None, AlreadyExists("already exists")]

    fake_sessions_col = MagicMock()
    fake_sessions_col.document.return_value = fake_doc_ref

    fake_db = MagicMock()
    fake_db.collection.return_value = fake_sessions_col

    fs_store = object.__new__(FirestoreTelemetryStore)
    fs_store._db = fake_db
    fs_store._sessions = fake_sessions_col

    asyncio.run(fs_store.create_session("sess_fs_1", "physics-freefall"))
    asyncio.run(fs_store.create_session("sess_fs_1", "freeform"))

    assert fake_doc_ref.create.call_count == 2
    # Second call hit AlreadyExists and only merged last_active_at_ms (not problem_id/simulation_count)
    fake_doc_ref.set.assert_called_once()
    merged_payload = fake_doc_ref.set.call_args.args[0]
    assert set(merged_payload.keys()) == {"last_active_at_ms"}
    assert fake_doc_ref.set.call_args.kwargs == {"merge": True}

    asyncio.run(fs_store.increment_simulation_count("sess_fs_1"))
    assert fake_doc_ref.set.call_count == 2
    inc_payload = fake_doc_ref.set.call_args.args[0]
    assert "simulation_count" in inc_payload
    assert "last_active_at_ms" in inc_payload
    assert fake_doc_ref.set.call_args.kwargs == {"merge": True}
