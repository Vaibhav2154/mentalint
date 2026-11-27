# 06 — Testing, Cloud Deployment & Demo Playbook

This runbook covers local development setup (both **Docker Compose** and native two-terminal dev), automated testing and Chromium E2E verification, **Google Cloud Run + Firestore + Firebase Hosting** deployment, and the 3-minute hackathon pitch playbook.

---

## 1. Local Development Setup

### 1.1 Prerequisites
- **Option A — Docker Compose (Recommended):** Docker & Docker Compose v2 + a valid **`GEMINI_API_KEY`** from Google AI Studio.
- **Option B — Native Local Dev:**
  - **Node.js `20+` & npm** (verified on Node `v26.13.0` / npm `11.20.0`)
  - **Python `3.12+` & `uv`**
  - **Chromium / Chrome** (for automated E2E verification via `scripts/e2e_verify.mjs`)
- **Cloud Deployment (Phase 4):** **Google Cloud CLI (`gcloud`)** and **Firebase CLI (`firebase-tools`)**.

### 1.2 Environment Variables

Copy `backend/.env.example` to `backend/.env` and set `GEMINI_API_KEY`:

| Variable | Side | Default / Example | Purpose |
| :--- | :--- | :--- | :--- |
| `GEMINI_API_KEY` | Backend | *(required for live AI)* | Server-side key for ephemeral token minting (`gemini-3.8-live`) and `gemini-4-hydrogen` synthesis |
| `GEMINI_LIVE_MODEL` | Backend | `gemini-3.8-live` | Live multimodal WebSocket model |
| `GEMINI_SYNTH_MODEL` | Backend | `gemini-4-hydrogen` | High-reasoning diagnostic & HTML synthesis model |
| `TELEMETRY_STORE_MODE` | Backend | `auto` (`memory` \| `firestore` \| `auto`) | Automatically uses `InMemoryTelemetryStore` locally when GCP ADC credentials are absent |
| `GOOGLE_CLOUD_PROJECT` | Backend | *(leave empty locally)* | GCP Project ID for Cloud Firestore (set in Cloud Run) |
| `CORS_ORIGINS` | Backend | `http://localhost:5173` | Comma-separated allowed frontend origins |
| `VITE_API_BASE_URL` | Frontend | *(empty — uses Vite `/api` proxy)* | Optional explicit backend base URL |

### 1.3 Option A — Quick Start with Docker Compose
```bash
cp backend/.env.example backend/.env
# Edit backend/.env and add your real GEMINI_API_KEY

docker compose up --build
```
- Frontend: `http://localhost:5173`
- Backend API & Swagger docs: `http://localhost:8000/docs`
- Health check: `curl -s http://localhost:5173/api/health`

### 1.4 Option B — Native Two-Terminal Dev

**Terminal 1 — FastAPI Backend (`backend/`):**
```bash
cd backend
uv venv && source .venv/bin/activate
uv pip install -r requirements.txt
cp .env.example .env   # add your GEMINI_API_KEY
uvicorn app.main:app --reload --port 8000
```

**Terminal 2 — React + Vite Frontend (`frontend/`):**
```bash
cd frontend
npm ci
npm run dev
```

Verify proxy connectivity:
```bash
curl -s http://localhost:5173/api/health
```

---

## 2. Testing & Verification Strategy

### 2.1 Backend Unit, Contract & Catalog Tests
Run from `backend/`:
```bash
# Fast deterministic suite (64 tests — mocked Gemini + all fallbacks + Firestore idempotency)
.venv/bin/pytest -v -k "not live_smoke"

# Full suite including live Gemini 4 Hydrogen smoke test (65 tests — requires GEMINI_API_KEY)
.venv/bin/pytest -v
```
Coverage includes:
- `test_health_and_schemas.py`: `/api/health`, credential resolution, `TelemetryEvent` 250 KB snapshot cap, `/api/session/token`, `/api/telemetry/*`.
- `test_html_validator.py`: Rejects `<script src=...>`, `fetch(`, `XMLHttpRequest`, `WebSocket(`, CSS `@import`, external URLs; injects strict CSP `<meta>` and `MENTALINT_SIM_ERROR` error bridge.
- `test_telemetry_store.py`: `InMemoryTelemetryStore` lifecycle + `FirestoreTelemetryStore` idempotent `create_session` / `increment_simulation_count` behavior.
- `test_problems_route.py`: 154-problem catalog (`Physics`, `Systems (C)`, `DSA Sheet`: Blind 75 / NeetCode 150 / Striver SDE, `Freeform`), facet counts, filtering, and DSA pattern fallbacks.
- `test_simulation_route.py`: Mocked synthesis, error & invalid-HTML hardened fallbacks, base64 prompt redaction, and live smoke test.

