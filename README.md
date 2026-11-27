# Mentalint — Process-Level Misconception Debugger

Real-time multimodal AI tutor that detects **cognitive friction**—hesitation pauses (`>3s`), erasures of valid intuition, and backtracking—and dynamically synthesizes **interactive counter-example simulations** to repair flawed mental models.

> Existing AI tutors grade final snapshots. Mentalint debugs the *process* while the learner thinks.

---

## Core Architecture & Stack

- **Frontend (`frontend/`):** React 19 + TypeScript + Vite 8 (split-screen HTML5 Canvas / Code workspace, live Cognitive Friction Timeline, Web Audio `16kHz` PCM worklet, sandboxed `<iframe>` counter-example renderer, and inspectable reasoning drawer).
- **Backend (`backend/`):** FastAPI + Pydantic v2 + `google-genai` SDK + `firebase-admin` (with automatic `InMemoryTelemetryStore` fallback for zero-config local dev).
- **AI Pipeline:**
  - **Gemini Live API (`gemini-3.8-live`):** Direct browser WebSocket via ephemeral tokens; streams audio + canvas frames and fires `trigger_misconception_sim` on cognitive friction.
  - **Gemini 4 Hydrogen (`gemini-4-hydrogen`, `thinking: high`):** Diagnoses the broken mental model with a numbered `reasoning_trace` and generates zero-CDN single-file HTML/CSS/JS counter-examples hardened with strict CSP.
- **Cloud Infrastructure:** Cloud Firestore, Google Cloud Run (Secret Manager), and Firebase Hosting (`/api/**` rewrite).

---

## Documentation Suite

| Document | Description |
| :--- | :--- |
| [docs/README.md](./docs/README.md) | Documentation index and current repository status |
| [docs/01-prd.md](./docs/01-prd.md) | Product Requirements Document: thesis, personas, MVP scope, user flows, FR/NFRs |
| [docs/02-architecture.md](./docs/02-architecture.md) | System architecture, Mermaid sequence flow, state machines, ADRs, and directory blueprint |
| [docs/03-api-and-data-contracts.md](./docs/03-api-and-data-contracts.md) | REST API specs, TypeScript & Pydantic v2 schemas, Gemini Live contracts, Firestore model |
| [docs/04-prompts-and-ai-design.md](./docs/04-prompts-and-ai-design.md) | Live & Synthesis prompts, friction scoring heuristic, CSP validator, and 3-problem bank |
| [docs/05-implementation-phases.md](./docs/05-implementation-phases.md) | 5-phase implementation plan (Phases 0–4), tasks, exit gates, and risk register |
| [docs/06-testing-deployment-and-demo.md](./docs/06-testing-deployment-and-demo.md) | Local dev setup, test & browser E2E checks, Cloud Run + Firebase deploy, and 3-min pitch script |
| [docs/process_level_misconception_debugger_build_plan.md](./docs/process_level_misconception_debugger_build_plan.md) | Original seed sprint plan (preserved reference) |

---

## Implementation Roadmap

| Phase | Focus | Key Exit Gate |
| :--- | :--- | :--- |
| **Phase 0** | Foundation, Environment & Contracts | FastAPI `/api/health` returns `200 OK` through Vite `/api` proxy; `npm run build` passes |
| **Phase 1** | Backend Core, Prompts & Simulation Engine | `pytest` passes; `POST /api/simulation/generate` returns CSP-safe self-contained HTML |
| **Phase 2** | Interactive Workspace & Friction Telemetry | Canvas/Code modes log strokes, `>3s` pauses, and pre/post-erase snapshots; manual/heuristic sim renders |
| **Phase 3** | Gemini Live Multimodal Integration | Audio + JPEG stream invokes `trigger_misconception_sim` → sim renders → Socratic voice response |
| **Phase 4** | Verification, Cloud Deployment & Demo Polish | Browser E2E passes on Firebase Hosting + Cloud Run; 3-minute demo & fallbacks rehearsed |

---

## Quick Local Development

See [docs/06-testing-deployment-and-demo.md](./docs/06-testing-deployment-and-demo.md) for full prerequisites, environment variables, and deployment instructions.

```bash
# 1. Start FastAPI backend (from backend/)
uvicorn app.main:app --reload --port 8000

# 2. Start React + Vite frontend (from frontend/)
npm install && npm run dev
```
