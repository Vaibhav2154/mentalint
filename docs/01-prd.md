# 01 — Product Requirements Document (PRD): Mentalint

**Product Name:** Mentalint — Process-Level Misconception Debugger  
**Target Theme:** Education (Adaptive Tutoring Companions & Multimodal Learning Aids)  
**Core Stack:** React 19 + TypeScript + Vite 8 | FastAPI + Pydantic v2 + `google-genai` | Gemini Live API (`gemini-3.8-live`) + Gemini 4 Hydrogen (`gemini-4-hydrogen`) | Cloud Firestore, Cloud Run, Firebase Hosting

> **Alignment Note:** The existing `frontend/` workspace uses React 19 with TypeScript (`.tsx`/`.ts`) and Vite 8, updating the `.jsx`/`.js` filenames sketched in [process_level_misconception_debugger_build_plan.md](./process_level_misconception_debugger_build_plan.md).

---

## 1. Problem Statement & Core Thesis

### Why Existing AI Tutors Fail
Conventional AI tutors operate on **final snapshots**: a student uploads a completed worksheet photo or submits finished code, and the model points out surface calculation errors or syntax bugs. This approach misses two critical realities of learning:

1. **Snapshot grading hides the root mental model.** Two students can arrive at the same wrong equation or broken pointer swap for completely different conceptual reasons. Correcting the final line treats the symptom, not the broken intuition.
2. **Static submissions erase cognitive friction.** The richest diagnostic signals occur *while* the student works—specifically when they pause (`>3000ms`), doubt a correct initial intuition, erase or delete valid work, and replace it with a flawed rule.

### Core Value Proposition
**Mentalint** treats problem-solving like a live debugger session for human reasoning. By capturing timestamped stroke/code events, hesitation pauses, pre- and post-erasure canvas snapshots, and optional think-aloud audio in real time, Mentalint detects the exact moment cognitive friction occurs. Rather than lecturing with a wall of text, it synthesizes a **custom, interactive counter-example simulation** rendered live beside the workspace—allowing the learner to manipulate variables, watch their flawed rule falsify itself visually, and repair their mental model.

---

## 2. Target Users & Personas

### Persona 1: STEM / CS Learner ("Maya")
- **Context:** Undergraduate or advanced high school student working through physics free-body diagrams, kinematics, or C memory/pointer concepts.
- **Pain Point:** Often starts with the right physical or programmatic intuition, second-guesses herself mid-problem, overwrites it with a memorized misconception, and gets unhelpful "here is the right answer" feedback from chatbots.
- **Needs:** A distraction-free canvas or code workspace, non-intrusive observation while thinking, and visual interactive experiments that prove *why* a rule breaks without giving away the answer.

### Persona 2: Educator / Hackathon Judge ("Alex")
- **Context:** Instructor, curriculum designer, or hackathon evaluator inspecting *how* the AI diagnosed the learner and whether the intervention is pedagogically sound and technically verifiable.
- **Pain Point:** Black-box AI tutors give no audit trail linking student behavior to diagnostic reasoning or generated code.
- **Needs:** A live **Friction Timeline** highlighting exact pause/erasure timestamps, an inspectable **Reasoning & Code Drawer** showing before/after snapshots, step-by-step Gemini reasoning traces, and clean single-file HTML/JS simulation code.

---

## 3. Product Scope

### MVP Scope (Must-Have for Hackathon Release)
1. **Curated Problem Bank + Freeform Mode:**
   - **Problem 1 (`physics-freefall`):** *Free-Fall in a Vacuum (1 kg vs 10 kg Spheres)* — Canvas mode.
   - **Problem 2 (`physics-incline`):** *Free-Body Diagram on a Frictionless Incline* — Canvas mode.
   - **Problem 3 (`cs-c-pointer-swap`):** *C Pass-by-Value vs Pointer Swap* — Code mode.
   - **Freeform Workspace:** Open canvas/code mode for ad-hoc testing.
2. **Process-Aware Interactive Workspace (Left Pane):**
   - `TelemetryCanvas.tsx`: HTML5 Canvas supporting freehand pen, vector arrow tool, stroke eraser, undo, and clear. Maintains per-stroke IDs, creation timestamps, rolling pre-erasure JPEG snapshots, and a `>3000ms` hesitation detector.
   - `CodeWorkspace.tsx`: Lightweight code workspace for C pointer exercises emitting `code_edit`, `code_delete`, and `hesitation_pause` events.
3. **Real-Time Cognitive Friction Timeline (`FrictionTimeline.tsx`):**
   - Live scrollable feed showing `stroke_add`, `hesitation_pause` (with duration badge), `stroke_erase` / `code_delete`, and `sim_triggered` events, plus a live cognitive friction score indicator.
