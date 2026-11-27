# 03 — API Specifications & Data Contracts

This document defines the canonical REST API contracts, TypeScript & Pydantic v2 schemas, Gemini Live WebSocket/tool declarations, and Cloud Firestore collections shared between `frontend/` and `backend/`.

---

## 1. Conventions, Proxy & Error Envelope

- **Content-Type:** `application/json; charset=utf-8`
- **Timestamps:** Unix epoch in **milliseconds** (`int` in Python, `number` in TypeScript), e.g., `1732681204500`.
- **Vite Dev Proxy (`frontend/vite.config.ts`):** Proxies `/api/*` to `http://localhost:8000` so frontend code always calls relative `/api/...` paths locally and on Firebase Hosting.
- **Standard Error Envelope:** All `4xx`/`5xx` JSON responses use:

```json
{
  "error": {
    "code": "SIMULATION_SYNTHESIS_FAILED",
    "message": "Upstream Gemini model timed out after 20s.",
    "details": {
      "session_id": "sess_98a7bc12"
    }
  }
}
```

---

## 2. REST API Endpoints

### 2.1 `GET /api/health`
Verifies backend readiness, active storage mode, and configured models without exposing secrets.

**Response `200 OK`:**
```json
{
  "status": "ok",
  "telemetry_store": "memory",
  "gemini_api_key_configured": true,
  "live_model": "gemini-3.8-live",
  "synth_model": "gemini-4-hydrogen"
}
```

---

### 2.2 `POST /api/session/token`
Mints a short-lived ephemeral token via `google-genai` (`client.auth_tokens.create(...)`) for direct browser-to-Gemini Live WebSocket connection, and registers the session record in `TelemetryStore`.

**Request Body:**
```json
{
  "problem_id": "physics-freefall",
  "session_id": "sess_98a7bc12"
}
```
- `problem_id`: required (`"physics-freefall" | "physics-incline" | "cs-c-pointer-swap" | "freeform"`).
- `session_id`: optional; server generates `sess_<uuid8>` if omitted.

**Response `200 OK`:**
```json
{
  "session_id": "sess_98a7bc12",
  "ephemeral_token": "auth_tokens/eyJhbGciOi...",
  "expires_at_ms": 1732683004500,
  "live_model": "gemini-3.8-live",
  "ws_url": "wss://generativelanguage.googleapis.com/ws/google.ai.generativelanguage.v1alpha.GenerativeService.BidiGenerateContentConstrained"
}
```

**Error `503 Service Unavailable`:** Returned if `GEMINI_API_KEY` is missing or token creation fails (the frontend catches this and gracefully drops into silent heuristic mode).

---

### 2.3 `POST /api/telemetry/log`
Ingests a batched array of process-level telemetry events from `useTelemetryBuffer.ts`.

**Request Body:**
```json
{
  "session_id": "sess_98a7bc12",
  "events": [
    {
      "event_id": "evt_001",
      "session_id": "sess_98a7bc12",
      "timestamp_ms": 1732681200850,
      "event_type": "hesitation_pause",
      "payload": {
        "preceding_pause_ms": 3650,
        "active_mode": "canvas",
        "stroke_count": 4
      }
    },
    {
      "event_id": "evt_002",
      "session_id": "sess_98a7bc12",
      "timestamp_ms": 1732681204500,
      "event_type": "stroke_erase",
      "payload": {
        "target_id": "vec_1kg_velocity_01",
        "duration_since_creation_ms": 4800,
        "preceding_pause_ms": 3650,
        "snapshot_before_b64": "<base64_jpeg_without_data_prefix>",
        "snapshot_after_b64": "<base64_jpeg_without_data_prefix>"
      }
    }
  ]
}
```

**Validation Rules:**
- `events` array length: `1..50` items per batch.
- Base64 image fields (`snapshot_before_b64`, `snapshot_after_b64`) capped at `250 KB` decoded size each (client resizes to `<=768px` JPEG quality `0.7`).

