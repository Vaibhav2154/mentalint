# 06 — Testing, Cloud Deployment & Demo Playbook

This runbook covers local development setup, automated testing and browser E2E verification, Google Cloud Run + Firebase Hosting deployment, and the 3-minute hackathon pitch playbook.

---

## 1. Local Development Setup

### 1.1 Prerequisites
- **Node.js `20+` & npm** (workspace currently verified with Node `v26.13.0` / npm `11.20.0`)
- **Python `3.12+` & `uv`** (workspace currently has Python `3.14.8` and `uv`)
- **Docker** (needed for Phase 4 container verification)
- **Google Cloud CLI (`gcloud`) & Firebase CLI (`firebase`)** (needed only for Phase 4 cloud deployment)
- A valid **`GEMINI_API_KEY`** from Google AI Studio

### 1.2 Environment Variables

| Variable | Side | Default / Example | Purpose |
| :--- | :--- | :--- | :--- |
| `GEMINI_API_KEY` | Backend | *(required)* | Server-side key for ephemeral token minting and `gemini-4-hydrogen` synthesis |
| `GEMINI_LIVE_MODEL` | Backend | `gemini-3.8-live` | Live multimodal WebSocket model |
| `GEMINI_SYNTH_MODEL` | Backend | `gemini-4-hydrogen` | High-reasoning diagnostic & HTML synthesis model |
| `TELEMETRY_STORE_MODE` | Backend | `auto` (`memory` \| `firestore` \| `auto`) | Uses `InMemoryTelemetryStore` locally when GCP credentials are absent |
| `GOOGLE_CLOUD_PROJECT` | Backend | *(optional locally)* | GCP Project ID for Cloud Firestore |
| `CORS_ORIGINS` | Backend | `http://localhost:5173` | Allowed frontend origins |
| `VITE_API_BASE_URL` | Frontend | *(empty — uses Vite `/api` proxy)* | Optional explicit backend base URL |

