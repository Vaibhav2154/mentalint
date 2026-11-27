# 05 — Phased Implementation Plan & Milestones

This plan breaks Mentalint's build into **five concrete, testable phases** (Phase 0 through Phase 4), tailored to the current repository state (`frontend/` already scaffolded with React 19 + TypeScript + Vite 8; `backend/` empty and ready to initialize).

---

## 1. Execution Dependency Flow

```mermaid
flowchart LR
    P0["Phase 0: Foundation & Contracts"]
    P1["Phase 1: Backend Core & Prompt Engine"]
    P2["Phase 2: Frontend Workspace & Telemetry"]
    P3["Phase 3: Gemini Live Closed Loop"]
    P4["Phase 4: Verification, Cloud Deploy & Demo"]

    P0 --> P1
    P0 --> P2
    P1 --> P3
    P2 --> P3
    P3 --> P4
```

> **Parallelism Note:** Once **Phase 0** locks the REST endpoints, Pydantic v2 models, and TypeScript types, **Phase 1 (Backend)** and **Phase 2 (Frontend UI & Telemetry)** can be executed in parallel without blocking each other.

---

## 2. Phase Summary Matrix

| Phase | Name | Primary Deliverables | Estimated Effort | Exit Gate |
| :--- | :--- | :--- | :--- | :--- |
| **Phase 0** | Foundation, Environment & Contracts | `backend/` project setup, `.env.example`, Vite `/api` proxy, shared schemas/types, `GET /api/health` | ~1–2 hrs | Vite proxies `/api/health` → FastAPI `200 OK`; `npm run build` passes |
| **Phase 1** | Backend Core, Prompts & Simulation Engine | AI Studio prompt prototyping, `gemini_service.py`, `html_validator.py`, `fallback_sims.py`, `telemetry_store.py`, all REST routes, `pytest` suite | ~4–6 hrs | `pytest` passes; live `POST /api/simulation/generate` outputs valid CSP-safe HTML |
| **Phase 2** | Interactive Workspace & Friction Telemetry | Split-screen layout, `TelemetryCanvas.tsx`, `CodeWorkspace.tsx`, `FrictionTimeline.tsx`, `frictionDetector.ts`, `SimSandbox.tsx`, `ReasoningDrawer.tsx` | ~5–7 hrs | All 3 problems log strokes/code, pauses (`>3s`), pre/post snapshots, and render manual sims |
| **Phase 3** | Gemini Live Multimodal Integration | `audio-processor.worklet.js`, `useGeminiLive.ts`, `trigger_misconception_sim` loop, heuristic fallback + cooldown, iframe error bridge | ~4–5 hrs | Speak + pause + erase triggers Live API tool call → sim renders → voice guides student |
| **Phase 4** | Verification, Cloud Deployment & Demo Polish | Antigravity browser E2E verification, `Dockerfile` → Cloud Run, `firebase.json` → Firebase Hosting, 3-min demo rehearsal | ~3–4 hrs | Deployed production URL passes full E2E flow with zero runtime errors |

---

## 3. Detailed Phase Breakdown

### Phase 0: Foundation, Environment & Contracts

**Objective:** Establish a working local dev loop between `frontend/` and `backend/` and lock the shared API/telemetry contracts before feature work begins.

**Tasks:**
1. Initialize `backend/` Python environment using `uv` and create `backend/requirements.txt` (`fastapi`, `uvicorn[standard]`, `pydantic`, `pydantic-settings`, `google-genai`, `firebase-admin`, `pytest`, `httpx`).
2. Create `backend/.env.example` and `frontend/.env.example` documenting all required and optional variables.
3. Configure `/api` dev proxy in `frontend/vite.config.ts` targeting `http://localhost:8000`.
4. Author shared contracts:
   - `backend/app/schemas.py` (Pydantic v2 models for health, session token, telemetry events, simulation request/response, and `GeminiSimulationOutput`)
   - `frontend/src/types/telemetry.ts`
   - `frontend/src/types/simulation.ts`
   - `frontend/src/types/problem.ts`
