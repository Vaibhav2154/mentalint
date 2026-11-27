from contextlib import asynccontextmanager

from fastapi import FastAPI, Request
from fastapi.exceptions import RequestValidationError
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse
from starlette.exceptions import HTTPException as StarletteHTTPException

from app.config import get_settings
from app.routes import health, problems, session, simulation, telemetry
from app.schemas import ErrorDetail, ErrorResponse
from app.services.telemetry_store import create_telemetry_store

settings = get_settings()


# ---------------------------------------------------------------------------
# Lifespan: initialise/teardown TelemetryStore
# ---------------------------------------------------------------------------


@asynccontextmanager
async def lifespan(app: FastAPI):
    """Initialise shared application state before the first request."""
    active_settings = get_settings()
    store = create_telemetry_store(
        active_settings.resolved_telemetry_store,
        project_id=active_settings.normalized_gcp_project,
    )
    app.state.telemetry_store = store
    yield
    # Nothing to tear down for InMemory; Firestore connections are managed by SDK.


# ---------------------------------------------------------------------------
# Application factory
# ---------------------------------------------------------------------------


app = FastAPI(
    title="Mentalint API",
    description="Process-Level Misconception Debugger backend",
    version="0.1.0",
    lifespan=lifespan,
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=settings.cors_origin_list,
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)


# ---------------------------------------------------------------------------
# Exception handlers — canonical ErrorResponse envelope
# ---------------------------------------------------------------------------


@app.exception_handler(StarletteHTTPException)
async def http_exception_handler(_request: Request, exc: StarletteHTTPException) -> JSONResponse:
    """Wrap HTTPExceptions (including 404/405) in the canonical ErrorResponse envelope."""
    detail_obj = exc.detail
    if isinstance(detail_obj, dict) and "code" in detail_obj and "message" in detail_obj:
        error_detail = ErrorDetail(
            code=str(detail_obj["code"]),
            message=str(detail_obj["message"]),
            details=detail_obj.get("details", {}),
        )
    else:
        error_detail = ErrorDetail(
            code=f"HTTP_{exc.status_code}",
            message=str(detail_obj),
        )
    payload = ErrorResponse(error=error_detail).model_dump()
    return JSONResponse(status_code=exc.status_code, content=payload)


@app.exception_handler(RequestValidationError)
async def validation_exception_handler(
    _request: Request, exc: RequestValidationError
) -> JSONResponse:
    """Wrap request validation errors in the canonical ErrorResponse envelope."""
    payload = ErrorResponse(
        error=ErrorDetail(
            code="VALIDATION_ERROR",
            message="Request payload validation failed.",
            details={"errors": exc.errors()},
        )
    ).model_dump()
    return JSONResponse(status_code=422, content=payload)


# ---------------------------------------------------------------------------
# Routers
# ---------------------------------------------------------------------------

app.include_router(health.router, prefix="/api")
app.include_router(problems.router, prefix="/api")
app.include_router(session.router, prefix="/api")
app.include_router(telemetry.router, prefix="/api")
app.include_router(simulation.router, prefix="/api")
