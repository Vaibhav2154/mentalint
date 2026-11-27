# 02 — System Architecture & Technical Design

This document defines Mentalint's end-to-end technical architecture, component interactions, internal state machines, Architecture Decision Records (ADRs), and repository layout.

---

## 1. High-Level System Architecture

Mentalint separates **low-latency multimodal observation** (`gemini-3.8-live` over direct browser WebSockets) from **high-reasoning diagnosis & simulation synthesis** (`gemini-4-hydrogen` via FastAPI), mediated by short-lived ephemeral auth tokens and a dual-mode telemetry store.

```mermaid
flowchart LR
    subgraph Client["Browser Client (React 19 + TypeScript + Vite 8)"]
        WS["Workspace (TelemetryCanvas / CodeWorkspace)"]
        FT["FrictionTimeline + frictionDetector"]
        LIVE["useGeminiLive Hook (AudioWorklet + JPEG)"]
        SIM["SimSandbox (sandboxed iframe)"]
        RD["ReasoningDrawer (Trace + Code + Diff)"]
    end

    subgraph Edge["Firebase Hosting"]
        STATIC["Static SPA Bundle"]
        REWRITE["/api/** Rewrite"]
    end

    subgraph Backend["FastAPI Backend (Google Cloud Run)"]
        API_TOK["POST /api/session/token"]
        API_TEL["POST/GET /api/telemetry"]
        API_SIM["POST /api/simulation/generate"]
        VAL["HtmlValidator + FallbackSims"]
        STORE["TelemetryStore (Firestore / InMemory)"]
    end

    subgraph GoogleAI["Google AI & Cloud Ecosystem"]
        GEM_LIVE["Gemini Live API (gemini-3.8-live)"]
        GEM_SYNTH["Gemini 4 Hydrogen (gemini-4-hydrogen)"]
        FSTORE["Cloud Firestore"]
        SM["Secret Manager (GEMINI_API_KEY)"]
    end

    STATIC --> Client
    Client -->|"/api/**"| REWRITE --> Backend
    WS --> FT
    WS --> LIVE
    LIVE <-->|"WSS BidiGenerateContent (Ephemeral Token)"| GEM_LIVE
    LIVE -->|"1. Mint token"| API_TOK
    API_TOK -->|"client.auth_tokens.create"| GEM_LIVE
    FT -->|"2. Batch events"| API_TEL --> STORE --> FSTORE
    LIVE -->|"3a. Tool call trigger"| API_SIM
    FT -->|"3b. Heuristic / Manual trigger"| API_SIM
    API_SIM --> STORE
    API_SIM -->|"Multimodal prompt + schema"| GEM_SYNTH
    API_SIM --> VAL
    VAL --> SIM
    API_SIM --> RD
    SM -.-> Backend
```

---

## 2. End-to-End Real-Time Sequence Flow

The sequence below illustrates the primary closed loop when a learner hesitates and erases a valid step:

