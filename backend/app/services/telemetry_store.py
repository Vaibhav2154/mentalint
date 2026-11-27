"""
Dual-backend TelemetryStore: InMemory (default) and Firestore.

The active implementation is chosen at startup via `Settings.resolved_telemetry_store`.
Both share the same async interface (`TelemetryStore`) so routes never reference
the backend directly.
"""

from __future__ import annotations

import time
from abc import ABC, abstractmethod
from collections import defaultdict
from typing import Any

from app.schemas import TelemetryEvent


# ---------------------------------------------------------------------------
# Abstract interface
# ---------------------------------------------------------------------------


class TelemetryStore(ABC):
    """Async key/value store for telemetry events and simulation metadata."""

    # --- Session lifecycle --------------------------------------------------

    @abstractmethod
    async def create_session(self, session_id: str, problem_id: str) -> None:
        """Register a new session. No-op if the session already exists."""
        ...

    @abstractmethod
    async def touch_session(self, session_id: str) -> None:
        """Update `last_active_at_ms` for an existing session."""
        ...

    # --- Event ingestion ----------------------------------------------------

    @abstractmethod
    async def append_events(self, session_id: str, events: list[TelemetryEvent]) -> None:
        """Append a list of validated TelemetryEvent objects to a session."""
        ...

    # --- Event retrieval ----------------------------------------------------

    @abstractmethod
    async def get_events(
        self,
        session_id: str,
        window_sec: int = 30,
    ) -> list[TelemetryEvent]:
        """Return events within the last `window_sec` seconds (ascending order)."""
        ...

    # --- Simulation artifacts -----------------------------------------------

    @abstractmethod
    async def save_simulation(
        self,
        session_id: str,
        simulation_id: str,
        artifact: dict[str, Any],
    ) -> None:
        """Persist a simulation artifact dict under the session."""
        ...

    @abstractmethod
    async def increment_simulation_count(self, session_id: str) -> None:
        """Atomically increment the simulation counter on the session document."""
        ...


# ---------------------------------------------------------------------------
# In-Memory implementation (local dev, no GCP required)
# ---------------------------------------------------------------------------


class InMemoryTelemetryStore(TelemetryStore):
    """
    Thread-unsafe in-memory store suitable for local development.

    Events are kept in insertion order per session; memory is not
    bounded — suitable for demo/hackathon sessions only.
    """

    def __init__(self) -> None:
        # sessions[session_id] -> {problem_id, created_at_ms, last_active_at_ms, simulation_count}
        self._sessions: dict[str, dict[str, Any]] = {}
        # events[session_id] -> list[TelemetryEvent] in insertion order
        self._events: dict[str, list[TelemetryEvent]] = defaultdict(list)
        # simulations[session_id] -> list[dict]
        self._simulations: dict[str, list[dict[str, Any]]] = defaultdict(list)

    # --- Session lifecycle --------------------------------------------------

    async def create_session(self, session_id: str, problem_id: str) -> None:
        if session_id not in self._sessions:
            now = _now_ms()
            self._sessions[session_id] = {
                "session_id": session_id,
                "problem_id": problem_id,
                "created_at_ms": now,
                "last_active_at_ms": now,
                "simulation_count": 0,
            }

    async def touch_session(self, session_id: str) -> None:
        if session_id in self._sessions:
            self._sessions[session_id]["last_active_at_ms"] = _now_ms()

    # --- Event ingestion ----------------------------------------------------

    async def append_events(self, session_id: str, events: list[TelemetryEvent]) -> None:
        self._events[session_id].extend(events)
        await self.touch_session(session_id)

    # --- Event retrieval ----------------------------------------------------

    async def get_events(
        self,
        session_id: str,
        window_sec: int = 30,
    ) -> list[TelemetryEvent]:
        cutoff_ms = _now_ms() - window_sec * 1_000
        return [e for e in self._events.get(session_id, []) if e.timestamp_ms >= cutoff_ms]

    # --- Simulation artifacts -----------------------------------------------

    async def save_simulation(
        self,
        session_id: str,
        simulation_id: str,
        artifact: dict[str, Any],
    ) -> None:
        artifact["simulation_id"] = simulation_id
        artifact["session_id"] = session_id
        artifact["created_at_ms"] = _now_ms()
        self._simulations[session_id].append(artifact)

    async def increment_simulation_count(self, session_id: str) -> None:
        if session_id in self._sessions:
            self._sessions[session_id]["simulation_count"] += 1


