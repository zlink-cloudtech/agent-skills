#!/usr/bin/env bash
# CLI sandbox: builds the CLI, starts a local registry, seeds it with all publishable
# skills from skills/, and drops into a Docker container where skillkit is installed
# globally with skills.local/ accessible — exactly as an end-user would experience it.
#
# Usage:
#   ./scripts/sandbox.sh              # build + enter sandbox
#   ./scripts/sandbox.sh --no-build   # skip pnpm build (re-uses last dist/)
#   ./scripts/sandbox.sh --port 14000 # use a different local registry port
#
# Requires: docker, node, npm, pnpm, curl

set -euo pipefail

REPO_ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
SANDBOX_PORT=13000
SANDBOX_TOKEN="sandbox-dev-token"
BUILD=true

BACKEND_PID=""
SANDBOX_STORAGE=""
SANDBOX_LOG=""
CONTEXT_TGZ=""

# --- Parse flags ---
while [[ $# -gt 0 ]]; do
  case "$1" in
    --no-build) BUILD=false; shift ;;
    --port) SANDBOX_PORT="$2"; shift 2 ;;
    -h|--help)
      echo "Usage: sandbox.sh [--no-build] [--port <n>]"
      echo ""
      echo "  --no-build   Skip pnpm build (re-uses existing dist/). Still re-packs the CLI."
      echo "  --port <n>   Local registry port (default: 13000)."
      exit 0
      ;;
    *) echo "Unknown flag: $1" >&2; exit 1 ;;
  esac
done

# --- Cleanup on exit ---
cleanup() {
  if [[ -n "$BACKEND_PID" ]]; then
    echo ""
    echo "▶ Stopping local registry (PID $BACKEND_PID)..."
    kill "$BACKEND_PID" 2>/dev/null || true
    wait "$BACKEND_PID" 2>/dev/null || true
    echo "  ✓ Registry stopped."
  fi
  [[ -n "$SANDBOX_STORAGE" && -d "$SANDBOX_STORAGE" ]] && rm -rf "$SANDBOX_STORAGE"
  [[ -n "$SANDBOX_LOG" && -f "$SANDBOX_LOG" ]]         && rm -f "$SANDBOX_LOG"
  [[ -n "$CONTEXT_TGZ" && -f "$CONTEXT_TGZ" ]]         && rm -f "$CONTEXT_TGZ"
}
trap cleanup EXIT

# --- Phase 1: Build ---
if [[ "$BUILD" == true ]]; then
  echo "▶ Building backend..."
  pnpm --dir "$REPO_ROOT" --filter=@zlink-cloudtech/skills-registry build
  echo "▶ Building CLI..."
  pnpm --dir "$REPO_ROOT" --filter=@zlink-cloudtech/skillkit build
fi

# Verify build outputs exist
[[ -f "$REPO_ROOT/backend/dist/index.js" ]] || { echo "Error: backend/dist/index.js not found — run pnpm build first" >&2; exit 1; }
[[ -f "$REPO_ROOT/cli/dist/index.js" ]]    || { echo "Error: cli/dist/index.js not found — run pnpm build first" >&2; exit 1; }

# --- Phase 2: Pack CLI ---
echo "▶ Packing CLI..."
PACK_JSON=$(cd "$REPO_ROOT/cli" && npm pack --ignore-scripts --json 2>/dev/null)
TGZ_NAME=$(echo "$PACK_JSON" | grep -oP '"filename"\s*:\s*"\K[^"]+' | head -1)
TGZ_PATH="$REPO_ROOT/cli/$TGZ_NAME"

# Compute 12-char content hash of the tgz — this is the cache key.
# Changing any CLI source file changes the tgz content → new hash → forces rebuild.
# Purely structural changes (backend, tests, docs) leave the hash unchanged → cache hit.
TGZ_HASH=$(sha256sum "$TGZ_PATH" | awk '{print $1}' | head -c 12)
IMAGE_TAG="skillkit-sandbox:${TGZ_HASH}"

# --- Phase 3: Docker build (skipped on cache hit) ---
if docker image inspect "$IMAGE_TAG" > /dev/null 2>&1; then
  echo "▶ Docker image up-to-date (${IMAGE_TAG}) — skipping build."
  rm -f "$TGZ_PATH"
