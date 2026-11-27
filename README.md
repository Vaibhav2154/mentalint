# Mentalint — Process-Level Misconception Debugger

Real-time multimodal AI tutor that detects **cognitive friction**—hesitation pauses (`>3s`), erasures of valid intuition, and code backtracking—and dynamically synthesizes **interactive counter-example simulations** to repair flawed mental models.

> Existing AI tutors grade final snapshots. Mentalint debugs the *process* while the learner thinks.

---

## Core Architecture & Stack

- **Frontend (`frontend/`):** React 19 + TypeScript + Vite 8 + CodeMirror 6 (split-screen HTML5 Canvas / Multi-language Code workspace, 154-problem `⌘K` Problem & DSA Sheet Browser, live Cognitive Friction Timeline, Web Audio `16kHz` PCM worklet with optional-mic Vision-Only Live mode, sandboxed `<iframe>` counter-example renderer, and inspectable reasoning drawer with Light/Dark theme).
- **Backend (`backend/`):** FastAPI + Pydantic v2 + `google-genai` SDK + `firebase-admin` (with automatic `InMemoryTelemetryStore` fallback for zero-config local dev, plus 154-problem catalog API `/api/problems`).
- **AI Pipeline:**
  - **Gemini Live API (`gemini-3.8-live`):** Direct browser WebSocket via ephemeral tokens; streams optional 16kHz PCM audio + canvas/code frames and fires `trigger_misconception_sim` on cognitive friction.
  - **Gemini 4 Hydrogen (`gemini-4-hydrogen`, `thinking: HIGH`):** Diagnoses the broken mental model with a numbered `reasoning_trace` and generates zero-CDN single-file HTML/CSS/JS counter-examples hardened with strict CSP and an iframe error bridge.
- **Cloud Infrastructure:** Cloud Firestore (Native mode), Google Cloud Run (Secret Manager), Firebase Hosting (`/api/**` rewrite), and Docker Compose for local development.

---

## Documentation Suite

| Document | Description |
| :--- | :--- |
| [docs/README.md](./docs/README.md) | Documentation index and project overview |
| [docs/01-prd.md](./docs/01-prd.md) | Product Requirements Document: thesis, personas, MVP scope, user flows, FR/NFRs |
| [docs/02-architecture.md](./docs/02-architecture.md) | System architecture, Mermaid sequence flow, state machines, ADRs, and directory blueprint |
| [docs/03-api-and-data-contracts.md](./docs/03-api-and-data-contracts.md) | REST API specs, TypeScript & Pydantic v2 schemas, Gemini Live contracts, Firestore model |
| [docs/04-prompts-and-ai-design.md](./docs/04-prompts-and-ai-design.md) | Live & Synthesis prompts, friction scoring heuristic, CSP validator, and flagship problem bank |
| [docs/05-implementation-phases.md](./docs/05-implementation-phases.md) | 5-phase implementation plan (Phases 0–4), tasks, exit gates, and risk register |
| [docs/06-testing-deployment-and-demo.md](./docs/06-testing-deployment-and-demo.md) | Local dev setup, Docker Compose, automated E2E tests, Cloud Run + Firebase deploy, and 3-min pitch script |
| [docs/process_level_misconception_debugger_build_plan.md](./docs/process_level_misconception_debugger_build_plan.md) | Original seed sprint plan (preserved reference) |

---

## Implementation Status

| Phase | Focus | Status |
| :--- | :--- | :--- |
| **Phase 0** | Foundation, Environment & Contracts | ✅ Complete |
| **Phase 1** | Backend Core, Prompts, HTML Validator & Simulation Engine | ✅ Complete |
| **Phase 2** | Interactive Workspace, CodeMirror IDE, Friction Telemetry & 154-Problem Library | ✅ Complete |
| **Phase 3** | Gemini Live Multimodal Closed Loop (Voice + Vision & Vision-Only Modes) | ✅ Complete |
| **Phase 4** | Automated Browser E2E, Docker/Cloud Run + Firebase Hosting & Demo Polish | ✅ Complete |

---

## Quick Start

### Option 1: Docker Compose (Fastest)
```bash
cp backend/.env.example backend/.env   # set GEMINI_API_KEY
docker compose up --build
```
Open `http://localhost:5173`.

### Option 2: Native Local Dev
```bash
# Terminal 1 — Backend
cd backend && uv venv && source .venv/bin/activate
uv pip install -r requirements.txt
cp .env.example .env   # set GEMINI_API_KEY
uvicorn app.main:app --reload --port 8000

# Terminal 2 — Frontend
cd frontend && npm ci && npm run dev
```

### Verification & Cloud Deployment
```bash
# Backend tests (65 tests including live smoke)
cd backend && .venv/bin/pytest -v

# Automated Chromium E2E verification
E2E_BASE_URL=http://localhost:5173 node scripts/e2e_verify.mjs

# Deploy to Google Cloud Run + Firestore + Firebase Hosting
export PROJECT_ID="your-mentalint-gcp-project"
export GEMINI_API_KEY="AIza..."
bash scripts/deploy-gcp.sh
```

See [docs/06-testing-deployment-and-demo.md](./docs/06-testing-deployment-and-demo.md) for detailed prerequisites, manual deploy commands, and the 3-minute hackathon demo script.