5. Implement `backend/app/config.py`, `backend/app/routes/health.py`, and `backend/app/main.py` with CORS and `/api/health`.

**Dependencies:** None (starting phase).

**Acceptance Criteria:**
- `uvicorn app.main:app --reload --port 8000` boots cleanly with zero missing-credential errors.
- `curl http://localhost:8000/api/health` and `curl http://localhost:5173/api/health` (with Vite running) both return `200 OK` JSON.
- `cd frontend && npm run lint && npm run build` passes cleanly.

---

### Phase 1: Backend Core, Prompt Prototyping & Simulation Engine

**Objective:** Build and test the complete FastAPI backend, verify `gemini-4-hydrogen` simulation synthesis quality in Google AI Studio Build / test scripts, and ensure strict HTML validation and fallback safety.

**Tasks:**
1. **Prompt & Schema Prototyping (Google AI Studio Build):**
   - Test `SYNTHESIS_SYSTEM_PROMPT` and `GeminiSimulationOutput` schema against fixture before/after canvas PNG/JPEG pairs and verbal transcripts for all 3 flagship problems (`physics-freefall`, `physics-incline`, `cs-c-pointer-swap`).
   - Verify generated `simulation_html` contains zero external CDNs, renders cleanly at `500px` width, and exposes interactive controls.
2. **Prompts & Services:**
   - Implement `backend/app/prompts.py` (Live system instruction + tool declaration + Hydrogen synthesis prompt builder).
   - Implement `backend/app/services/telemetry_store.py` (`TelemetryStore` protocol with `InMemoryTelemetryStore` and `FirestoreTelemetryStore`).
   - Implement `backend/app/services/html_validator.py` (static network/CDN checks + CSP `<meta>` and `window.onerror` `postMessage` injection).
   - Implement `backend/app/services/fallback_sims.py` (3 pre-verified, high-polish interactive HTML simulations matching the 3 flagship problems + generic fallback).
   - Implement `backend/app/services/gemini_service.py` (ephemeral token minting via `client.auth_tokens.create` and structured `gemini-4-hydrogen` generation).
3. **REST Routes:**
   - `backend/app/routes/session.py` (`POST /api/session/token`)
   - `backend/app/routes/telemetry.py` (`POST /api/telemetry/log`, `GET /api/telemetry/{session_id}`)
   - `backend/app/routes/simulation.py` (`POST /api/simulation/generate`)
4. **Automated Tests:**
   - `backend/tests/test_health_and_schemas.py`
   - `backend/tests/test_html_validator.py`
   - `backend/tests/test_telemetry_store.py`
   - `backend/tests/test_simulation_route.py` (mocking `google-genai` for deterministic CI + optional live smoke test).

**Dependencies:** Phase 0.

**Acceptance Criteria:**
- `cd backend && pytest` passes 100% of unit and route tests.
- `HtmlValidator` rejects `<script src="https://...">` and `fetch(...)` while preserving valid inline `<canvas>` simulations.
- With a valid `GEMINI_API_KEY`, calling `POST /api/simulation/generate` returns a complete `SimulationGenerateResponse` whose `simulation_html` opens cleanly in a standalone browser tab with zero console errors.

---

### Phase 2: Interactive Workspace & Cognitive Friction Telemetry (Frontend)

**Objective:** Build the split-screen React + TypeScript interface, process-aware canvas and code workspaces, friction timeline, deterministic heuristic detector, and sandboxed simulation/reasoning panes.

**Tasks:**
1. **Data & API Layer:**
   - `frontend/src/data/problems.ts` (3 flagship problems + Freeform mode with prompts, starter code, and demo hints).
   - `frontend/src/services/api.ts` (typed wrappers for `/api/health`, `/api/session/token`, `/api/telemetry/log`, `/api/telemetry/{session_id}`, `/api/simulation/generate`).
   - `frontend/src/services/frictionDetector.ts` (rolling 15s scorer + 20s cooldown manager).
   - `frontend/src/hooks/useTelemetryBuffer.ts` (in-memory timeline state + debounced batch flush every `1.5s` or immediate flush on `stroke_erase`/`code_delete`).