**Response `200 OK`:**
```json
{
  "session_id": "sess_98a7bc12",
  "accepted_count": 2
}
```

---

### 2.4 `GET /api/telemetry/{session_id}?window_sec=30`
Fetches recent telemetry events for a session (used by timeline reload, diagnostic inspection, and debugging).

**Query Parameters:**
- `window_sec`: integer `1..600` (default `30`).

**Response `200 OK`:**
```json
{
  "session_id": "sess_98a7bc12",
  "window_sec": 30,
  "events": [
    {
      "event_id": "evt_001",
      "session_id": "sess_98a7bc12",
      "timestamp_ms": 1732681200850,
      "event_type": "hesitation_pause",
      "payload": {
        "preceding_pause_ms": 3650,
        "active_mode": "canvas",
        "stroke_count": 4
      }
    }
  ]
}
```

---

### 2.5 `POST /api/simulation/generate`
Synthesizes a diagnostic breakdown and a self-contained interactive counter-example simulation via `gemini-4-hydrogen` (`thinking: high`), validates/hardens the HTML, and persists the artifact.

**Request Body:**
```json
{
  "session_id": "sess_98a7bc12",
  "problem_id": "physics-freefall",
  "trigger_source": "live_tool_call",
  "live_tool_args": {
    "suspected_misconception": "Heavier mass falls faster in vacuum",
    "observed_friction": "3.65s pause followed by erasing 1kg velocity arrow",
    "student_quote": "Wait, the 10kg sphere is heavier so it should pull faster"
  },
  "transcript_excerpt": "I drew equal arrows first... wait, 10kg is heavier so it pulls faster.",
  "snapshot_before_b64": "<optional_override_b64>",
  "snapshot_after_b64": "<optional_override_b64>",
  "recent_events": []
}
```
- `trigger_source`: `"live_tool_call" | "heuristic" | "manual"`.
- `recent_events`, `snapshot_before_b64`, `snapshot_after_b64`: optional client-supplied context merged with the last 30s stored in `TelemetryStore` to avoid race conditions if a batch log is still in flight.

**Response `200 OK`:**
```json
{
  "simulation_id": "sim_4f12c9a0",
  "session_id": "sess_98a7bc12",
  "diagnosed_misconception": "Confuses gravitational force magnitude with free-fall acceleration in a vacuum",
  "erased_valid_intuition": "Student initially drew equal-length downward velocity vectors for both 1 kg and 10 kg spheres before erasing the 1 kg vector after a 3.65 s pause.",
  "cognitive_friction_signal": "3.65 s hesitation followed by deletion of valid equal-acceleration vector and verbal remark 'heavier pulls faster'.",
  "reasoning_trace": [
    "1. Observed initial valid representation of uniform gravitational acceleration.",
    "2. Detected 3.65 s hesitation and erasure when mass values (1 kg vs 10 kg) were compared.",
    "3. Diagnosed intuitive Aristotelian force-proportional-to-velocity misconception (ignoring inertial mass F=ma -> a=g).",
    "4. Designed an interactive vacuum-drop tube simulation with toggleable air resistance and real-time velocity vectors to falsify the mass-dependent speed hypothesis."
  ],
  "simulation_html": "<!DOCTYPE html><html>...</html>",
  "generation_ms": 4820,
  "validation_warnings": [],
  "fallback_used": false
}
```

---

## 3. Core Data Schemas (TypeScript & Pydantic v2)

### 3.1 Canonical Telemetry Event Types & Payloads

All telemetry events share a single envelope (`frontend/src/types/telemetry.ts` & `backend/app/schemas.py`):

```ts
export type TelemetryEventType =
  | "stroke_add"
  | "stroke_erase"
  | "stroke_undo"
  | "hesitation_pause"
  | "code_edit"
  | "code_delete"
  | "transcript_chunk"
  | "sim_triggered";

export interface TelemetryEvent {
  event_id: string;
  session_id: string;
  timestamp_ms: number;
  event_type: TelemetryEventType;
  payload: Record<string, unknown>;
}
```

