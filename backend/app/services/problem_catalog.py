"""
ProblemCatalogService — indexed in-memory catalog backing Mentalint's DSA Sheet
and STEM/Systems problem library.

Loads `backend/app/data/problems_catalog.json` once and exposes fast search,
domain/pattern/difficulty/sheet filtering, pagination, and facet counts.
Designed to scale seamlessly from ~150 curated problems to 3,000+ entries.
"""

from __future__ import annotations

import json
from collections import Counter
from functools import lru_cache
from pathlib import Path
from typing import Any

_CATALOG_PATH = Path(__file__).resolve().parent.parent / "data" / "problems_catalog.json"


class ProblemCatalogService:
    """Fast indexed lookup & filtering over Mentalint's problem catalog."""

    def __init__(self, problems: list[dict[str, Any]]) -> None:
        self._problems: list[dict[str, Any]] = problems
        self._by_id: dict[str, dict[str, Any]] = {p["id"]: p for p in problems}

    @classmethod
    def from_default_file(cls) -> "ProblemCatalogService":
        raw = json.loads(_CATALOG_PATH.read_text(encoding="utf-8"))
        return cls(raw)

    def get(self, problem_id: str) -> dict[str, Any] | None:
        return self._by_id.get(problem_id)

    def count(self) -> int:
        return len(self._problems)

    def list_problems(
        self,
        *,
        domain: str | None = None,
        pattern: str | None = None,
        difficulty: str | None = None,
        sheet: str | None = None,
        q: str | None = None,
        limit: int = 200,
        offset: int = 0,
    ) -> tuple[list[dict[str, Any]], int]:
        """Filter problems by domain, pattern, difficulty, sheet, and query string."""
        results = self._problems

        if domain and domain.lower() != "all":
            d_low = domain.strip().lower()
            results = [p for p in results if str(p.get("domain", "")).lower() == d_low]

        if pattern and pattern.lower() != "all":
            pat_low = pattern.strip().lower()
            results = [
                p
                for p in results
                if str(p.get("pattern", "")).lower() == pat_low
                or str(p.get("pattern_slug", "")).lower() == pat_low
            ]

        if difficulty and difficulty.lower() != "all":
            diff_low = difficulty.strip().lower()
            results = [p for p in results if str(p.get("difficulty", "")).lower() == diff_low]

        if sheet and sheet.lower() != "all":
            sheet_low = sheet.strip().lower()
            results = [
                p
                for p in results
                if any(str(tag).lower() == sheet_low for tag in p.get("sheet_tags", []))
            ]

        if q and q.strip():
            term = q.strip().lower().lstrip("#")
            results = [p for p in results if self._matches_query(p, term)]

        total = len(results)
        return results[offset : offset + limit], total

    def get_facets(self, domain: str | None = None) -> dict[str, Any]:
        """Return facet counts for domains, patterns, difficulties, and sheets."""
        domain_counts = Counter(str(p.get("domain", "Other")) for p in self._problems)

        scoped = self._problems
        if domain and domain.lower() != "all":
            d_low = domain.strip().lower()
            scoped = [p for p in self._problems if str(p.get("domain", "")).lower() == d_low]

        pattern_order: list[str] = []
        pattern_counts: Counter[str] = Counter()
        pattern_slugs: dict[str, str] = {}
        for p in scoped:
            pat = str(p.get("pattern", "General"))
            if pat not in pattern_counts:
                pattern_order.append(pat)
            pattern_counts[pat] += 1
            pattern_slugs[pat] = str(p.get("pattern_slug", pat.lower().replace(" ", "-")))

        diff_counts = Counter(str(p.get("difficulty", "Medium")) for p in scoped)
        sheet_counts: Counter[str] = Counter()
        for p in scoped:
            for tag in p.get("sheet_tags", []):
                sheet_counts[str(tag)] += 1

        return {
            "total": len(scoped),
            "domains": [
                {"name": name, "count": count}
                for name, count in domain_counts.items()
            ],
            "patterns": [
                {
                    "name": pat,
                    "slug": pattern_slugs[pat],
                    "count": pattern_counts[pat],
                }
                for pat in pattern_order
            ],
            "difficulties": [
                {"name": d, "count": diff_counts.get(d, 0)}
                for d in ("Easy", "Medium", "Hard")
                if diff_counts.get(d, 0) > 0
            ],
            "sheets": [
                {"name": name, "count": count}
                for name, count in sheet_counts.most_common()
            ],
        }

    @staticmethod
    def _matches_query(problem: dict[str, Any], term: str) -> bool:
        lc_num = problem.get("leetcode_number")
        if lc_num is not None and str(lc_num) == term:
            return True
        haystack = " ".join(
            [
                str(lc_num or ""),
                str(problem.get("id", "")),
                str(problem.get("title", "")),
                str(problem.get("pattern", "")),
                str(problem.get("domain", "")),
                " ".join(str(t) for t in problem.get("sheet_tags", [])),
            ]
        ).lower()
        return term in haystack


@lru_cache
def get_problem_catalog() -> ProblemCatalogService:
    """Return cached singleton ProblemCatalogService."""
    return ProblemCatalogService.from_default_file()