else
  # Copy tgz into scripts/ as Docker build context (removed after image build)
  CONTEXT_TGZ="$REPO_ROOT/scripts/$TGZ_NAME"
  cp "$TGZ_PATH" "$CONTEXT_TGZ"
  rm -f "$TGZ_PATH"

  echo "▶ Building sandbox Docker image (${IMAGE_TAG})..."
  docker build \
    --build-arg "TGZ_NAME=$TGZ_NAME" \
    -f "$REPO_ROOT/scripts/Dockerfile.sandbox" \
    -t "$IMAGE_TAG" \
    "$REPO_ROOT/scripts"

  rm -f "$CONTEXT_TGZ"
  CONTEXT_TGZ=""

  # Remove stale sandbox images to avoid unbounded growth (keep only newest 3)
  mapfile -t OLD_IMAGES < <(
    docker images --format '{{.Repository}}:{{.Tag}} {{.CreatedAt}}' \
      | grep '^skillkit-sandbox:' \
      | grep -v "^${IMAGE_TAG} " \
      | sort -k2 -r \
      | tail -n +4 \
      | awk '{print $1}'
  )
  if [[ ${#OLD_IMAGES[@]} -gt 0 ]]; then
    echo "  Pruning ${#OLD_IMAGES[@]} stale sandbox image(s)..."
    docker rmi "${OLD_IMAGES[@]}" > /dev/null 2>&1 || true
  fi
fi

# --- seed_skills: upload all non-draft skills from skills/ ---
seed_skills() {
  local skills_dir="$REPO_ROOT/skills"
  [[ -d "$skills_dir" ]] || return 0

  echo "▶ Seeding publishable skills from skills/..."
  local count=0

  while IFS= read -r manifest; do
    local skilldir
    skilldir=$(dirname "$manifest")

    # Skip draft skills (draft: true in skill.json)
    if node -e \
      "process.exitCode = JSON.parse(require('fs').readFileSync(process.argv[1],'utf8')).draft===true?0:1;" \
      -- "$manifest" 2>/dev/null; then
      local dname
      dname=$(basename "$skilldir")
      echo "  ↷ Skipping $dname (draft)"
      continue
    fi

    local name
    name=$(node -e \
      "process.stdout.write(JSON.parse(require('fs').readFileSync(process.argv[1],'utf8')).name||'unknown');" \
      -- "$manifest" 2>/dev/null || echo "unknown")

    SKILLKIT_TOKEN="$SANDBOX_TOKEN" \
      SKILLKIT_REGISTRY="http://localhost:$SANDBOX_PORT" \
      node "$REPO_ROOT/cli/bin/skillkit.js" upload "$skilldir" > /dev/null 2>&1 || true
    echo "  ✓ $name"
    count=$((count + 1))
  done < <(find "$skills_dir" -mindepth 3 -maxdepth 3 -name "skill.json" | sort)

  echo "  Seeded $count skill(s)."
}

# --- Phase 4: Start local registry ---
echo "▶ Starting local registry on port $SANDBOX_PORT..."
SANDBOX_STORAGE=$(mktemp -d /tmp/skillkit-sandbox-storage-XXXXXX)
SANDBOX_LOG=$(mktemp /tmp/skillkit-sandbox-backend-XXXXXX.log)

PORT="$SANDBOX_PORT" \
  REGISTRY_TOKEN="$SANDBOX_TOKEN" \
  STORAGE_DIR="$SANDBOX_STORAGE" \
  REGISTRY_PUBLIC_READ=true \
  node "$REPO_ROOT/backend/dist/index.js" > "$SANDBOX_LOG" 2>&1 &
BACKEND_PID=$!

# Health check (up to 10s)
READY=false
for i in $(seq 1 20); do
  if curl -sf "http://localhost:${SANDBOX_PORT}/skills" > /dev/null 2>&1; then
    READY=true
    break
  fi
  sleep 0.5
done

if [[ "$READY" != true ]]; then
  echo "Error: registry did not start within 10s." >&2
  echo "--- Backend log ---" >&2
  cat "$SANDBOX_LOG" >&2
  exit 1
fi
echo "  ✓ Registry ready at http://localhost:${SANDBOX_PORT}"

# --- Phase 5: Seed skills ---
seed_skills

# --- Phase 6: Enter Docker sandbox ---
echo ""
echo "▶ Entering sandbox (type 'exit' to quit)..."
echo ""

# Build volume list: always mount mock-skill fixture; add skills.local if it exists
DOCKER_VOLS=()
DOCKER_VOLS+=("--volume" "$REPO_ROOT/tests/fixtures/mock-skill:/fixtures/mock-skill:ro")
if [[ -d "$REPO_ROOT/skills.local" ]]; then
  DOCKER_VOLS+=("--volume" "$REPO_ROOT/skills.local:/workspace/skills.local:ro")
fi

docker run -it --rm \
  --network=host \
  "${DOCKER_VOLS[@]}" \
  --env "SKILLKIT_REGISTRY=http://localhost:$SANDBOX_PORT" \
  --env "SKILLKIT_TOKEN=$SANDBOX_TOKEN" \
  --env "SANDBOX_PORT=$SANDBOX_PORT" \
  "$IMAGE_TAG"