# ---------------------------------------------------------------------------
# Firestore implementation (Cloud Run / production)
# ---------------------------------------------------------------------------


class FirestoreTelemetryStore(TelemetryStore):
    """
    Cloud Firestore-backed store for production use.

    Requires `firebase-admin` initialised externally (see `main.py` lifespan).
    Collections mirror the data model in `docs/03-api-and-data-contracts.md`:
      sessions/{session_id}
      sessions/{session_id}/events/{event_id}
      sessions/{session_id}/simulations/{simulation_id}
    """

    def __init__(self, project_id: str = "") -> None:
        # Lazy import so local dev without firebase-admin credentials doesn't crash.
        import firebase_admin
        from firebase_admin import firestore as _firestore

        if not firebase_admin._apps:
            options = {"projectId": project_id} if project_id else None
            firebase_admin.initialize_app(options=options)

        self._db = _firestore.client()
        self._sessions = self._db.collection("sessions")

    def _session_ref(self, session_id: str):  # type: ignore[return]
        return self._sessions.document(session_id)

    # --- Session lifecycle --------------------------------------------------

    async def create_session(self, session_id: str, problem_id: str) -> None:
        from google.api_core.exceptions import AlreadyExists

        ref = self._session_ref(session_id)
        now = _now_ms()
        try:
            ref.create(
                {
                    "session_id": session_id,
                    "problem_id": problem_id,
                    "created_at_ms": now,
                    "last_active_at_ms": now,
                    "simulation_count": 0,
                }
            )
        except AlreadyExists:
            # Preserve existing problem_id, created_at_ms, and simulation_count
            ref.set({"last_active_at_ms": now}, merge=True)

    async def touch_session(self, session_id: str) -> None:
        self._session_ref(session_id).set({"last_active_at_ms": _now_ms()}, merge=True)

    # --- Event ingestion ----------------------------------------------------

    async def append_events(self, session_id: str, events: list[TelemetryEvent]) -> None:
        events_col = self._session_ref(session_id).collection("events")
        # Firestore batch writes (max 500 per batch, our API max is 50)
        batch = self._db.batch()
        for event in events:
            doc_ref = events_col.document(event.event_id)
            batch.set(doc_ref, event.model_dump())
        batch.commit()
        await self.touch_session(session_id)

    # --- Event retrieval ----------------------------------------------------

    async def get_events(
        self,
        session_id: str,
        window_sec: int = 30,
    ) -> list[TelemetryEvent]:
        cutoff_ms = _now_ms() - window_sec * 1_000
        docs = (
            self._session_ref(session_id)
            .collection("events")
            .where("timestamp_ms", ">=", cutoff_ms)
            .order_by("timestamp_ms")
            .stream()
        )
        return [TelemetryEvent(**doc.to_dict()) for doc in docs]

    # --- Simulation artifacts -----------------------------------------------

    async def save_simulation(
        self,
        session_id: str,
        simulation_id: str,
        artifact: dict[str, Any],
    ) -> None:
        artifact["simulation_id"] = simulation_id
        artifact["session_id"] = session_id
        artifact["created_at_ms"] = _now_ms()
        (
            self._session_ref(session_id)
            .collection("simulations")
            .document(simulation_id)
            .set(artifact)
        )

    async def increment_simulation_count(self, session_id: str) -> None:
        from google.cloud.firestore_v1 import Increment

        self._session_ref(session_id).set(
            {
                "simulation_count": Increment(1),
                "last_active_at_ms": _now_ms(),
            },
            merge=True,
        )


# ---------------------------------------------------------------------------
# Factory
# ---------------------------------------------------------------------------


def create_telemetry_store(mode: str, project_id: str = "") -> TelemetryStore:
    """
    Instantiate and return the appropriate TelemetryStore.

    Args:
        mode: One of ``"memory"`` or ``"firestore"``.
              Call `Settings.resolved_telemetry_store` to get the resolved value.
        project_id: Optional normalized GCP project ID for Firestore init.
    """
    if mode == "firestore":
        return FirestoreTelemetryStore(project_id=project_id)
    return InMemoryTelemetryStore()


# ---------------------------------------------------------------------------
# Helpers
# ---------------------------------------------------------------------------


def _now_ms() -> int:
    """Return current Unix time in milliseconds."""
    return int(time.time() * 1_000)