2. **Workspaces (Left Pane):**
   - `frontend/src/components/WorkspaceHeader.tsx` (problem selector, live session controls, status badge, manual **"Debug Misconception Now"** trigger).
   - `frontend/src/components/TelemetryCanvas.tsx` (HTML5 Canvas with Pen, Arrow, Eraser, Undo, Clear; stroke registry with IDs & timestamps; rolling pre-erase `<=768px` JPEG cache; `>3000ms` hesitation timer).
   - `frontend/src/components/CodeWorkspace.tsx` (monospace editor for `cs-c-pointer-swap` emitting `code_edit`, `code_delete`, `hesitation_pause`, plus offscreen text snapshot for Live API).
   - `frontend/src/components/FrictionTimeline.tsx` (real-time visual event stream + live friction score bar).
3. **Simulation & Inspection (Right Pane):**
   - `frontend/src/components/SimSandbox.tsx` (`<iframe sandbox="allow-scripts" srcDoc={...} />`, loading stage indicator, empty state).
   - `frontend/src/components/ReasoningDrawer.tsx` (diagnosis summary cards, numbered `reasoning_trace`, before/after erasure image diff, validation badge, copyable raw HTML/JS viewer).
   - `frontend/src/App.tsx` & `frontend/src/App.css` (responsive split-screen layout).

**Dependencies:** Phase 0 (can run in parallel with Phase 1 using mock/live `/api/simulation/generate`).

**Acceptance Criteria:**
- Drawing vectors, pausing `>3000ms`, and erasing emits `stroke_add` → `hesitation_pause` → `stroke_erase` with non-empty `snapshot_before_b64` and `snapshot_after_b64`.
- Switching to `cs-c-pointer-swap` loads C starter code and logs `code_edit` / `code_delete` / `hesitation_pause`.
- Clicking **"Debug Misconception Now"** (or crossing heuristic score `>=75`) invokes `POST /api/simulation/generate`, renders the interactive iframe in `SimSandbox.tsx`, and populates `ReasoningDrawer.tsx`.
- `npm run lint && npm run build` passes with zero TypeScript or ESLint errors.

---

### Phase 3: Gemini Live Multimodal Integration & Closed Loop

**Objective:** Wire real-time 16kHz audio + periodic/event JPEG streaming to `gemini-3.8-live` and connect `trigger_misconception_sim` end-to-end with Socratic voice coaching and runtime recovery.

**Tasks:**
1. Create `frontend/public/audio-processor.worklet.js` (AudioWorkletProcessor downsampling mic input to `16kHz` mono 16-bit PCM `Int16Array` chunks).
2. Implement `frontend/src/hooks/useGeminiLive.ts`:
   - Fetch ephemeral token via `POST /api/session/token`.
   - Open `BidiGenerateContentConstrained` WebSocket and send setup payload with `LIVE_SYSTEM_INSTRUCTION` and `trigger_misconception_sim` tool declaration.
   - Stream PCM audio chunks and `2.5s` JPEG snapshots (+ immediate snapshot push on `stroke_erase`/`code_delete`).
   - Listen for `toolCall` messages (`trigger_misconception_sim`), guard against cooldown overlap with `frictionDetector.ts`, call `POST /api/simulation/generate`, render result, and send `toolResponse` back to `gemini-3.8-live` for Socratic voice guidance.
   - Play back Gemini Live's `AUDIO` response modality cleanly through Web Audio API (with mute/interrupt support).
3. Wire `MENTALINT_SIM_ERROR` `postMessage` listener in `SimSandbox.tsx` to detect runtime JS errors inside the sandboxed iframe and trigger clean fallback recovery.
4. Polish `ReasoningDrawer.tsx` to display `trigger_source` (`live_tool_call` vs `heuristic` vs `manual`) and any `transcript_excerpt`.

