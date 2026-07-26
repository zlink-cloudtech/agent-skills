#!/usr/bin/env bash
# Build a dev Docker image tagged with the synchronized repo dev version.
#
# Usage:
#   ./scripts/build-dev-image.sh [<docker-registry>] [--push]
#
# Example:
#   ./scripts/build-dev-image.sh
#   ./scripts/build-dev-image.sh repo.zlinkcloudtech.com/library/skills-registry --push

set -euo pipefail

cd "$(dirname "$0")/.."

REGISTRY_TARGET=""
PUSH_IMAGE=0
LOCAL_IMAGE_NAME="skills-registry"
VERSION_FILE="VERSION"
VERSION_RE='^VERSION=([0-9]+\.[0-9]+\.[0-9]+(-dev\.[0-9]+-[0-9a-f]{8})?)$'
EXPECTED_DEV_RE='^[0-9]+\.[0-9]+\.[0-9]+-dev\.[0-9]+-[0-9a-f]{8}$'

for arg in "$@"; do
  case "$arg" in
    --push)
      PUSH_IMAGE=1
      ;;
    -*)
      echo "ERROR: unknown option '$arg'" >&2
      exit 1
      ;;
    *)
      if [[ -z "$REGISTRY_TARGET" ]]; then
        REGISTRY_TARGET="$arg"
      else
        echo "ERROR: unexpected extra argument '$arg'" >&2
        exit 1
      fi
      ;;
  esac
done

if [[ "$PUSH_IMAGE" -eq 1 && -z "$REGISTRY_TARGET" ]]; then
  echo "ERROR: docker registry target is required" >&2
  exit 1
fi

current_hash="$(git rev-parse --short=8 HEAD 2>/dev/null || true)"
if [[ -z "$current_hash" || ! "$current_hash" =~ ^[0-9a-f]{8}$ ]]; then
  echo "ERROR: failed to resolve current HEAD short hash (expected 8 hex chars)" >&2
  exit 1
fi

current_version="$(sed -n 's/^VERSION=//p' < "$VERSION_FILE" | head -n1)"
build_num="$(sed -n 's/^BUILD_NUM=//p' < "$VERSION_FILE" | head -n1)"
if [[ -z "$current_version" || -z "$build_num" ]]; then
  echo "ERROR: VERSION file must contain VERSION and BUILD_NUM entries" >&2
  exit 1
fi

if [[ "$current_version" =~ ^([0-9]+\.[0-9]+\.[0-9]+)(-dev\.[0-9]+-[0-9a-f]{8})?$ ]]; then
  base_version="${BASH_REMATCH[1]}"
else
  echo "ERROR: VERSION '$current_version' is not valid (expected x.y.z or x.y.z-dev.<build>-hash8)" >&2
  exit 1
fi

expected_version="${base_version}-dev.${build_num}-${current_hash}"
if [[ "$current_version" != "$expected_version" ]]; then
  pnpm version:dev >/dev/null
fi

synced_version="$(sed -n 's/^VERSION=//p' < "$VERSION_FILE" | head -n1)"
if [[ ! "$synced_version" =~ $EXPECTED_DEV_RE ]]; then
  echo "ERROR: synchronized VERSION '$synced_version' is not a valid dev version" >&2
  exit 1
fi

if [[ "$synced_version" != "$expected_version" ]]; then
  echo "ERROR: synchronized VERSION '$synced_version' does not match current HEAD dev version '$expected_version'" >&2
  exit 1
fi

if [[ -n "$REGISTRY_TARGET" ]]; then
  image_ref="${REGISTRY_TARGET}:${synced_version}"
else
  image_ref="${LOCAL_IMAGE_NAME}:${synced_version}"
fi

echo "▶ Building dev image"
echo "  Dockerfile : backend/Dockerfile"
echo "  Tag        : ${image_ref}"
if [[ "$PUSH_IMAGE" -eq 1 ]]; then
  echo "  Push       : enabled"
else
  echo "  Push       : skipped (pass --push to publish)"
fi
echo ""

docker build \
  --file backend/Dockerfile \
  --tag "${image_ref}" \
  --build-arg NODE_VERSION=20 \
  .

if [[ "$PUSH_IMAGE" -eq 1 ]]; then
  docker push "${image_ref}"
fi

echo ""
if [[ "$PUSH_IMAGE" -eq 1 ]]; then
  echo "✔ Build and push complete"
else
  echo "✔ Build complete"
fi
echo "  ${image_ref}"
