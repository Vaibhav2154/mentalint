"""
Pytest configuration and shared fixtures for Mentalint backend tests.
"""

from __future__ import annotations

import pytest

from app.config import get_settings


@pytest.fixture(autouse=True)
def _force_memory_store_for_tests(monkeypatch: pytest.MonkeyPatch) -> None:
    """
    Ensure deterministic in-memory TelemetryStore during tests without
    overwriting a real GEMINI_API_KEY if supplied for live smoke tests.
    """
    monkeypatch.setenv("TELEMETRY_STORE_MODE", "memory")
    get_settings.cache_clear()
    yield
    get_settings.cache_clear()