```mermaid
sequenceDiagram
    participant U as "Learner"
    participant FE as "Frontend (React + TS)"
    participant BE as "FastAPI Backend"
    participant DB as "TelemetryStore (Firestore/Mem)"
    participant GL as "Gemini Live (gemini-3.8-live)"
    participant GH as "Gemini 4 Hydrogen"

    U->>FE: Click "Start Live Session"
    FE->>BE: POST /api/session/token
    BE->>GL: auth_tokens.create(...)
    GL-->>BE: ephemeral_token
    BE-->>FE: { session_id, ephemeral_token, ws_url }
    FE->>GL: WSS connect + setup (trigger_misconception_sim tool)

    loop While Working
        U->>FE: Draw stroke / edit code + speak aloud
        FE->>FE: Capture rolling pre-erase JPEG snapshot
        FE->>GL: Stream 16kHz PCM audio + JPEG frames (2.5s)
        FE->>BE: POST /api/telemetry/log (batched events)
        BE->>DB: Append events to sessions/{session_id}/events
    end

    Note over U,FE: Pause >= 3000ms followed by stroke_erase
    FE->>GL: Immediate JPEG snapshot_after + audio context
    FE->>BE: POST /api/telemetry/log (hesitation_pause, stroke_erase)

    GL-->>FE: ToolCall: trigger_misconception_sim(args)
    FE->>BE: POST /api/simulation/generate
    BE->>DB: Fetch last 30s telemetry events
    BE->>GH: generate_content(thinking=high, response_schema, snapshots, events)
    GH-->>BE: Structured JSON (diagnosis, trace, simulation_html)
    BE->>BE: HtmlValidator (CSP inject + static safety check)
    BE->>DB: Save simulation artifact
    BE-->>FE: SimulationGenerateResponse

    FE->>SIM: Render simulation_html in sandboxed iframe
    FE->>RD: Populate reasoning_trace, snapshots, source code
    FE->>GL: ToolResponse (simulation rendered + summary)
    GL-->>U: Socratic voice prompt guiding slider exploration
```

---

## 3. Frontend Architecture

### 3.1 Split-Screen Layout Specification
- **Top Bar (`WorkspaceHeader.tsx`):**
  - Product branding + active problem selector (`physics-freefall`, `physics-incline`, `cs-c-pointer-swap`, `freeform`).
  - Mode indicator (`Canvas` vs `Code`), Live session toggle (**Start/Stop Live Session**), Mic mute toggle, connection status pill (`Disconnected` / `Connecting` / `Live Observing` / `Synthesizing`), and manual **"Debug Misconception Now"** button.
- **Left Pane (~52% desktop width) — Process Capture Workspace:**
  - **Primary Workspace:** Renders `TelemetryCanvas.tsx` (for physics/freeform canvas problems) or `CodeWorkspace.tsx` (for C pointer swap).
  - **Bottom Strip (`FrictionTimeline.tsx`):** Compact scrollable timeline (~180px height) displaying timestamped pills for `stroke_add` / `code_edit`, `hesitation_pause` (highlighted in amber with ms badge), `stroke_erase` / `code_delete` (highlighted in red with element age), and `sim_triggered` (highlighted in purple/blue), plus the live `frictionDetector.ts` score (`0–100`).
- **Right Pane (~48% desktop width) — Counter-Example & Inspection:**
  - **Tab 1: Counter-Example Simulation (`SimSandbox.tsx`):** Empty onboarding state before first trigger, staged loading indicator during synthesis, and full-height sandboxed `<iframe>` once ready.
  - **Tab 2: Inspect Code & Reasoning (`ReasoningDrawer.tsx`):** Displays diagnosis cards (`Diagnosed Misconception`, `Erased Valid Intuition`, `Cognitive Friction Signal`), numbered `reasoning_trace`, side-by-side `Before` vs `After` erasure thumbnails, validation badge (`Validated` / `Fallback Used`), and copyable `simulation_html` source code.

### 3.2 Canvas Stroke State Machine & Pre-Erase Snapshot Ring Buffer
To guarantee `snapshot_before_b64` accurately captures the canvas *before* a valid stroke disappears:

1. **Vector Object Model:** `TelemetryCanvas.tsx` maintains an immutable-style ordered list of `StrokeObject` items (`id`, `tool`: `pen` | `arrow`, `points`, `color`, `createdAtMs`, `starter`: boolean) rendered onto the HTML5 2D canvas.
2. **Pre-Erase Ring Buffer:** After every completed stroke (`pointerup`), `TelemetryCanvas.tsx` renders an offscreen/scaled JPEG (`<=768px` max dimension, quality `0.7`) and caches it as `lastStableSnapshotB64` along with `lastStableTimestampMs`.
3. **Erasure Transition:**
   - When the user clicks/drags with the **Eraser** tool over a stroke (hit-testing stroke bounding boxes/segments) or clicks **Undo** on an older stroke (`duration_since_creation_ms >= 1500`):
   - `snapshot_before_b64` is read from `lastStableSnapshotB64` *before* removing the stroke from the array.
   - The canvas re-renders without the erased stroke, and `snapshot_after_b64` is immediately captured.
   - A `stroke_erase` (or `stroke_undo`) event is emitted with `target_id`, `duration_since_creation_ms`, `preceding_pause_ms`, `snapshot_before_b64`, and `snapshot_after_b64`.
