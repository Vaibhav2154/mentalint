"""
Tests for /api/problems, /api/problems/facets, /api/problems/{id},
and DSA pattern fallback simulation validation.
"""

from __future__ import annotations

import pytest
from fastapi.testclient import TestClient

from app.main import app
from app.services.fallback_sims import get_fallback_simulation
from app.services.html_validator import HtmlValidator


@pytest.fixture(scope="module")
def client():
    with TestClient(app) as c:
        yield c


def test_list_problems_returns_full_catalog(client: TestClient) -> None:
    resp = client.get("/api/problems?limit=200")
    assert resp.status_code == 200
    data = resp.json()
    assert data["total"] >= 150
    assert len(data["items"]) == data["total"]


def test_problem_facets_include_dsa_patterns_and_sheets(client: TestClient) -> None:
    resp = client.get("/api/problems/facets?domain=DSA")
    assert resp.status_code == 200
    data = resp.json()
    assert data["total"] >= 145
    pattern_names = {p["name"] for p in data["patterns"]}
    assert "Sliding Window" in pattern_names
    assert "Binary Search" in pattern_names
    assert "1-D Dynamic Programming" in pattern_names
    sheet_names = {s["name"] for s in data["sheets"]}
    assert "Blind 75" in sheet_names
    assert "NeetCode 150" in sheet_names


def test_problem_filtering_by_pattern_difficulty_sheet_and_search(client: TestClient) -> None:
    by_pattern = client.get("/api/problems?domain=DSA&pattern=Binary+Search").json()
    assert by_pattern["total"] >= 5
    assert all(item["pattern"] == "Binary Search" for item in by_pattern["items"])

    by_search = client.get("/api/problems?q=146").json()
    assert any(item["id"] == "lc-146-lru-cache" for item in by_search["items"])

    by_sheet_diff = client.get("/api/problems?sheet=Blind+75&difficulty=Easy").json()
    assert by_sheet_diff["total"] >= 5
    assert all(item["difficulty"] == "Easy" for item in by_sheet_diff["items"])


def test_get_problem_detail_and_404(client: TestClient) -> None:
    ok_resp = client.get("/api/problems/lc-121-best-time-to-buy-and-sell-stock")
    assert ok_resp.status_code == 200
    detail = ok_resp.json()
    assert detail["leetcode_number"] == 121
    assert "python" in detail["starter_code_by_lang"]
    assert "cpp" in detail["starter_code_by_lang"]

    missing = client.get("/api/problems/does-not-exist-9999")
    assert missing.status_code == 404
    assert missing.json()["error"]["code"] == "PROBLEM_NOT_FOUND"


@pytest.mark.parametrize(
    "pattern_slug",
    [
        "sliding-window",
        "two-pointers",
        "binary-search",
        "dynamic-programming",
        "linked-list",
    ],
)
def test_dsa_pattern_fallbacks_pass_html_validator(pattern_slug: str) -> None:
    validator = HtmlValidator()
    raw = get_fallback_simulation("lc-custom-problem", pattern_slug=pattern_slug)
    res = validator.validate_and_harden(raw)
    assert res.is_valid, f"{pattern_slug} fallback failed validation: {res.warnings}"
    assert "Content-Security-Policy" in res.html
    assert "MENTALINT_SIM_ERROR" in res.html
