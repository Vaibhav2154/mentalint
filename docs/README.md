# Mentalint Documentation Suite

**Mentalint (Process-Level Misconception Debugger)** is a real-time multimodal AI tutor that detects cognitive friction—hesitation pauses, erasures of valid intuition, and backtracking—and dynamically synthesizes interactive counter-example simulations to repair flawed mental models.

This documentation suite expands the original seed sprint plan ([process_level_misconception_debugger_build_plan.md](./process_level_misconception_debugger_build_plan.md), preserved intact) into an execution-ready engineering specification divided into five sequential and parallelizable implementation phases.

---

## Document Index

| Document | Purpose | Primary Audience |
| :--- | :--- | :--- |
| [01-prd.md](./01-prd.md) | Product Requirements Document: core thesis, personas, MVP vs non-goals, user flows, functional/non-functional requirements, and success metrics | Product, Engineering, Hackathon Pitch |
| [02-architecture.md](./02-architecture.md) | System Architecture & Technical Design: component topology, real-time sequence flow, frontend/backend internals, ADRs, and full directory blueprint | Frontend & Backend Engineers |
| [03-api-and-data-contracts.md](./03-api-and-data-contracts.md) | API Specs & Data Contracts: REST endpoints, TypeScript & Pydantic v2 schemas, Gemini Live WebSocket/tool contracts, and Firestore data model | Frontend, Backend, Integration |
| [04-prompts-and-ai-design.md](./04-prompts-and-ai-design.md) | AI Pipeline & Prompt Engineering: two-tier Gemini architecture, Live/Synthesis prompts, friction heuristics, HTML validation/CSP, and 3-problem bank | AI/Prompt Engineers |
| [05-implementation-phases.md](./05-implementation-phases.md) | Phased Implementation Plan (Phases 0–4): tasks, file-level deliverables, dependencies, exit gates, and risk register | Full Team / Execution |
| [06-testing-deployment-and-demo.md](./06-testing-deployment-and-demo.md) | Testing, Cloud Deployment & Demo Playbook: local setup, `pytest`/Vite/browser E2E checks, Cloud Run + Firebase deploy, and 3-min pitch script | DevOps, QA, Presenters |
| [process_level_misconception_debugger_build_plan.md](./process_level_misconception_debugger_build_plan.md) | Original seed hackathon sprint plan (preserved unchanged for historical reference; `.jsx`/`.js` component refs updated to `.tsx`/`.ts` in docs `01`–`06`) | Reference |

---

## Implementation Phases at a Glance

See [05-implementation-phases.md](./05-implementation-phases.md) for detailed checklists, dependencies, and verification gates.

| Phase | Name | Core Focus | Exit Gate |
| :--- | :--- | :--- | :--- |
| **Phase 0** | Foundation, Environment & Contracts | Python `backend/` init (`uv` + FastAPI), Vite `/api` proxy, shared Pydantic v2 & TypeScript contracts, `GET /api/health` | `GET /api/health` returns `200 OK` through the Vite dev proxy; `npm run build` passes |
| **Phase 1** | Backend Core, Prompts & Simulation Engine | Prompt prototyping in AI Studio Build, `gemini-4-hydrogen` structured synthesis, `HtmlValidator`, `TelemetryStore` (Firestore + InMemory fallback), REST routes | `pytest` passes; `POST /api/simulation/generate` returns valid, CSP-safe self-contained HTML |
| **Phase 2** | Interactive Workspace & Friction Telemetry | Split-screen UI, `TelemetryCanvas.tsx`, `CodeWorkspace.tsx`, `FrictionTimeline.tsx`, `frictionDetector.ts`, `SimSandbox.tsx`, `ReasoningDrawer.tsx` | All 3 flagship problems capture strokes/code, pauses (`>3000ms`), and pre/post-erase snapshots; manual trigger renders simulation |
| **Phase 3** | Gemini Live Multimodal Integration | `audio-processor.worklet.js` (16kHz PCM), `useGeminiLive.ts`, `trigger_misconception_sim` closed loop, heuristic fallback + cooldown, iframe error bridge | Speaking & erasing on canvas triggers Live API tool call → simulation renders → Live companion responds Socratically |
| **Phase 4** | Verification, Cloud Deployment & Demo Polish | Automated Antigravity browser E2E verification, Docker + Cloud Run deploy, Firebase Hosting deploy (`/api/**` rewrite), 3-min demo rehearsal | Production URL passes full E2E flow with zero console/iframe errors and rehearsed fallback paths |

---

## Current Repository Status

- **`frontend/`**: Already scaffolded with **React 19.3.1**, **TypeScript ~6.0.3**, **Vite 8.4.0**, **Babel React Compiler**, and **ESLint 10**. All new UI modules use `.tsx` and `.ts` (aligned from the seed plan's `.jsx`/`.js` notation, except the static Web Audio worklet `frontend/public/audio-processor.worklet.js`).
- **`backend/`**: Empty directory ready for FastAPI initialization in Phase 0 (`uv`, `fastapi`, `uvicorn`, `pydantic`, `google-genai`, `firebase-admin`).
- **`docs/`**: Contains this complete planning and documentation suite alongside the original seed plan.