#### Payload Field Specifications by `event_type`

| `event_type` | Required Payload Fields | Optional Payload Fields |
| :--- | :--- | :--- |
| `stroke_add` | `target_id: string`, `tool: "pen" \| "arrow"`, `point_count: number` | `label?: string` |
| `stroke_erase` | `target_id: string`, `duration_since_creation_ms: number`, `preceding_pause_ms: number` | `snapshot_before_b64?: string`, `snapshot_after_b64?: string` |
| `stroke_undo` | `target_id: string`, `duration_since_creation_ms: number`, `preceding_pause_ms: number` | `snapshot_before_b64?: string`, `snapshot_after_b64?: string` |
| `hesitation_pause` | `preceding_pause_ms: number`, `active_mode: "canvas" \| "code"` | `stroke_count?: number`, `line_count?: number` |
| `code_edit` | `line_number: number`, `delta_chars: number`, `code_snapshot: string` | `preceding_pause_ms?: number` |
| `code_delete` | `deleted_snippet: string`, `line_number: number`, `preceding_pause_ms: number` | `code_before?: string`, `code_after?: string`, `snapshot_before_b64?: string`, `snapshot_after_b64?: string` |
| `transcript_chunk` | `speaker: "student" \| "tutor"`, `text: string` | `is_final?: boolean` |
| `sim_triggered` | `simulation_id: string`, `trigger_source: "live_tool_call" \| "heuristic" \| "manual"` | `friction_score?: number` |

### 3.2 Problem & Simulation Schemas

```ts
// frontend/src/types/problem.ts
export type WorkspaceMode = "canvas" | "code";

export interface ProblemDefinition {
  id: "physics-freefall" | "physics-incline" | "cs-c-pointer-swap" | "freeform";
  domain: "Physics" | "Computer Science" | "Freeform";
  mode: WorkspaceMode;
  title: string;
  prompt: string;
  starter_code?: string;
  starter_labels?: string[];
  target_misconception: string;
  demo_hint: string;
}

// frontend/src/types/simulation.ts
export type TriggerSource = "live_tool_call" | "heuristic" | "manual";

export interface SimulationGenerateRequest {
  session_id: string;
  problem_id: ProblemDefinition["id"];
  trigger_source: TriggerSource;
  live_tool_args?: Record<string, unknown>;
  transcript_excerpt?: string;
  snapshot_before_b64?: string;
  snapshot_after_b64?: string;
  recent_events?: TelemetryEvent[];
}

export interface SimulationGenerateResponse {
  simulation_id: string;
  session_id: string;
  diagnosed_misconception: string;
  erased_valid_intuition: string;
  cognitive_friction_signal: string;
  reasoning_trace: string[];
  simulation_html: string;
  generation_ms: number;
  validation_warnings: string[];
  fallback_used: boolean;
}
```

In `backend/app/schemas.py`, `GeminiSimulationOutput` defines the strict subset passed to `google-genai`'s `response_schema`:
- `diagnosed_misconception: str`
- `erased_valid_intuition: str`
- `cognitive_friction_signal: str`
- `reasoning_trace: list[str]`
- `simulation_html: str`

---

## 4. Gemini Live WebSocket & Tool Contract

### 4.1 Session Setup Payload (`BidiGenerateContent`)
Sent immediately after opening the WebSocket with `ephemeral_token`:

```json
{
  "setup": {
    "model": "models/gemini-3.8-live",
    "generationConfig": {
      "responseModalities": ["AUDIO"],
      "speechConfig": {
        "voiceConfig": {
          "prebuiltVoiceConfig": { "voiceName": "Aoede" }
        }
      }
    },
    "systemInstruction": {
      "parts": [{ "text": "<LIVE_SYSTEM_INSTRUCTION>" }]
    },
    "tools": [
      {
        "functionDeclarations": [
          {
            "name": "trigger_misconception_sim",
            "description": "Invoke when the student hesitates and erases or replaces a valid conceptual step with a flawed rule, or expresses self-doubt rooted in a clear mental-model misconception.",
            "parameters": {
              "type": "OBJECT",
              "properties": {
                "suspected_misconception": {
                  "type": "STRING",
                  "description": "Concise statement of the flawed rule the student appears to be adopting."
                },
                "observed_friction": {
                  "type": "STRING",
                  "description": "What pause, erasure, or visual change signaled the cognitive friction."
                },
                "student_quote": {
                  "type": "STRING",
                  "description": "Verbatim or close paraphrase of what the student just said, if audible."
                }
              },
              "required": ["suspected_misconception", "observed_friction"]
            }
          }
        ]
      }
    ]
  }
}
```

### 4.2 Realtime Media Input Payloads
- **Audio Chunk (`audio-processor.worklet.js` -> WSS):**
```json
{
  "realtimeInput": {
    "mediaChunks": [
      {
        "mimeType": "audio/pcm;rate=16000",
        "data": "<base64_int16_pcm>"
      }
    ]
  }
}
```
- **Canvas/Workspace Frame (`2.5s` interval + immediate on `stroke_erase`/`code_delete`):**
```json
{
  "realtimeInput": {
    "mediaChunks": [
      {
        "mimeType": "image/jpeg",
        "data": "<base64_jpeg_le_768px>"
      }
    ]
  }
}
```

### 4.3 Tool Response Payload (After Simulation Renders)
Once `POST /api/simulation/generate` returns and `SimSandbox.tsx` mounts the `<iframe>`, `useGeminiLive.ts` replies to Gemini Live so the voice companion guides the student Socratically:

```json
{
  "toolResponse": {
    "functionResponses": [
      {
        "id": "<tool_call_id>",
        "name": "trigger_misconception_sim",
        "response": {
          "status": "rendered",
          "diagnosed_misconception": "Confuses gravitational force magnitude with free-fall acceleration in a vacuum",
          "coaching_focus": "Ask the student to toggle air resistance off and compare the velocity vectors of 1kg vs 10kg."
        }
      }
    ]
  }
}
```

---

## 5. Cloud Firestore Data Model

When `TELEMETRY_STORE_MODE=firestore`, data is stored under the following hierarchy:

### Document: `sessions/{session_id}`
| Field | Type | Description |
| :--- | :--- | :--- |
| `session_id` | `string` | Unique session ID (`sess_<id>`) |
| `problem_id` | `string` | Active problem identifier |
| `created_at_ms` | `number` | Session start timestamp |
| `last_active_at_ms` | `number` | Updated on event batch or simulation |
| `simulation_count` | `number` | Total simulations synthesized in session |

### Subcollection: `sessions/{session_id}/events/{event_id}`
| Field | Type | Description |
| :--- | :--- | :--- |
| `event_id` | `string` | Client-generated unique event ID |
| `timestamp_ms` | `number` | Indexed ascending for `window_sec` range queries |
| `event_type` | `string` | Canonical `TelemetryEventType` |
| `payload` | `map` | Event-specific metadata (and optional JPEG snapshots) |

### Subcollection: `sessions/{session_id}/simulations/{simulation_id}`
| Field | Type | Description |
| :--- | :--- | :--- |
| `simulation_id` | `string` | `sim_<id>` |
| `created_at_ms` | `number` | Completion timestamp |
| `trigger_source` | `string` | `live_tool_call` \| `heuristic` \| `manual` |
| `diagnosed_misconception` | `string` | Concise misconception title |
| `erased_valid_intuition` | `string` | Description of deleted valid step |
| `cognitive_friction_signal` | `string` | Summary of hesitation + erasure signal |
| `reasoning_trace` | `array<string>` | Ordered diagnostic reasoning steps |
| `simulation_html` | `string` | Validated self-contained HTML artifact |
| `generation_ms` | `number` | Latency of synthesis call |
| `fallback_used` | `boolean` | Whether a curated fallback simulation was returned |
