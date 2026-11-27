from fastapi import FastAPI, Request
from fastapi.exceptions import RequestValidationError
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse
from starlette.exceptions import HTTPException as StarletteHTTPException

from app.config import get_settings
from app.routes import health
from app.schemas import ErrorDetail, ErrorResponse

settings = get_settings()

app = FastAPI(
    title="Mentalint API",
    description="Process-Level Misconception Debugger backend",
    version="0.1.0",
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=settings.cors_origin_list,
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)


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


app.include_router(health.router, prefix="/api")