4. **Hesitation Timer:** Every pointer/key interaction resets a `3000ms` idle timer (armed only after the user has made at least 1 edit in the problem). When the timer fires without activity, `hesitation_pause` is emitted and `lastPauseDurationMs` is tracked until the next action.

### 3.3 AudioWorklet & JPEG Frame Streaming (`useGeminiLive.ts`)
- **Audio Pipeline:**
  - `AudioContext` captures microphone input (`MediaStream`) and routes it through `frontend/public/audio-processor.worklet.js`.
  - The worklet downsamples native browser sample rates (e.g., `44.1kHz`/`48kHz`) to `16kHz` mono 16-bit signed linear PCM (`Int16Array`), posting ~100ms chunks (`1600` samples) to the main thread as base64 `audio/pcm;rate=16000` frames.
- **Visual Pipeline:**
  - Every `2500ms` while connected, `useGeminiLive.ts` requests a compressed JPEG snapshot (`<=768px`, quality `0.7`) from the active workspace (`TelemetryCanvas` directly via `canvas.toDataURL('image/jpeg', 0.7)`, or `CodeWorkspace` rendered to an offscreen summary canvas so Gemini Live also sees code state visually).
  - On any `stroke_erase` or `code_delete` event, `useGeminiLive.ts` bypasses the 2.5s cadence and pushes `snapshot_after_b64` immediately.

### 3.4 Iframe Sandbox & Error Bridge (`SimSandbox.tsx`)
- Renders generated HTML inside `<iframe sandbox="allow-scripts" srcDoc={sanitizedHtml} title="Counter-Example Simulation" />`.
- `HtmlValidator` prepends a lightweight inline error-bridge script inside `<head>` before any model script runs:
  - Captures `window.onerror` and `window.onunhandledrejection` and calls `window.parent.postMessage({ type: 'MENTALINT_SIM_ERROR', message }, '*')`.
  - Note: `sandbox="allow-scripts"` gives the iframe an opaque `null` origin, so the parent checks `event.source === iframeRef.current?.contentWindow` and validates payload shape before handling the error.
- On error receipt, `SimSandbox.tsx` displays a non-jarring recovery banner and automatically switches to the pre-verified fallback simulation (or triggers one regeneration attempt if none has been tried).

---

## 4. Backend Architecture

### 4.1 Modular FastAPI Layout
- `app/main.py`: FastAPI initialization, CORS middleware (`CORS_ORIGINS`), lifespan setup initializing `TelemetryStore`, and router mounting under `/api`.
- `app/config.py`: `pydantic-settings` / env loader for `GEMINI_API_KEY`, `GEMINI_LIVE_MODEL`, `GEMINI_SYNTH_MODEL`, `TELEMETRY_STORE_MODE`, `GOOGLE_CLOUD_PROJECT`, `CORS_ORIGINS`.
- `app/schemas.py`: Strict Pydantic v2 models matching frontend TypeScript types.
- `app/prompts.py`: System instructions, `trigger_misconception_sim` tool declaration, and `gemini-4-hydrogen` synthesis prompt templates.
- `app/routes/*`: Thin HTTP handlers delegating to `services/*`.

