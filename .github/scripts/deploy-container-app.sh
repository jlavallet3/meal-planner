#!/usr/bin/env bash
# Idempotent Bicep deploy for one Container App. Checks whether the app
# already exists so later custom domains are copied forward.
set -euo pipefail

RESOURCE_GROUP="${RESOURCE_GROUP:-rg-lavallet-portfolio}"
LOCATION="${LOCATION:-eastus2}"
CONTAINER_APP_NAME="${CONTAINER_APP_NAME:?CONTAINER_APP_NAME is required}"
CONTAINER_IMAGE="${CONTAINER_IMAGE:?CONTAINER_IMAGE is required}"
DEPLOYMENT_NAME="${DEPLOYMENT_NAME:-meal-planner-${CONTAINER_APP_NAME}}"

az extension add --name containerapp --upgrade --only-show-errors >/dev/null

APP_EXISTS=false
if az containerapp show --name "${CONTAINER_APP_NAME}" --resource-group "${RESOURCE_GROUP}" --only-show-errors >/dev/null 2>&1; then
  APP_EXISTS=true
  echo "Container App ${CONTAINER_APP_NAME} already exists. Custom domains will be preserved."
else
  echo "Container App ${CONTAINER_APP_NAME} does not exist yet and will be created."
fi

az deployment group create \
  --resource-group "${RESOURCE_GROUP}" \
  --name "${DEPLOYMENT_NAME}" \
  --template-file infra/main.bicep \
  --parameters infra/main.parameters.json \
  --parameters \
    location="${LOCATION}" \
    containerAppName="${CONTAINER_APP_NAME}" \
    containerImage="${CONTAINER_IMAGE}" \
    containerAppExists="${APP_EXISTS}" \
    foundryEnabled=false \
  --only-show-errors

FQDN="$(az containerapp show \
  --name "${CONTAINER_APP_NAME}" \
  --resource-group "${RESOURCE_GROUP}" \
  --query properties.configuration.ingress.fqdn \
  --output tsv)"

echo "Container App URL: https://${FQDN}"

echo "Waiting for /api/health on https://${FQDN}/api/health"
for attempt in $(seq 1 30); do
  if curl -fsS "https://${FQDN}/api/health" | grep -q '"status":"ok"'; then
    echo "Health probe succeeded."
    echo "url=https://${FQDN}" >> "${GITHUB_OUTPUT:-/dev/null}"
    exit 0
  fi
  echo "Attempt ${attempt}: app is not healthy yet."
  sleep 10
done

echo "::error::${CONTAINER_APP_NAME} did not become healthy at https://${FQDN}/api/health."
echo "If this is the first deploy, confirm the GHCR package is public and check the Container App revision logs."
exit 1
