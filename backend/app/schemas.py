from typing import Annotated, Any, Literal

from pydantic import BaseModel, Field, field_validator

# Flexible slug supporting Physics, Systems, Freeform, and all DSA/LeetCode problems
ProblemId = Annotated[str, Field(min_length=1, max_length=128, pattern=r"^[a-z0-9-]+$")]
WorkspaceMode = Literal["canvas", "code"]
DifficultyLevel = Literal["Easy", "Medium", "Hard"]
CodeLanguage = Literal["python", "cpp", "javascript", "c"]
TriggerSource = Literal["live_tool_call", "heuristic", "manual"]
TelemetryEventType = Literal[
    "stroke_add",
    "stroke_erase",
    "stroke_undo",
    "hesitation_pause",
    "code_edit",
    "code_delete",
    "transcript_chunk",
    "sim_triggered",
]

MAX_SNAPSHOT_DECODED_BYTES = 250 * 1024


class ErrorDetail(BaseModel):
    """Structured error payload inside ErrorResponse."""

    code: str
    message: str
    details: dict[str, Any] = Field(default_factory=dict)


class ErrorResponse(BaseModel):
    """Standard error envelope for 4xx/5xx responses."""

    error: ErrorDetail


class HealthResponse(BaseModel):
    """Health check response summarizing backend readiness."""

    status: Literal["ok"] = "ok"
    telemetry_store: Literal["memory", "firestore"]
    gemini_api_key_configured: bool
    live_model: str
    synth_model: str


class ProblemItem(BaseModel):
    """Canonical problem entry returned by /api/problems endpoints."""

    id: ProblemId
    leetcode_number: int | None = None
    slug: str | None = None
    domain: str
    mode: WorkspaceMode
    title: str
    difficulty: DifficultyLevel | None = None
    pattern: str | None = None
    pattern_slug: str | None = None
    sheet_tags: list[str] = Field(default_factory=list)
    prompt: str
    starter_code: str | None = None
    starter_code_by_lang: dict[str, str] | None = None
    starter_labels: list[str] | None = None
    target_misconception: str
    demo_hint: str
    external_url: str | None = None


class ProblemListResponse(BaseModel):
    """Paginated response for GET /api/problems."""

    total: int
    limit: int
    offset: int
    items: list[ProblemItem]


class FacetCount(BaseModel):
    name: str
    count: int


class PatternFacetCount(BaseModel):
    name: str
    slug: str
    count: int


class ProblemFacetsResponse(BaseModel):
    """Facet counts for domains, patterns, difficulties, and sheets."""

    total: int
    domains: list[FacetCount]
    patterns: list[PatternFacetCount]
    difficulties: list[FacetCount]
    sheets: list[FacetCount]


class SessionTokenRequest(BaseModel):
    """Request body for minting a short-lived Gemini Live ephemeral token."""

    problem_id: ProblemId
    session_id: str | None = None


class SessionTokenResponse(BaseModel):
    """Response body containing the ephemeral token and Live WebSocket config."""

    session_id: str
    ephemeral_token: str
    expires_at_ms: int
    live_model: str
    ws_url: str


class TelemetryEvent(BaseModel):
    """Single process-level telemetry event emitted by the frontend workspace."""

    event_id: str
    session_id: str
    timestamp_ms: int
    event_type: TelemetryEventType
    payload: dict[str, Any] = Field(default_factory=dict)

    @field_validator("payload")
    @classmethod
    def validate_snapshot_sizes(cls, value: dict[str, Any]) -> dict[str, Any]:
        """Ensure base64 canvas snapshots do not exceed 250 KB decoded each."""
        for key in ("snapshot_before_b64", "snapshot_after_b64"):
            raw = value.get(key)
            if isinstance(raw, str) and raw:
                estimated_bytes = (len(raw) * 3) // 4
                if estimated_bytes > MAX_SNAPSHOT_DECODED_BYTES:
                    raise ValueError(
                        f"{key} exceeds max decoded size of {MAX_SNAPSHOT_DECODED_BYTES} bytes"
                    )
        return value


class TelemetryBatchRequest(BaseModel):
    """Batched telemetry ingestion request."""

    session_id: str
    events: list[TelemetryEvent] = Field(..., min_length=1, max_length=50)


class TelemetryBatchResponse(BaseModel):
    """Result summary for batched telemetry ingestion."""

    session_id: str
    accepted_count: int


class TelemetryWindowResponse(BaseModel):
    """Rolling-window telemetry query response."""

    session_id: str
    window_sec: int
    events: list[TelemetryEvent]


class GeminiSimulationOutput(BaseModel):
    """Strict structured JSON schema enforced for Gemini 4 Hydrogen synthesis."""

    diagnosed_misconception: str
    erased_valid_intuition: str
    cognitive_friction_signal: str
    reasoning_trace: list[str]
    simulation_html: str


class ProblemContextOverride(BaseModel):
    """Optional client-supplied problem metadata for dynamic/extended problems."""

    title: str | None = None
    prompt: str | None = None
    pattern: str | None = None
    difficulty: str | None = None
    target_misconception: str | None = None


class SimulationGenerateRequest(BaseModel):
    """Request payload for misconception diagnosis and simulation synthesis."""

    session_id: str
    problem_id: ProblemId
    trigger_source: TriggerSource
    language: CodeLanguage | None = None
    problem_context: ProblemContextOverride | None = None
    live_tool_args: dict[str, Any] | None = None
    transcript_excerpt: str | None = None
    snapshot_before_b64: str | None = None
    snapshot_after_b64: str | None = None
    recent_events: list[TelemetryEvent] = Field(default_factory=list)


class SimulationGenerateResponse(GeminiSimulationOutput):
    """Full response returned to the client for SimSandbox and ReasoningDrawer."""

    simulation_id: str
    session_id: str
    generation_ms: int
    validation_warnings: list[str] = Field(default_factory=list)
    fallback_used: bool = False