### 4.2 Dual-Backend `TelemetryStore` (`services/telemetry_store.py`)
Defines a shared async interface (`TelemetryStore`) with two implementations selected at startup:
1. **`FirestoreTelemetryStore`:** Used when `TELEMETRY_STORE_MODE=firestore` (or `auto` when `GOOGLE_CLOUD_PROJECT` / ADC credentials are present). Writes `sessions/{session_id}`, `sessions/{session_id}/events/{event_id}`, and `sessions/{session_id}/simulations/{simulation_id}` using `firebase-admin` / `google-cloud-firestore`.
2. **`InMemoryTelemetryStore`:** Used automatically when `TELEMETRY_STORE_MODE=memory` or no GCP credentials are configured locally. Stores bounded per-session lists in memory so local development requires zero cloud setup.

### 4.3 Simulation Synthesis & Validation Pipeline (`services/gemini_service.py` & `html_validator.py`)
1. `POST /api/simulation/generate` fetches the last `30s` of telemetry events from `TelemetryStore` (merged with any client-supplied `recent_events` / snapshots to avoid read-after-write race conditions).
2. `gemini_service.py` calls `gemini-4-hydrogen` via `google-genai` (`thinking_level="HIGH"`, strict `response_schema=SimulationPayloadSchema`), passing problem context, telemetry timeline summary, `snapshot_before_b64`, `snapshot_after_b64`, and transcript excerpt.
3. `html_validator.py` inspects `simulation_html`:
   - Verifies HTML skeleton (`<!DOCTYPE html>`, `<html>`, interactive DOM/canvas elements).
   - Rejects external URLs (`http://`, `https://`, `//cdn...`), `<script src=`, `<link rel="stylesheet" href=`, `fetch(`, `XMLHttpRequest`, `WebSocket(`.
   - Injects the strict CSP `<meta>` tag and the parent `postMessage` error bridge.
4. If validation fails catastrophically or the upstream Gemini call times out/errors, `simulation.py` falls back cleanly to `fallback_sims.py` for the active `problem_id` and sets `fallback_used=True` with descriptive `validation_warnings`.

---

## 5. Key Architecture Decisions (ADRs)

| ADR | Decision | Rationale | Trade-Off / Revisit Trigger |
| :--- | :--- | :--- | :--- |
| **ADR-1** | **Custom HTML5 Canvas over Excalidraw for MVP** | Gives exact per-stroke IDs, creation timestamps, hit-tested erasures, and deterministic pre-erase JPEG buffer capture with zero bundle bloat. | Less rich shape library than Excalidraw; can swap `TelemetryCanvas.tsx` later without changing backend contracts. |
| **ADR-2** | **TypeScript + React 19 (`.tsx`/`.ts`)** | Matches the already-scaffolded `frontend/package.json` (React 19.3, TS 6.0, Vite 8, React Compiler) and catches schema drift at compile time. | Diverges from `.jsx`/`.js` filenames in the seed plan; documented explicitly across all docs. |
| **ADR-3** | **Direct Browser-to-Gemini Live WSS via Ephemeral Tokens** | Eliminates backend WebSocket audio proxying latency while keeping `GEMINI_API_KEY` server-side. | Requires `POST /api/session/token` before WSS connect and graceful handling of token expiry. |
| **ADR-4** | **Hybrid Triggering (Live Tool + Heuristic + Manual)** | Guarantees the demo and real users work even without microphone permissions or if Live API misses a subtle silent erasure. | Requires a `20s` client cooldown to prevent double-firing when Live and heuristic agree simultaneously. |
| **ADR-5** | **Dual-Mode `TelemetryStore` (Firestore + InMemory)** | Enables zero-friction local dev (`uvicorn` only) while preserving full Cloud Firestore persistence in Cloud Run. | In-memory events do not survive backend restarts; acceptable for local dev. |
| **ADR-6** | **Zero-CDN Self-Contained `srcDoc` + CSP Injection** | Ensures generated simulations run reliably inside `sandbox="allow-scripts"` offline/under strict CSP without broken external libraries. | Models cannot import Three.js/p5.js from CDNs; prompts enforce vanilla HTML5 Canvas / SVG / DOM. |