### 2.2 Frontend Lint & Production Build
Run from `frontend/`:
```bash
npm run lint && npm run build
```

### 2.3 Automated Browser E2E Verification (`scripts/e2e_verify.mjs`)
Zero-dependency Chromium DevTools Protocol (CDP) verification script testing the live app end-to-end:

```bash
# Against local dev / Docker Compose:
E2E_BASE_URL=http://localhost:5173 node scripts/e2e_verify.mjs

# Against deployed Firebase Hosting URL:
E2E_BASE_URL=https://<your-project>.web.app node scripts/e2e_verify.mjs
```

What `scripts/e2e_verify.mjs` verifies automatically:
1. **Startup & Health:** App loads cleanly, health pill reaches `Heuristic Ready`, and initial problem (`physics-freefall`) is ready.
2. **Projector Layouts & Theme:** Verifies `1440×900` and `1280×720` split-pane geometry with `0px` horizontal overflow and verifies Light/Dark mode toggle.
3. **Physics Free-Fall Canvas Flow:** Draws two equal downward velocity arrows → waits `3.5s` (asserts `hesitation_pause`) → erases Sphere A arrow (asserts `stroke_erase` + `before/after JPEG saved` + heuristic auto-trigger) → asserts `<iframe class="sim-iframe" sandbox="allow-scripts">` renders with `0` console/page/`MENTALINT_SIM_ERROR` events → switches to **Inspect Code & Reasoning** (`ReasoningDrawer`) and verifies diagnosis cards, trace steps, loaded before/after thumbnails, and HTML/JS source.
4. **Code Mode Flow (`cs-c-pointer-swap`):** Opens the `⌘K` Problem Browser (`154` problems), switches to `Systems (C)` → `Pointer Swap`, types pointer syntax in CodeMirror, pauses `>3s` (`hesitation_pause`), deletes characters (`code_delete`), and confirms simulation renders with `0` runtime errors.

---

## 3. Cloud Deployment Runbook (Google Cloud Run + Firebase Hosting)

All deployment configs are checked into the repo:
- `backend/Dockerfile` (Python 3.12 slim, non-root `appuser`, listens on `$PORT`)
- `frontend/firebase.json` (hosts `frontend/dist`, rewrites `/api/**` → Cloud Run `mentalint-api` in `us-central1`, immutable asset caching, `no-cache` for `audio-processor.worklet.js`)
- `frontend/.firebaserc.example` (template for Firebase project binding)
- `firestore.rules` & `firestore.indexes.json` (denies direct browser access; only backend `firebase-admin` writes to Firestore)
- `scripts/deploy-gcp.sh` (one-command idempotent deployment script)

### 3.1 Install & Authenticate CLIs (One-Time)
```bash
# 1. Install gcloud CLI: https://cloud.google.com/sdk/docs/install
gcloud auth login

# 2. Install Firebase CLI
npm install -g firebase-tools
firebase login
```

### 3.2 Option A — One-Command Deploy (`scripts/deploy-gcp.sh`)
```bash
export PROJECT_ID="your-mentalint-gcp-project"
export GEMINI_API_KEY="AIza..."   # required on first deploy or when rotating key
export REGION="us-central1"       # optional (default: us-central1)

bash scripts/deploy-gcp.sh
```

The script automatically:
1. Enables Cloud Run, Firestore, Secret Manager, Artifact Registry, and Cloud Build APIs.
2. Creates a Cloud Firestore Native database if one does not exist.
3. Creates/updates the `gemini-api-key` secret in Secret Manager and grants the Cloud Run compute service account `roles/secretmanager.secretAccessor`.
4. Deploys `backend/` to Cloud Run (`mentalint-api`) with `TELEMETRY_STORE_MODE=firestore` and `CORS_ORIGINS` scoped to your Hosting domains.
5. Verifies `GET /api/health` on Cloud Run.
6. Builds `frontend/` (`npm ci && npm run lint && npm run build`) and deploys Firebase Hosting + `firestore.rules`.

