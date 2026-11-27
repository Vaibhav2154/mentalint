"""
Problem catalog routes powering the Mentalint DSA Sheet & STEM problem browser:
  GET /api/problems/facets      — domains, pattern categories, difficulties, and sheets with counts
  GET /api/problems             — filtered, searchable, paginated problem list
  GET /api/problems/{problem_id} — full problem details including starter code per language
"""

from __future__ import annotations

from fastapi import APIRouter, HTTPException, Query

from app.schemas import ProblemFacetsResponse, ProblemItem, ProblemListResponse
from app.services.problem_catalog import get_problem_catalog

router = APIRouter(tags=["problems"])


@router.get("/problems/facets", response_model=ProblemFacetsResponse)
async def list_problem_facets(
    domain: str | None = Query(default=None),
) -> ProblemFacetsResponse:
    """Return facet counts for domains, patterns, difficulties, and DSA sheets."""
    catalog = get_problem_catalog()
    return ProblemFacetsResponse(**catalog.get_facets(domain=domain))


@router.get("/problems", response_model=ProblemListResponse)
async def list_problems(
    domain: str | None = Query(default=None),
    pattern: str | None = Query(default=None),
    difficulty: str | None = Query(default=None),
    sheet: str | None = Query(default=None),
    q: str | None = Query(default=None),
    limit: int = Query(default=200, ge=1, le=500),
    offset: int = Query(default=0, ge=0),
) -> ProblemListResponse:
    """Return filtered and paginated problems from the catalog."""
    catalog = get_problem_catalog()
    items, total = catalog.list_problems(
        domain=domain,
        pattern=pattern,
        difficulty=difficulty,
        sheet=sheet,
        q=q,
        limit=limit,
        offset=offset,
    )
    return ProblemListResponse(
        total=total,
        limit=limit,
        offset=offset,
        items=[ProblemItem(**item) for item in items],
    )


@router.get("/problems/{problem_id}", response_model=ProblemItem)
async def get_problem_detail(problem_id: str) -> ProblemItem:
    """Return full problem metadata and starter code for `problem_id`."""
    catalog = get_problem_catalog()
    item = catalog.get(problem_id)
    if item is None:
        raise HTTPException(
            status_code=404,
            detail={
                "code": "PROBLEM_NOT_FOUND",
                "message": f"Problem '{problem_id}' was not found in the catalog.",
                "details": {"problem_id": problem_id},
            },
        )
    return ProblemItem(**item)