---

## 6. Complete Repository Directory Blueprint

```text
mentalint/
├── docs/
│   ├── README.md
│   ├── 01-prd.md
│   ├── 02-architecture.md
│   ├── 03-api-and-data-contracts.md
│   ├── 04-prompts-and-ai-design.md
│   ├── 05-implementation-phases.md
│   ├── 06-testing-deployment-and-demo.md
│   └── process_level_misconception_debugger_build_plan.md
├── frontend/
│   ├── public/
│   │   ├── audio-processor.worklet.js    # 16kHz mono 16-bit PCM AudioWorklet
│   │   ├── favicon.svg
│   │   └── icons.svg
│   ├── src/
│   │   ├── types/
│   │   │   ├── telemetry.ts              # TelemetryEvent & payload union types
│   │   │   ├── simulation.ts             # SimulationGenerateRequest/Response types
│   │   │   └── problem.ts                # ProblemDefinition & mode types
│   │   ├── data/
│   │   │   └── problems.ts               # 3 flagship problems + Freeform config
│   │   ├── services/
│   │   │   ├── api.ts                    # Typed fetch client for /api/*
│   │   │   └── frictionDetector.ts       # Client heuristic scorer + cooldown
│   │   ├── hooks/
│   │   │   ├── useGeminiLive.ts          # Ephemeral token + Gemini Live WSS hook
│   │   │   └── useTelemetryBuffer.ts     # Batched telemetry flush & timeline state
│   │   ├── components/
│   │   │   ├── WorkspaceHeader.tsx       # Problem selector, live controls, manual debug
│   │   │   ├── TelemetryCanvas.tsx       # HTML5 Canvas + vector tool + pre-erase cache
│   │   │   ├── CodeWorkspace.tsx         # Code mode editor + diff/pause telemetry
│   │   │   ├── FrictionTimeline.tsx      # Real-time event & friction score log
│   │   │   ├── SimSandbox.tsx            # Sandboxed iframe + error bridge + stages
│   │   │   └── ReasoningDrawer.tsx       # Trace, snapshot diff, raw HTML inspector
│   │   ├── App.tsx
│   │   ├── App.css
│   │   ├── index.css
│   │   └── main.tsx
│   ├── .env.example
│   ├── firebase.json
│   ├── package.json
│   ├── tsconfig.json
│   └── vite.config.ts                    # Dev proxy /api -> http://localhost:8000
├── backend/
│   ├── app/
│   │   ├── __init__.py
│   │   ├── main.py                       # FastAPI app, CORS, lifespan, routers
│   │   ├── config.py                     # Env configuration & defaults
│   │   ├── schemas.py                    # Pydantic v2 models & response_schema
│   │   ├── prompts.py                    # Live & Synthesis prompt templates
│   │   ├── routes/
│   │   │   ├── __init__.py
│   │   │   ├── health.py                 # GET /api/health
│   │   │   ├── session.py                # POST /api/session/token
│   │   │   ├── telemetry.py              # POST /api/telemetry/log, GET /api/telemetry/{session_id}
│   │   │   └── simulation.py             # POST /api/simulation/generate
│   │   └── services/
│   │       ├── __init__.py
│   │       ├── gemini_service.py         # google-genai Live token + Hydrogen synth
│   │       ├── telemetry_store.py        # Firestore + InMemoryTelemetryStore
│   │       ├── html_validator.py         # Static safety checks + CSP/error-bridge inject
│   │       └── fallback_sims.py          # Verified fallback simulations per problem
│   ├── tests/
│   │   ├── test_health_and_schemas.py
│   │   ├── test_html_validator.py
│   │   ├── test_telemetry_store.py
│   │   └── test_simulation_route.py
│   ├── .env.example
│   ├── Dockerfile
│   └── requirements.txt
├── LICENSE
└── README.md
```
