# Sprint Build Plan: Process-Level Misconception Debugger

**Target Theme:** Education (Adaptive Tutoring Companions & Multimodal Learning Aids)  
**Core Stack:** React (Vite) + FastAPI + Google Ecosystem (Gemini Live API, Gemini 4 Hydrogen, Antigravity 2.0, Firestore, Cloud Run, Firebase Hosting)

---

## 1. Executive Summary & Core Value Proposition

Existing AI tutors grade final snapshots and point out surface syntax or calculation errors, ignoring the **flawed underlying mental model** that caused the mistake. Furthermore, static image uploads erase *hesitations, erasures, and backtracking*—the clearest signals of cognitive friction.

The **Process-Level Misconception Debugger** captures live stroke/keystroke telemetry, pause durations, and optional voice think-alouds in real time. When the system detects a student erasing a valid intuition to apply a broken rule, it dynamically synthesizes and renders a **custom, interactive counter-example simulation**—complete with inspectable code and diagnostic reasoning traces in Google AI Studio / Antigravity.

---

## 2. System Architecture

| Layer | Technologies | Responsibilities |
| :--- | :--- | :--- |
| **Frontend Client** | React, Vite, HTML5 Canvas / Excalidraw (Math/Physics) or Monaco Editor (Code), Web Audio API | Captures timestamped stroke/code events, idle pauses (`>3s`), and erasures; streams 16kHz PCM audio and periodic JPEG workspace frames; renders generated counter-example simulations inside a sandboxed `<iframe>` alongside an inspectable reasoning drawer. |
| **Orchestration Backend** | FastAPI, `google-genai` Python SDK, `pydantic`, `firebase-admin` | Mints short-lived ephemeral tokens for direct browser-to-Gemini Live WebSocket connections, persists telemetry logs to Cloud Firestore, and runs high-reasoning counter-example generation. |
| **Live Multimodal Engine** | **Gemini Live API** (`gemini-3.8-live`) | Maintains a stateful bidirectional WebSocket (`BidiGenerateContent`) ingesting live audio + canvas snapshots and firing a `trigger_misconception_sim` function call upon detecting cognitive friction. |
| **Synthesis & Verification** | **Gemini 4 Hydrogen** (`gemini-4-hydrogen`, `thinking: high`) + **Antigravity Agent** (`antigravity-preview-09-2026`) | Diagnoses the exact cognitive misconception, outputs a verifiable reasoning trace, and generates single-file HTML/CSS/JS interactive counter-examples verified in Antigravity's Linux sandbox. |
| **Dev & Cloud Infrastructure** | **Google AI Studio Build**, **Google Antigravity 2.0**, **Cloud Firestore**, **Google Cloud Run**, **Firebase Hosting** | Prototypes prompts in AI Studio Build, exports context into Antigravity 2.0 for multi-file development and browser verification, and deploys to Cloud Run + Firebase Hosting. |

---

## 3. Repository & Directory Structure

```text
misconception-debugger/
├── frontend/                     # React + Vite application
│   ├── src/
│   │   ├── components/
│   │   │   ├── TelemetryCanvas.jsx   # Interactive canvas/code editor + event emitter
│   │   │   ├── FrictionTimeline.jsx  # Real-time visual log of pauses & erasures
│   │   │   ├── SimSandbox.jsx        # Sandboxed <iframe> counter-example renderer
│   │   │   └── ReasoningDrawer.jsx   # Inspectable Gemini reasoning & raw JS/HTML viewer
│   │   ├── hooks/
│   │   │   └── useGeminiLive.js      # WebSocket hook for 16kHz PCM audio + JPEG frames
│   │   └── App.jsx
│   ├── firebase.json
│   └── package.json
├── backend/                      # FastAPI application
│   ├── app/
│   │   ├── main.py                   # FastAPI entrypoint & CORS config
│   │   ├── routes/
│   │   │   ├── session.py            # Ephemeral token minting for Gemini Live API
│   │   │   ├── telemetry.py          # Firestore batch logging for stroke/pause events
│   │   │   └── simulation.py         # Structured simulation synthesis via Gemini 4 Hydrogen
│   │   ├── schemas.py                # Pydantic models for telemetry & structured outputs
│   │   └── prompts.py                # System instructions & Socratic diagnostic prompts
│   ├── Dockerfile
│   └── requirements.txt
└── README.md
```

---

## 4. Data Contracts & Telemetry Schema

### A. Frontend Telemetry Event Stream
Emitted by `TelemetryCanvas.jsx` into a rolling buffer and synced to FastAPI / Gemini Live:

```json
{
  "session_id": "sess_98a7bc12",
  "timestamp_ms": 1732681204500,
  "event_type": "stroke_erase",
  "payload": {
    "target_id": "vec_normal_force_01",
    "duration_since_creation_ms": 4800,
    "preceding_pause_ms": 3650,
    "snapshot_before_b64": "<jpeg_frame_before>",
    "snapshot_after_b64": "<jpeg_frame_after>"
  }
}
```

### B. Gemini Structured Output Schema (`POST /api/simulation/generate`)
Enforced via `response_schema` in `google-genai` so the React client always receives deterministic, renderable output:

```json
{
  "diagnosed_misconception": "Confuses gravitational mass with free-fall acceleration in a vacuum",
  "erased_valid_intuition": "Student initially drew equal-length downward velocity vectors for both 1kg and 10kg spheres before erasing the 1kg vector after a 3.6s pause.",
  "cognitive_friction_signal": "3.65s hesitation followed by deletion of valid equal-acceleration vector and verbal remark 'heavier pulls faster'.",
  "reasoning_trace": [
    "1. Observed initial valid representation of uniform gravitational acceleration.",
    "2. Detected hesitation and erasure when mass values (1kg vs 10kg) were annotated.",
    "3. Diagnosed intuitive Aristotelian force-proportional-to-velocity misconception.",
    "4. Designed an interactive vacuum-drop tube simulation with toggleable air resistance and real-time velocity vectors to falsify the mass-dependent speed hypothesis."
  ],
  "simulation_html": "<!DOCTYPE html><html>...</html>"
}
```

---

## 5. Step-by-Step Sprint Execution Plan

### Phase 1: Prompt & Schema Prototyping (Google AI Studio Build)
1. Open **Google AI Studio Build** and test the multimodal misconception prompt using 2–3 pairs of "Before Erasure" and "After Erasure" canvas images plus a short think-aloud transcript.
2. Configure **Gemini 4 Hydrogen** (`gemini-4-hydrogen`) with `thinking` enabled and bind the strict JSON `response_schema` above.
3. Verify that `simulation_html` produces a completely self-contained HTML5/Canvas/JS interactive widget with zero external CDN dependencies so it runs reliably inside an isolated `<iframe>`.
4. Export the project directly from **AI Studio Build $\rightarrow$ Google Antigravity 2.0** to preserve full prompt and schema context.

### Phase 2: FastAPI Backend Implementation (`/backend`)
1. Initialize FastAPI with `google-genai`, `fastapi`, `uvicorn`, `pydantic`, and `firebase-admin`.
2. **`POST /api/session/token`**: Use the `google-genai` client (`client.auth_tokens.create(...)`) to issue short-lived ephemeral tokens so the React browser client can connect directly to `gemini-3.8-live` over WebSockets without exposing server API keys.
3. **`POST /api/telemetry/log`**: Accept batched telemetry arrays (`stroke_add`, `stroke_erase`, `hesitation_pause`) and write them to **Cloud Firestore** under `sessions/{session_id}/events`.
4. **`POST /api/simulation/generate`**:
   * Fetch the last 30 seconds of telemetry events from Firestore + the Live API tool-call arguments.
   * Call `gemini-4-hydrogen` via `google-genai` to generate the diagnostic JSON payload.
   * *(Optional Validation)* Pass `simulation_html` to the **Antigravity Agent** sandbox to verify zero JS syntax errors before returning the response to React.

### Phase 3: React Frontend & Gemini Live Integration (`/frontend`)
1. **Interactive Workspace (`TelemetryCanvas.jsx`)**:
   * Build a split-screen React UI: **Left Pane** (Interactive Canvas/Code Editor + Live Friction Timeline + Mic Control) and **Right Pane** (Interactive Counter-Example Tab + Inspect Code & Reasoning Tab).
   * Track `pointerdown`/`pointerup` or editor deltas; fire a `hesitation_pause` event whenever idle time exceeds `3000ms` mid-problem.
2. **Gemini Live Hook (`useGeminiLive.js`)**:
   * Capture microphone audio via `AudioWorkletNode` downsampled to 16kHz 16-bit PCM and stream over WebSocket to `gemini-3.8-live`.
   * Stream compressed `image/jpeg` snapshots of the canvas every `2.5s` and immediately upon any `stroke_erase` event.
   * Register the `trigger_misconception_sim` tool declaration in the Live API session setup; when Gemini invokes this tool, immediately call FastAPI's `POST /api/simulation/generate`.
3. **Sandboxed Counter-Example & Inspector (`SimSandbox.jsx` & `ReasoningDrawer.jsx`)**:
   * Render `simulation_html` inside `<iframe sandbox="allow-scripts" srcDoc={simulationHtml} />`.
   * Expose the step-by-step `reasoning_trace` and raw HTML/JS code in the adjacent tab so learners—and hackathon judges—can inspect exactly how Gemini diagnosed the mental model.

### Phase 4: Verification & Cloud Deployment
1. **Automated Browser Verification**: Use **Google Antigravity 2.0's** built-in browser agent to simulate drawing a valid physics vector/code pointer, pausing 4 seconds, erasing it, and confirming the counter-example simulation renders cleanly.
2. **Backend Deploy**: Containerize `/backend` and deploy to **Google Cloud Run** with `GEMINI_API_KEY` stored in Secret Manager.
3. **Frontend Deploy**: Build the React bundle (`npm run build`) and deploy to **Firebase Hosting**, routing `/api/**` rewrites to your Cloud Run service.

---

## 6. Hackathon Demo Script (3-Minute Pitch Flow)

1. **0:00–0:45 — The Hook & Live Mistake:** Open the React workspace on a classic misconception problem (e.g., *C pass-by-value pointer swap* or *Newtonian free-body forces on an incline*). Draw/write the **correct** first step, pause for 4 seconds while thinking aloud, erase it, and write the **broken** rule.
2. **0:45–1:30 — Real-Time Friction Detection:** Point out the live Friction Timeline flagging the `4.0s` hesitation + deletion, and show `gemini-3.8-live` automatically triggering `trigger_misconception_sim` without the user clicking "Submit" or asking for help.
3. **1:30–2:30 — Interactive Counter-Example:** Interact with the newly generated simulation on the right pane—adjusting sliders to watch the flawed rule break in real time—then fix the mistake on the left canvas.
4. **2:30–3:00 — Inspectable AI Studio / Antigravity Trace:** Switch to the **Inspect Code & Reasoning** tab (and Antigravity Artifact view) to show judges the exact cognitive diagnosis trace and clean single-file code generated on the fly.