**Dependencies:** Phase 1 and Phase 2.

**Acceptance Criteria:**
- Starting a Live Session mints an ephemeral token without exposing `GEMINI_API_KEY` in browser DevTools.
- Speaking aloud while pausing `>3s` and erasing a valid vector automatically invokes `trigger_misconception_sim`, renders the simulation in `SimSandbox.tsx`, and produces a brief Socratic audio prompt.
- Revoking mic permission gracefully degrades to silent heuristic mode without crashing the UI.

---

### Phase 4: Verification, Cloud Deployment & Demo Polish

**Objective:** Verify the entire user journey via automated browser testing, containerize and deploy to Google Cloud Run + Firebase Hosting, and rehearse the 3-minute hackathon pitch.

**Tasks:**
1. **Automated Browser Verification (Antigravity 2.0):**
   - Run automated browser verification simulating: load `physics-freefall` → draw two equal downward velocity arrows → wait `4s` → erase the `1 kg` arrow → draw broken shorter arrow → verify `FrictionTimeline`, `SimSandbox` iframe rendering (zero `MENTALINT_SIM_ERROR` events), and `ReasoningDrawer` trace/diff.
   - Repeat smoke verification on `cs-c-pointer-swap` (code mode).
2. **Backend Container & Cloud Run Deploy:**
   - Create `backend/Dockerfile` (Python slim image, `uvicorn` entrypoint listening on `$PORT`).
   - Provision Cloud Firestore (Native mode) and store `GEMINI_API_KEY` in Google Secret Manager.
   - Deploy `backend/` to Google Cloud Run with `TELEMETRY_STORE_MODE=firestore` and verify `/api/health`.
3. **Frontend Production Build & Firebase Hosting Deploy:**
   - Create `frontend/firebase.json` hosting `frontend/dist` and rewriting `/api/**` to the Cloud Run service.
   - Run `npm run build` and `firebase deploy --only hosting`.
4. **Demo Polish & Rehearsal:**
   - Verify loading states, responsive layout at `1280×720` and `1440×900` projector resolutions, and demo fallback paths (`06-testing-deployment-and-demo.md`).

**Dependencies:** Phase 3.

**Acceptance Criteria:**
- Automated browser E2E verification passes on both local and deployed Firebase Hosting URLs.
- Cloud Run logs show Firestore writes under `sessions/{session_id}/events` and `simulations/{simulation_id}`.
- 3-minute live demo rehearsed end-to-end with verified silent/fallback contingency.

---

## 4. Risk Register & Mitigation Matrix

| Risk | Likelihood | Impact | Mitigation Strategy |
| :--- | :--- | :--- | :--- |
| **Gemini Live WebSocket instability or conference Wi-Fi drop** | Medium | High | Dual local heuristic detector (`frictionDetector.ts`) + manual **"Debug Misconception Now"** button allow full synthesis without Live WSS. |
| **Noisy hackathon venue breaks microphone / STT** | High | Medium | Mic mute toggle + `frictionDetector.ts` works purely on canvas/code pauses and erasures without audio. |
| **`gemini-4-hydrogen` emits malformed JS or external CDN link** | Medium | High | Strict `response_schema`, `HtmlValidator` static rejection + CSP injection, and instant swap to pre-verified `fallback_sims.py`. |
| **Latency spike (`>12s`) during synthesis on stage** | Medium | Medium | Multi-stage progress UX in `SimSandbox.tsx`, resize JPEG snapshots to `<=768px`, and keep 30s telemetry window compact. |
| **Firestore credentials missing in local dev** | High (local) | Low | `TelemetryStore` defaults to `InMemoryTelemetryStore` when GCP credentials are absent so local dev works out of the box. |
| **Double-triggering (Live tool + heuristic fire together)** | Medium | Low | Shared `20s` cooldown lock in `App.tsx` / `frictionDetector.ts` deduplicates concurrent triggers. |