4. **Live Multimodal Companion (`useGeminiLive.ts`):**
   - Direct browser-to-`gemini-3.8-live` WebSocket via short-lived backend-minted ephemeral token (`POST /api/session/token`).
   - Streams `16kHz` mono 16-bit PCM microphone audio (`AudioWorkletNode`) and compressed JPEG canvas snapshots (`2.5s` interval + immediate push on erasure).
   - Registers the `trigger_misconception_sim` function declaration and invokes backend synthesis automatically when cognitive friction is detected.
5. **Resilient 3-Path Triggering:**
   - **Primary:** Gemini Live `trigger_misconception_sim` tool call.
   - **Secondary (Silent/No-Mic Fallback):** Client-side deterministic heuristic (`frictionDetector.ts`) evaluating pause + erasure/deletion patterns with cooldown protection.
   - **Manual Override:** Explicit **"Debug Misconception Now"** button for instant demo reliability.
6. **Sandboxed Interactive Counter-Example (`SimSandbox.tsx`):**
   - Renders Gemini 4 Hydrogen's single-file HTML/CSS/JS simulation inside `<iframe sandbox="allow-scripts" srcDoc={...} />` with strict CSP blocking all external network requests.
   - Captures iframe runtime errors via `postMessage` and transparently swaps in a pre-verified fallback simulation if needed.
7. **Inspectable Reasoning & Code Drawer (`ReasoningDrawer.tsx`):**
   - Displays `diagnosed_misconception`, `erased_valid_intuition`, `cognitive_friction_signal`, numbered `reasoning_trace`, side-by-side **Before vs. After Erasure** workspace snapshots, and syntax-formatted raw HTML/JS with a copy button.

### Out of Scope / Non-Goals (Hackathon)
- User authentication, OAuth accounts, or multi-tenant authorization.
- Multi-week longitudinal mastery graphs or spaced-repetition scheduling.
- Real-time collaborative multiplayer whiteboards.
- LMS integrations (LTI, Canvas, Google Classroom) or gradebook exports.
- Native iOS/Android apps or offline Electron builds.

---

## 4. Core User Flows

### Flow A: Live Multimodal Auto-Detection (Voice + Canvas)
1. Learner selects *Free-Fall in a Vacuum* from `WorkspaceHeader.tsx` and clicks **Start Live Session**.
2. Browser requests mic permission, fetches an ephemeral token from `POST /api/session/token`, and opens a WebSocket to `gemini-3.8-live`.
3. Learner draws equal downward velocity vectors under the `1 kg` and `10 kg` spheres (`stroke_add`).
4. Learner pauses for `3.6s` (`hesitation_pause`), mutters *"Wait, the 10 kg one is heavier so it pulls faster..."*, and erases the `1 kg` vector (`stroke_erase`), capturing `snapshot_before_b64` and `snapshot_after_b64`.
5. `gemini-3.8-live` recognizes the friction + erased valid intuition and emits a `trigger_misconception_sim` tool call.
6. Frontend calls `POST /api/simulation/generate`; `gemini-4-hydrogen` (`thinking: high`) synthesizes an interactive vacuum-drop tube simulation.
7. Simulation renders in `SimSandbox.tsx`; Live companion prompts Socratically (*"Try toggling air resistance off in the tube and releasing both spheres—what happens to their velocity vectors?"*).

### Flow B: Silent / No-Mic Heuristic Fallback Flow
1. Learner declines microphone access or runs in a noisy room with Mic muted.
2. Telemetry continues buffering to `POST /api/telemetry/log` and evaluating `frictionDetector.ts`.
3. Learner pauses `>=3000ms` and erases a stroke older than `1500ms`. Friction score crosses the `>=75` threshold.
4. Client automatically fires `POST /api/simulation/generate` with `trigger_source: "heuristic"` and `recent_events`, rendering the counter-example without requiring audio.

### Flow C: Judge / Learner Code & Reasoning Inspection Flow
1. After a simulation appears on the right pane, the user clicks the **Inspect Code & Reasoning** tab (`ReasoningDrawer.tsx`).
2. User reviews the diagnosed misconception, the exact erased intuition, before/after canvas frames, and the numbered `reasoning_trace`.
3. User inspects or copies the self-contained `simulation_html` source and verifies zero external scripts or network calls.

### Flow D: Simulation Recovery / Pre-Baked Fallback Flow
1. If `gemini-4-hydrogen` times out, returns malformed HTML, or the iframe emits a `window.onerror` `postMessage`, `SimSandbox.tsx` executes at most one automatic regeneration retry (if server-side) or falls back cleanly to `fallback_sims.py` for the active `problem_id`.
2. `ReasoningDrawer.tsx` displays `fallback_used: true` transparently while keeping the demo seamless.

---

## 5. Functional Requirements