### 1.3 Running Locally (Two Terminals)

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
npm install
npm run dev
```

Verify proxy connectivity:
```bash
curl -s http://localhost:5173/api/health
```

---

## 2. Testing & Verification Strategy

### 2.1 Backend Unit & Route Tests
Run from `backend/`:
```bash
pytest -v
```
Required coverage across Phase 1:
- `test_health_and_schemas.py`: Health endpoint payload, Pydantic v2 validation limits (batch size `<=50`, event types).
- `test_html_validator.py`: Rejects `<script src=...>`, `fetch(`, `XMLHttpRequest`, external URLs; injects CSP `<meta>` and `MENTALINT_SIM_ERROR` error bridge.
- `test_telemetry_store.py`: `InMemoryTelemetryStore` append, `window_sec=30` filtering, simulation persistence.
- `test_simulation_route.py`: Mocked `google-genai` structured response + forced validation-failure fallback to `fallback_sims.py`.

### 2.2 Frontend Static Checks
Run from `frontend/`:
```bash
npm run lint && npm run build
```

### 2.3 Simulation Quality Verification Checklist (3 Flagship Problems)
For each flagship problem (`physics-freefall`, `physics-incline`, `cs-c-pointer-swap`), confirm `POST /api/simulation/generate` satisfies:
1. Returns valid JSON with non-empty `diagnosed_misconception`, `erased_valid_intuition`, `cognitive_friction_signal`, and `3–5` items in `reasoning_trace`.
2. `simulation_html` passes `HtmlValidator` with zero external requests (`DevTools -> Network` shows `0` outbound requests from the iframe).
3. At least two interactive controls (sliders, toggles, or step buttons) visibly update canvas/DOM readouts when clicked.
4. Zero `MENTALINT_SIM_ERROR` events in the parent window console.

### 2.4 Automated Browser E2E Verification Script (Antigravity 2.0)
Execute via Antigravity's browser agent against `http://localhost:5173` (and again against the deployed Firebase Hosting URL in Phase 4):

1. **Load Workspace:** Open app, assert `GET /api/health` status pill is healthy, select `physics-freefall`.
2. **Valid Intuition Step:** Select Vector Arrow tool; draw two equal-length downward arrows under the `1 kg` and `10 kg` spheres. Assert 2 `stroke_add` events appear in `FrictionTimeline`.
3. **Cognitive Friction Step:** Wait `4.0s` without pointer input. Assert a `hesitation_pause` event (`>=3000ms`) appears in `FrictionTimeline`.
4. **Erasure + Broken Rule:** Select Eraser tool, erase the `1 kg` arrow, then draw a noticeably shorter arrow under `1 kg`. Assert `stroke_erase` appears and friction score crosses `>=75` (or Live tool call fires).
5. **Verify Simulation & Reasoning:**
   - Assert `SimSandbox` transitions through loading to a rendered `<iframe sandbox="allow-scripts">`.
   - Interact with a slider/toggle inside the iframe and confirm visual/DOM state updates with zero console errors.
   - Switch to **Inspect Code & Reasoning** (`ReasoningDrawer`) and assert `diagnosed_misconception`, `reasoning_trace`, before/after thumbnails, and `simulation_html` source are populated.
6. **Code Mode Smoke Check:** Switch to `cs-c-pointer-swap`, type `*a`, wait `3.5s`, delete `*`, write pass-by-value parameters, and verify `code_delete` + `hesitation_pause` trigger the pointer/stack-frame visualizer.

---

## 3. Cloud Deployment Runbook (Phase 4)

### 3.1 Google Cloud Project Setup
```bash
export PROJECT_ID="your-mentalint-gcp-project"
export REGION="us-central1"

gcloud config set project "$PROJECT_ID"
gcloud services enable run.googleapis.com firestore.googleapis.com secretmanager.googleapis.com artifactregistry.googleapis.com

# Create Firestore Native database (once per project)
gcloud firestore databases create --location="$REGION" --type=firestore-native

# Store GEMINI_API_KEY in Secret Manager
printf '%s' "$GEMINI_API_KEY" | gcloud secrets create gemini-api-key --data-file=-
```

### 3.2 Deploy FastAPI Backend to Cloud Run
From `backend/`:
```bash
gcloud run deploy mentalint-api \
  --source . \
  --region "$REGION" \
  --allow-unauthenticated \
  --set-env-vars "TELEMETRY_STORE_MODE=firestore,GOOGLE_CLOUD_PROJECT=$PROJECT_ID,GEMINI_LIVE_MODEL=gemini-3.8-live,GEMINI_SYNTH_MODEL=gemini-4-hydrogen" \
  --set-secrets "GEMINI_API_KEY=gemini-api-key:latest" \
  --timeout 60 \
  --memory 1Gi
```

Verify the deployed Cloud Run health endpoint:
```bash
export API_URL=$(gcloud run services describe mentalint-api --region "$REGION" --format 'value(status.url)')
curl -s "$API_URL/api/health"
```

### 3.3 Deploy React Frontend to Firebase Hosting
Configure `frontend/firebase.json` so `/api/**` rewrites directly to the Cloud Run service (preventing CORS issues in production):

```json
{
  "hosting": {
    "public": "dist",
    "ignore": ["firebase.json", "**/.*", "**/node_modules/**"],
    "rewrites": [
      {
        "source": "/api/**",
        "run": {
          "serviceId": "mentalint-api",
          "region": "us-central1"
        }
      },
      {
        "source": "**",
        "destination": "/index.html"
      }
    ]
  }
}
```

Build and deploy from `frontend/`:
```bash
npm run build
firebase deploy --only hosting
```

Update Cloud Run `CORS_ORIGINS` if needed to include your `https://<project>.web.app` domain, then re-run the Automated Browser E2E Verification Script against the live Hosting URL.

---

## 4. 3-Minute Hackathon Demo Playbook

### 4.1 Timed Pitch Script (Flagship Scenario: `physics-freefall`)

| Time | Segment | Exact On-Screen Action & Script |
| :--- | :--- | :--- |
| **0:00 – 0:45** | **The Hook & Live Mistake** | Open Mentalint on **Free-Fall in a Vacuum (`1 kg` vs `10 kg`)**. Click **Start Live Session**. Draw two **equal** downward velocity vectors. Say aloud: *"Okay, both spheres accelerate at g, so after one second their arrows should match..."* Pause silently for **4 seconds** looking uncertain, then mutter: *"Wait, 10 kg is ten times heavier so gravity pulls it faster"*—and **erase** the `1 kg` arrow to draw a shorter one. |
| **0:45 – 1:30** | **Real-Time Friction Detection** | Point to **FrictionTimeline** on the bottom-left flagging the `4.0s hesitation_pause` + `stroke_erase` + friction score spike. Highlight that `gemini-3.8-live` automatically invoked `trigger_misconception_sim` without clicking Submit or asking for help. |
| **1:30 – 2:30** | **Interactive Counter-Example** | Point to the right pane (**Counter-Example Simulation**) showing the synthesized vacuum-drop tube. Toggle **Air Resistance OFF (Vacuum)**, adjust the mass slider to `10 kg` vs `1 kg`, and press **Drop**: both spheres hit bottom together with identical velocity vectors. Let Gemini Live speak its short Socratic prompt, then fix the `1 kg` vector on the left canvas. |
| **2:30 – 3:00** | **Inspectable Trace & Code** | Click the **Inspect Code & Reasoning** tab (`ReasoningDrawer`). Show judges the `Diagnosed Misconception`, `Erased Valid Intuition`, **Before vs. After Erasure** snapshots, numbered `reasoning_trace`, and clean single-file HTML/JS generated on the fly. |

*(Optional quick switch at 2:45 if time permits: briefly toggle `cs-c-pointer-swap` to show the exact same process-level debugger works for C code deletions and pointer stack frames.)*

### 4.2 Pre-Demo Checklist (T-15 Minutes)
- [ ] Ping `https://<your-app>.web.app/api/health` to wake Cloud Run (avoid cold start on stage).
- [ ] Verify browser microphone permission is granted and test one `Start Live Session` round-trip.
- [ ] Set browser zoom to `100%` at `1280×720` or `1440×900` so both panes and `FrictionTimeline` fit cleanly without clipping.
- [ ] Close unrelated tabs and silence OS notifications.

### 4.3 Live Demo Disaster Recovery Plan
- **Noisy Room / Mic Permission Fails:** Toggle Mic **Mute** (or skip Live audio); proceed silently with the exact same `4s` pause + erasure—`frictionDetector.ts` triggers `POST /api/simulation/generate` automatically via `"heuristic"`.
- **Live WebSocket Disconnects Mid-Pitch:** Click the manual **"Debug Misconception Now"** button in `WorkspaceHeader` to trigger `POST /api/simulation/generate` directly using the captured `snapshot_before_b64` / `snapshot_after_b64`.
- **Upstream `gemini-4-hydrogen` Timeout / Malformed HTML:** `fallback_sims.py` transparently returns the pre-verified interactive simulation for `physics-freefall` (or `cs-c-pointer-swap`) so the right pane still renders live interactive physics with zero visible breakage.
