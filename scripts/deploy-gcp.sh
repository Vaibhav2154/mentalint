#!/usr/bin/env bash
# =============================================================================
# Mentalint — One-Command Google Cloud Run + Firebase Hosting Deployment Script
# =============================================================================
# Usage:
#   export PROJECT_ID="your-gcp-project-id"
#   export GEMINI_API_KEY="AIza..."          # only needed if secret not yet created
#   export REGION="us-central1"              # optional (default: us-central1)
#   bash scripts/deploy-gcp.sh
#
# Prerequisites:
#   - gcloud CLI authenticated (`gcloud auth login`)
#   - firebase CLI authenticated (`firebase login`)
#   - Node.js 20+ & npm installed
# =============================================================================

set -euo pipefail

export PATH="$HOME/google-cloud-sdk/bin:$PATH"

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
PROJECT_ID="${PROJECT_ID:-}"
REGION="${REGION:-us-central1}"
SERVICE_NAME="${SERVICE_NAME:-mentalint-api}"
SECRET_NAME="${SECRET_NAME:-gemini-api-key}"
GEMINI_LIVE_MODEL="${GEMINI_LIVE_MODEL:-gemini-3.8-live}"
GEMINI_SYNTH_MODEL="${GEMINI_SYNTH_MODEL:-gemini-4-hydrogen}"

if [[ -z "$PROJECT_ID" ]]; then
  echo "ERROR: PROJECT_ID is required. Example: export PROJECT_ID=my-mentalint-project" >&2
  exit 1
fi

for cmd in gcloud firebase npm curl; do
  if ! command -v "$cmd" >/dev/null 2>&1; then
    echo "ERROR: Required CLI '$cmd' is not installed or not in PATH." >&2
    exit 1
  fi
done

echo "==> 1. Configuring GCP project '$PROJECT_ID' (region: $REGION)"
gcloud config set project "$PROJECT_ID"
gcloud services enable \
  run.googleapis.com \
  firestore.googleapis.com \
  secretmanager.googleapis.com \
  artifactregistry.googleapis.com \
  cloudbuild.googleapis.com

echo "==> 2. Ensuring Cloud Firestore (Native mode) exists"
if ! gcloud firestore databases describe --database="(default)" >/dev/null 2>&1; then
  gcloud firestore databases create --location="$REGION" --type=firestore-native
else
  echo "    Firestore (default) database already exists."
fi

echo "==> 3. Ensuring Secret Manager secret '$SECRET_NAME' exists"
if ! gcloud secrets describe "$SECRET_NAME" >/dev/null 2>&1; then
  if [[ -z "${GEMINI_API_KEY:-}" ]]; then
    echo "ERROR: Secret '$SECRET_NAME' does not exist and GEMINI_API_KEY is unset." >&2
    exit 1
  fi
  printf '%s' "$GEMINI_API_KEY" | gcloud secrets create "$SECRET_NAME" --data-file=-
elif [[ -n "${GEMINI_API_KEY:-}" ]]; then
  echo "    Adding new secret version to '$SECRET_NAME'..."
  printf '%s' "$GEMINI_API_KEY" | gcloud secrets versions add "$SECRET_NAME" --data-file=-
else
  echo "    Using existing Secret Manager secret '$SECRET_NAME'."
fi

# Grant default Cloud Run compute service account access to Secret Manager & Firestore
PROJECT_NUMBER="$(gcloud projects describe "$PROJECT_ID" --format='value(projectNumber)')"
COMPUTE_SA="${PROJECT_NUMBER}-compute@developer.gserviceaccount.com"
gcloud secrets add-iam-policy-binding "$SECRET_NAME" \
  --member="serviceAccount:${COMPUTE_SA}" \
  --role="roles/secretmanager.secretAccessor" >/dev/null
gcloud projects add-iam-policy-binding "$PROJECT_ID" \
  --member="serviceAccount:${COMPUTE_SA}" \
  --role="roles/datastore.user" >/dev/null || true

HOSTING_ORIGINS="https://${PROJECT_ID}.web.app,https://${PROJECT_ID}.firebaseapp.com"

echo "==> 4. Deploying FastAPI backend to Cloud Run ($SERVICE_NAME)"
(
  cd "$ROOT_DIR/backend"
  gcloud run deploy "$SERVICE_NAME" \
    --source . \
    --region "$REGION" \
    --allow-unauthenticated \
    --set-env-vars "^|^TELEMETRY_STORE_MODE=firestore|GOOGLE_CLOUD_PROJECT=${PROJECT_ID}|GEMINI_LIVE_MODEL=${GEMINI_LIVE_MODEL}|GEMINI_SYNTH_MODEL=${GEMINI_SYNTH_MODEL}|CORS_ORIGINS=${HOSTING_ORIGINS}" \
    --set-secrets "GEMINI_API_KEY=${SECRET_NAME}:latest" \
    --timeout 120 \
    --memory 1Gi \
    --min-instances 0 \
    --max-instances 4
)

API_URL="$(gcloud run services describe "$SERVICE_NAME" --region "$REGION" --format='value(status.url)')"
echo "==> 5. Verifying Cloud Run health at ${API_URL}/api/health"
curl -sf "${API_URL}/api/health"
echo ""

echo "==> 6. Building React production bundle and deploying to Firebase Hosting"
(
  cd "$ROOT_DIR/frontend"
  npm ci
  npm run lint
  npm run build
  firebase deploy --only hosting,firestore:rules --project "$PROJECT_ID"
)

LIVE_URL="https://${PROJECT_ID}.web.app"
echo ""
echo "================================================================="
echo " Mentalint deployed successfully!"
echo "   Frontend URL : ${LIVE_URL}"
echo "   Backend URL  : ${API_URL}"
echo "   Health Check : ${LIVE_URL}/api/health"
echo "================================================================="
echo "Next: verify E2E against production:"
echo "  E2E_BASE_URL=${LIVE_URL} node scripts/e2e_verify.mjs"