| ID | Requirement | Acceptance / Pass Criteria |
| :--- | :--- | :--- |
| **FR-1** | Problem Switching | User can switch among the 3 curated problems + Freeform mode; switching resets session telemetry cleanly and loads starter canvas/code context. |
| **FR-2** | Canvas Stroke & Snapshot Telemetry | `TelemetryCanvas.tsx` tracks individual stroke IDs, creation timestamps, erasures, undos, and preserves a pre-erasure JPEG frame (`snapshot_before_b64`) plus post-erasure frame (`snapshot_after_b64`). |
| **FR-3** | Code Mode Telemetry | `CodeWorkspace.tsx` tracks edits, deletions (`code_delete`), and pauses (`hesitation_pause`) for the C pointer swap problem using the unified `TelemetryEvent` schema. |
| **FR-4** | Hesitation Detection | Idle time `>3000ms` after at least one edit/stroke emits a `hesitation_pause` event with exact `preceding_pause_ms` and logs it to `FrictionTimeline.tsx`. |
| **FR-5** | Ephemeral Token Minting | `POST /api/session/token` mints a short-lived token server-side so `GEMINI_API_KEY` never appears in frontend bundles or browser network requests. |
| **FR-6** | Telemetry Persistence | `POST /api/telemetry/log` persists batched events to Cloud Firestore (`sessions/{session_id}/events`) when configured, or `InMemoryTelemetryStore` locally, and `GET /api/telemetry/{session_id}` retrieves the rolling window. |
| **FR-7** | Live Multimodal Streaming | `useGeminiLive.ts` streams 16kHz 16-bit PCM audio and `<=768px` JPEG snapshots every `2.5s` (and immediately on `stroke_erase`) to `gemini-3.8-live`. |
| **FR-8** | Structured Simulation Synthesis | `POST /api/simulation/generate` invokes `gemini-4-hydrogen` with strict `response_schema`, validates HTML safety via `HtmlValidator`, and returns all diagnostic fields plus `simulation_html`. |
| **FR-9** | Sandboxed Simulation Rendering | `SimSandbox.tsx` renders `simulation_html` inside `<iframe sandbox="allow-scripts" srcDoc={...} />` with zero external CDN dependencies and surfaces/recovers from runtime errors. |
| **FR-10** | Reasoning & Code Inspection | `ReasoningDrawer.tsx` renders diagnosis summary, numbered reasoning trace, before/after snapshot diff, validation status, and copyable HTML/JS source. |

---

## 6. Non-Functional Requirements

### Latency & Responsiveness
- **Ephemeral token mint (`POST /api/session/token`):** `< 500 ms` P95.
- **Telemetry batch ingestion (`POST /api/telemetry/log`):** `< 200 ms` P95.
- **Gemini Live tool invocation after erasure:** `< 2.0 s` perceived latency from `stroke_erase` to `trigger_misconception_sim`.
- **Simulation synthesis (`POST /api/simulation/generate`):** `< 12 s` target (with immediate skeleton + stage indicator in `SimSandbox.tsx` showing *"Diagnosing mental model → Synthesizing counter-example..."*).

### Security, Privacy & Sandboxing
- **API Key Isolation:** `GEMINI_API_KEY` stays strictly in Cloud Run Secret Manager / backend `.env`; frontend uses ephemeral tokens only.
- **Iframe Isolation:** `SimSandbox.tsx` enforces `sandbox="allow-scripts"` (no `allow-same-origin`, no `allow-top-navigation`, no `allow-forms`).
- **CSP Hardening:** `html_validator.py` injects `<meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src data:;">` and rejects external URLs or `fetch`/`XMLHttpRequest` calls.

### Graceful Degradation & Reliability
- **Zero-Credential Local Dev:** Backend boots cleanly with `TELEMETRY_STORE_MODE=memory` if Firestore credentials are absent.
- **Mic-Free Operation:** Heuristic friction detector (`frictionDetector.ts`) and manual debug trigger guarantee full usability without audio.
- **Fallback Simulations:** Curated, pre-tested HTML simulations for all 3 flagship problems ensure zero broken demos if upstream synthesis fails.

---

## 7. Success Metrics & Hackathon Judging Alignment

| Dimension | Target Metric / Evidence |
| :--- | :--- |
| **Technical Execution** | End-to-end closed loop from live stroke erasure + pause → `gemini-3.8-live` tool call → `gemini-4-hydrogen` structured HTML output → zero-error sandboxed simulation render. |
| **Innovation (Process-Level)** | Demonstrates cognitive friction signals (`hesitation_pause`, `stroke_erase`, `snapshot_before_b64` vs `snapshot_after_b64`) that static snapshot tutors cannot observe. |
| **Pedagogical Impact** | Interactive counter-examples explicitly falsify the student's broken rule via direct manipulation rather than revealing the final answer. |
| **Transparency & Inspectability** | Judges can inspect the full `reasoning_trace`, friction timeline, before/after images, and clean single-file HTML/JS in real time. |
