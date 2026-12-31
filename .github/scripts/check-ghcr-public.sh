#!/usr/bin/env bash
# Fail clearly when GHCR still treats the meal-planner package as private.
# The first push creates a private package. Container Apps pulls with no
# registry credentials, so the package must be public.
set -euo pipefail

IMAGE_OWNER="${IMAGE_OWNER:-jlavallet3}"
IMAGE_NAME="${IMAGE_NAME:-meal-planner}"
IMAGE_TAG="${IMAGE_TAG:?IMAGE_TAG is required}"

TOKEN_JSON="$(curl -fsSL "https://ghcr.io/token?service=ghcr.io&scope=repository:${IMAGE_OWNER}/${IMAGE_NAME}:pull" || true)"
TOKEN="$(printf '%s' "${TOKEN_JSON}" | python3 -c 'import json,sys
try:
    print(json.load(sys.stdin).get("token",""))
except Exception:
    print("")
')"

if [[ -z "${TOKEN}" ]]; then
  echo "::error::Could not get an anonymous GHCR pull token for ghcr.io/${IMAGE_OWNER}/${IMAGE_NAME}."
  echo "The first push creates a private package. Open GitHub → Packages → meal-planner → Package settings → Change visibility → Public, then re-run this workflow."
  exit 1
fi

STATUS="$(curl -sS -o /tmp/ghcr-manifest.json -w '%{http_code}' \
  -H "Authorization: Bearer ${TOKEN}" \
  -H "Accept: application/vnd.oci.image.index.v1+json, application/vnd.docker.distribution.manifest.v2+json, application/vnd.oci.image.manifest.v1+json" \
  "https://ghcr.io/v2/${IMAGE_OWNER}/${IMAGE_NAME}/manifests/${IMAGE_TAG}")"

if [[ "${STATUS}" != "200" ]]; then
  echo "::error::ghcr.io/${IMAGE_OWNER}/${IMAGE_NAME}:${IMAGE_TAG} is not publicly pullable (HTTP ${STATUS})."
  echo "Azure Container Apps pulls this image without registry credentials."
  echo "One-time step: GitHub → your profile → Packages → meal-planner → Package settings → Danger Zone → Change visibility → Public."
  echo "Then re-run the failed workflow. The image is already pushed; only visibility needs to change."
  cat /tmp/ghcr-manifest.json || true
  exit 1
fi

echo "GHCR image ghcr.io/${IMAGE_OWNER}/${IMAGE_NAME}:${IMAGE_TAG} is publicly pullable."