### 3.3 Option B — Manual Step-by-Step Commands
```bash
export PROJECT_ID="your-mentalint-gcp-project"
export REGION="us-central1"

gcloud config set project "$PROJECT_ID"
gcloud services enable run.googleapis.com firestore.googleapis.com secretmanager.googleapis.com artifactregistry.googleapis.com cloudbuild.googleapis.com
gcloud firestore databases create --location="$REGION" --type=firestore-native
printf '%s' "$GEMINI_API_KEY" | gcloud secrets create gemini-api-key --data-file=-

# Deploy Backend to Cloud Run
cd backend
gcloud run deploy mentalint-api \
  --source . \
  --region "$REGION" \
  --allow-unauthenticated \
  --set-env-vars "TELEMETRY_STORE_MODE=firestore,GOOGLE_CLOUD_PROJECT=$PROJECT_ID,GEMINI_LIVE_MODEL=gemini-3.8-live,GEMINI_SYNTH_MODEL=gemini-4-hydrogen,CORS_ORIGINS=https://${PROJECT_ID}.web.app,https://${PROJECT_ID}.firebaseapp.com" \
  --set-secrets "GEMINI_API_KEY=gemini-api-key:latest" \
  --timeout 60 \
  --memory 1Gi

# Deploy Frontend & Firestore Rules to Firebase Hosting
cd ../frontend
cp .firebaserc.example .firebaserc   # replace project ID
npm ci && npm run build
firebase deploy --only hosting,firestore:rules --project "$PROJECT_ID"
```

### 3.4 Post-Deploy Smoke Verification
```bash
LIVE_URL="https://${PROJECT_ID}.web.app"
curl -sf "${LIVE_URL}/api/health"
E2E_BASE_URL="${LIVE_URL}" node scripts/e2e_verify.mjs
```

---

## 4. 3-Minute Hackathon Demo Playbook

### 4.1 Timed Pitch Script (Flagship Scenario: `physics-freefall`)

| Time | Segment | Exact On-Screen Action & Script |
| :--- | :--- | :--- |
| **0:00 – 0:45** | **The Hook & Live Mistake** | Open Mentalint on **Free-Fall in a Vacuum (`1 kg` vs `10 kg`)**. Click **▶ Start Live** (toggle **Mic: On** for voice+vision, or **No Mic** for vision-only in noisy venues). Draw two **equal** downward velocity vectors. Say aloud: *"Both spheres accelerate at g, so after one second their arrows should match..."* Pause silently for **4 seconds**, then say: *"Wait, 10 kg is heavier so gravity pulls it faster"*—and **erase** the `1 kg` arrow to draw a shorter one. |
| **0:45 – 1:30** | **Real-Time Friction Detection** | Point to **Cognitive Friction Timeline** on the bottom-left flagging the `4.0s hesitation_pause` + `stroke_erase` + pre/post JPEG capture + friction score spike. Highlight that synthesis triggers automatically without clicking Submit. |
| **1:30 – 2:30** | **Interactive Counter-Example** | Point to the right pane (**Counter-Example Simulation**) showing the synthesized vacuum-drop tube. Toggle **Air Resistance OFF (Vacuum)**, adjust mass sliders (`1 kg` vs `10 kg`), and press **Drop**: both spheres hit bottom together with identical velocity vectors. Fix the `1 kg` vector on the left canvas. |
| **2:30 – 3:00** | **Inspectable Trace, Code & 154-Problem Library** | Click **🔍 Inspect Code & Reasoning** (`ReasoningDrawer`) to show `Diagnosed Misconception`, `Erased Valid Intuition`, **Before vs. After Erasure** JPEGs, numbered `reasoning_trace`, and self-contained zero-CDN HTML/JS. Briefly tap `⌘K` to show the **154-problem library** (Physics, Systems C, and Blind 75 / NeetCode 150 / Striver SDE DSA sheets). |

### 4.2 Pre-Demo Checklist (T-15 Minutes)
- [ ] Ping `https://<your-project>.web.app/api/health` to warm up Cloud Run (avoid cold start on stage).
- [ ] Verify browser microphone permission if using Voice + Vision (or pre-select **No Mic** for Vision-Only mode in noisy rooms).
- [ ] Set browser zoom to `100%` at `1280×720` or `1440×900`.
- [ ] Run `E2E_BASE_URL=https://<your-project>.web.app node scripts/e2e_verify.mjs` once before going on stage.

### 4.3 Live Demo Disaster Recovery Plan
- **Noisy Room / Mic Permission Denied:** Click **No Mic** (Vision-Only Live mode) or run without Live—`frictionDetector.ts` automatically triggers synthesis on `>3s` pause + erasure.
- **Live WebSocket Disconnects Mid-Pitch:** Click **✦ Debug Now** in `WorkspaceHeader` to run synthesis immediately with the captured pre/post-erasure snapshots.
- **Upstream Gemini Timeout / Malformed HTML:** `fallback_sims.py` transparently returns a hardened, CSP-validated interactive simulation for the active problem/DSA pattern with zero visible breakage.
