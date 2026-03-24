#!/usr/bin/env bash
# Build a local dev Docker image tagged with the short commit SHA.
#
# Usage:
#   ./scripts/build-dev-image.sh [SHA_LEN]
#
#   SHA_LEN  Number of commit-hash characters to use as tag (default: 7)
#
# Examples:
#   ./scripts/build-dev-image.sh          # → skills-registry:dev-a1b2c3d
#   ./scripts/build-dev-image.sh 12       # → skills-registry:dev-a1b2c3d4e5f6
#   REGISTRY=ghcr.io/myorg ./scripts/build-dev-image.sh

set -euo pipefail

cd "$(dirname "$0")/.."

SHA_LEN="${1:-7}"
REGISTRY="${REGISTRY:-}"
IMAGE_BASE="skills-registry"

# Resolve short commit SHA
COMMIT_SHA="$(git rev-parse --short="${SHA_LEN}" HEAD)"

# Build the full image name
if [[ -n "${REGISTRY}" ]]; then
  IMAGE="${REGISTRY}/${IMAGE_BASE}"
else
  IMAGE="${IMAGE_BASE}"
fi

DEV_TAG="${IMAGE}:dev-${COMMIT_SHA}"
LATEST_TAG="${IMAGE}:dev-latest"

echo "▶ Building dev image"
echo "  Dockerfile : backend/Dockerfile"
echo "  Tag        : ${DEV_TAG}"
echo "  Also tags  : ${LATEST_TAG}"
echo ""

docker build \
  --file backend/Dockerfile \
  --tag "${DEV_TAG}" \
  --tag "${LATEST_TAG}" \
  --build-arg NODE_VERSION=20 \
  .

echo ""
echo "✔ Build complete"
echo "  ${DEV_TAG}"
echo "  ${LATEST_TAG}"
