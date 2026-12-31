#!/usr/bin/env bash
# Fail clearly when GHCR still treats the meal-planner package as private.
# The first push creates a private package. Container Apps pulls with no
# registry credentials, so the package must be public.
#
# Use GHCR_OWNER and GHCR_PACKAGE rather than IMAGE_NAME. Workflows set
# IMAGE_NAME to the full image path (ghcr.io/owner/package), which would
# otherwise override a package-name default and double the registry path.
set -euo pipefail

GHCR_OWNER="${GHCR_OWNER:-jlavallet3}"
GHCR_PACKAGE="${GHCR_PACKAGE:-meal-planner}"
IMAGE_TAG="${IMAGE_TAG:?IMAGE_TAG is required}"

TOKEN_JSON="$(curl -fsSL "https://ghcr.io/token?service=ghcr.io&scope=repository:${GHCR_OWNER}/${GHCR_PACKAGE}:pull" || true)"
TOKEN="$(printf '%s' "${TOKEN_JSON}" | python3 -c 'import json,sys
try:
    print(json.load(sys.stdin).get("token",""))
except Exception:
    print("")
')"

if [[ -z "${TOKEN}" ]]; then
  echo "::error::Could not get an anonymous GHCR pull token for ghcr.io/${GHCR_OWNER}/${GHCR_PACKAGE}."
  echo "The first push creates a private package. Open GitHub → Packages → meal-planner → Package settings → Change visibility → Public, then re-run this workflow."
  exit 1
fi

STATUS="$(curl -sS -o /tmp/ghcr-manifest.json -w '%{http_code}' \
  -H "Authorization: Bearer ${TOKEN}" \
  -H "Accept: application/vnd.oci.image.index.v1+json, application/vnd.docker.distribution.manifest.v2+json, application/vnd.oci.image.manifest.v1+json" \
  "https://ghcr.io/v2/${GHCR_OWNER}/${GHCR_PACKAGE}/manifests/${IMAGE_TAG}")"

if [[ "${STATUS}" != "200" ]]; then
  echo "::error::ghcr.io/${GHCR_OWNER}/${GHCR_PACKAGE}:${IMAGE_TAG} is not publicly pullable (HTTP ${STATUS})."
  echo "Azure Container Apps pulls this image without registry credentials."
  echo "One-time step: GitHub → your profile → Packages → meal-planner → Package settings → Danger Zone → Change visibility → Public."
  echo "Then re-run the failed workflow. The image is already pushed; only visibility needs to change."
  cat /tmp/ghcr-manifest.json || true
  exit 1
fi

echo "GHCR image ghcr.io/${GHCR_OWNER}/${GHCR_PACKAGE}:${IMAGE_TAG} is publicly pullable."
