#!/usr/bin/env bash
# CLI sandbox: builds the CLI, starts a local registry, seeds it with all publishable
# skills, and drops into a Docker container where skillkit is installed globally with
# the skills directory and skills.local/ accessible for local registry flows.
#
# Skills are authored in a separate repository (dev-skills); set SKILLS_DIR to a
# checkout of that repository to seed the sandbox registry from it.
#
# Modes:
#   default  — backend runs as a local Node.js process on the host (fast, no K8s)
#   --kind   — backend deployed via Helm into a local kind cluster (validates charts)
#
# Usage:
#   ./sandbox/sandbox.sh              # build + enter sandbox (docker mode)
#   ./sandbox/sandbox.sh --no-build   # skip pnpm build (re-uses last dist/)
#   ./sandbox/sandbox.sh --kind       # build + deploy via kind/helm + enter sandbox
#   ./sandbox/sandbox.sh --port 14000 # use a different local registry port
#
# Requires (default): docker, node, npm, pnpm, curl
# Requires (--kind):  docker, node, npm, pnpm, curl, kind, kubectl, helm

set -euo pipefail

REPO_ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
SANDBOX_PORT=13000
SANDBOX_TOKEN="sandbox-dev-token"
# Skills source directory: defaults to the in-repo skills/ directory (absent in this
# repository) and can point at an external skills repository checkout.
SKILLS_DIR="${SKILLS_DIR:-$REPO_ROOT/skills}"
BUILD=true
KIND_MODE=false
CN_MODE=false
KIND_CLUSTER_NAME="skillkit-sandbox"
BACKEND_IMAGE="skills-registry-sandbox:local"

BACKEND_PID=""
SANDBOX_STORAGE=""
SANDBOX_LOG=""
CONTEXT_TGZ=""
KIND_PF_PID=""

# Custom binary download sources (--kubectl-url / --helm-url)
KUBECTL_URL=""
HELM_URL=""
KUBECTL_SUPPLIED="false"
HELM_SUPPLIED="false"
KUBECONFIG_TMP=""
KIND_CONFIG_TMP=""
KUBECTL_SOURCE=""
HELM_SOURCE=""

# --- Parse flags ---
while [[ $# -gt 0 ]]; do
  case "$1" in
    --no-build) BUILD=false; shift ;;
    --kind)     KIND_MODE=true; shift ;;
    --cn)       CN_MODE=true; shift ;;
    --port) SANDBOX_PORT="$2"; shift 2 ;;
    --kubectl-url) KUBECTL_URL="$2"; shift 2 ;;
    --helm-url)    HELM_URL="$2"; shift 2 ;;
    -h|--help)
      echo "Usage: sandbox.sh [--no-build] [--kind] [--port <n>] [--kubectl-url <url>] [--helm-url <url>]"
      echo ""
      echo "  --no-build          Skip pnpm build (re-uses existing dist/). Still re-packs the CLI."
      echo "  --kind              Deploy backend via kind cluster + Helm chart (validates charts)."
      echo "  --cn                Use China mirrors: TUNA (apt) + npmmirror (npm) inside the image."
      echo "  --port <n>          Local registry port (default: 13000)."
      echo "  --kubectl-url <url> URL to download kubectl binary at image build time."
      echo "                      Accepted schemes: http://, https://, file://."
      echo "                      If omitted in --kind mode, auto-detects kubectl from host PATH first."
      echo "                      Default: https://dl.k8s.io/release/v1.31.0/bin/linux/amd64/kubectl"
      echo "  --helm-url <url>    URL to download helm archive at image build time."
      echo "                      Accepted schemes: http://, https://, file://."
      echo "                      If omitted in --kind mode, auto-detects helm from host PATH first."
      echo "                      Default: https://get.helm.sh/helm-v3.17.0-linux-amd64.tar.gz"
      echo ""
      echo "  For --kubectl-url / --helm-url with file://, the local path is validated before"
      echo "  docker build starts; a missing or unreadable file causes a non-zero exit immediately."
      exit 0
      ;;
    *) echo "Unknown flag: $1" >&2; exit 1 ;;
  esac
done

# --- Cleanup on exit ---
cleanup() {
  echo ""
  if [[ -n "$BACKEND_PID" ]]; then
    echo "▶ Stopping local registry (PID $BACKEND_PID)..."
    kill "$BACKEND_PID" 2>/dev/null || true
    wait "$BACKEND_PID" 2>/dev/null || true
    echo "  ✓ Registry stopped."
  fi
  if [[ -n "$KIND_PF_PID" ]]; then
    echo "▶ Stopping port-forward (PID $KIND_PF_PID)..."
    kill "$KIND_PF_PID" 2>/dev/null || true
    wait "$KIND_PF_PID" 2>/dev/null || true
    echo "  ✓ Port-forward stopped."
  fi
  if [[ "$KIND_MODE" == true ]]; then
    echo "▶ Deleting kind cluster ($KIND_CLUSTER_NAME)..."
    kind delete cluster --name "$KIND_CLUSTER_NAME" 2>/dev/null || true
    echo "  ✓ Cluster deleted."
  fi
  [[ -n "$SANDBOX_STORAGE" && -d "$SANDBOX_STORAGE" ]] && rm -rf "$SANDBOX_STORAGE"
  [[ -n "$SANDBOX_LOG" && -f "$SANDBOX_LOG" ]]         && rm -f "$SANDBOX_LOG"
  [[ -n "$CONTEXT_TGZ" && -f "$CONTEXT_TGZ" ]]         && rm -f "$CONTEXT_TGZ"
  # Remove Docker build-context placeholder/binary files (created by prepare_tool_binaries)
  rm -f "$REPO_ROOT/sandbox/__kubectl_local" "$REPO_ROOT/sandbox/__helm_local"
  # Remove temporary kubeconfig file (created by run_kind_registry in --kind mode)
  [[ -n "$KUBECONFIG_TMP" && -f "$KUBECONFIG_TMP" ]] && rm -f "$KUBECONFIG_TMP"
  # Remove temporary kind config file (created by run_kind_registry in --kind mode)
  [[ -n "$KIND_CONFIG_TMP" && -f "$KIND_CONFIG_TMP" ]] && rm -f "$KIND_CONFIG_TMP"
}
trap cleanup EXIT

# --- Preflight checks ---
print_install_hint() {
  case "$1" in
    docker)    echo "  docker    — https://docs.docker.com/get-docker/" >&2 ;;
    node|npm)  echo "  node/npm  — https://nodejs.org/ or nvm" >&2 ;;
    pnpm)      echo "  pnpm      — npm install -g pnpm" >&2 ;;
    curl)      echo "  curl      — apt install curl / brew install curl" >&2 ;;
    sha256sum) echo "  sha256sum — apt install coreutils / macOS ships shasum, or brew install coreutils" >&2 ;;
    kind)      echo "  kind      — https://kind.sigs.k8s.io/docs/user/quick-start/" >&2 ;;
    kubectl)   echo "  kubectl   — https://kubernetes.io/docs/tasks/tools/" >&2 ;;
    helm)      echo "  helm      — https://helm.sh/docs/intro/install/" >&2 ;;
  esac
}

# --- Portable helpers -------------------------------------------------------
# The script must run with the macOS system bash 3.2 (no mapfile, no namerefs)
# and with either the GNU or the BSD userland.

# sha256 of stdin, printed as hex: GNU sha256sum → BSD shasum → openssl.
hash_text() {
  if command -v sha256sum > /dev/null 2>&1; then
    sha256sum | awk '{print $1}'
  elif command -v shasum > /dev/null 2>&1; then
    shasum -a 256 | awk '{print $1}'
  else
    openssl dgst -sha256 -r | awk '{print $1}'
  fi
}

# sha256 of a file, printed as hex.
hash_file() {
  hash_text < "$1"
}

# True when at least one sha256 implementation is available.
has_sha256_tool() {
  command -v sha256sum > /dev/null 2>&1 \
    || command -v shasum > /dev/null 2>&1 \
    || command -v openssl > /dev/null 2>&1
}

# Write the resolved kind-tool source through globals (bash 3.2 has no namerefs).
set_kind_tool_source() {
  local tool="$1" url="$2" source="$3"
  if [[ "$tool" == "kubectl" ]]; then
    KUBECTL_URL="$url"
    KUBECTL_SOURCE="$source"
  else
    HELM_URL="$url"
    HELM_SOURCE="$source"
  fi
}

resolve_kind_tool_source() {
  local tool="$1"
  local flag_name="$2"
  local current_url=""
  local detected_path=""

  if [[ "$tool" == "kubectl" ]]; then
    current_url="$KUBECTL_URL"
  else
    current_url="$HELM_URL"
  fi

  if [[ -n "$current_url" ]]; then
    set_kind_tool_source "$tool" "$current_url" "flag (${current_url})"
    return 0
  fi

  detected_path="$(command -v "$tool" 2>/dev/null || true)"
  if [[ -n "$detected_path" && -f "$detected_path" && -x "$detected_path" ]]; then
    set_kind_tool_source "$tool" "file://${detected_path}" "PATH (${detected_path})"
    return 0
  fi

  echo "Error: unable to resolve '${tool}' for --kind mode." >&2
  echo "  Pass ${flag_name} explicitly, or install '${tool}' so it can be auto-detected from PATH." >&2
  exit 1
}

run_preflight_checks() {
  local missing=()

  echo "▶ Running preflight checks..."

  # Always required
  for cmd in docker node npm pnpm curl; do
    command -v "$cmd" > /dev/null 2>&1 || missing+=("$cmd")
  done
  has_sha256_tool || missing+=("sha256sum")

  # Required only for --kind mode
  if [[ "$KIND_MODE" == true ]]; then
    for cmd in kind kubectl helm; do
      command -v "$cmd" > /dev/null 2>&1 || missing+=("$cmd")
    done

    if [[ ${#missing[@]} -eq 0 ]]; then
      resolve_kind_tool_source kubectl --kubectl-url
      resolve_kind_tool_source helm --helm-url
    fi
  fi

  if [[ ${#missing[@]} -gt 0 ]]; then
    echo "Error: missing required dependencies: ${missing[*]}" >&2
    echo "" >&2
    echo "Install hints:" >&2
    for dep in "${missing[@]}"; do
      print_install_hint "$dep"
    done
    exit 1
  fi

  # Docker daemon reachability check
  if ! docker info > /dev/null 2>&1; then
    echo "Error: Docker daemon is not running or not accessible." >&2
    echo "  Start Docker Desktop, or run: sudo systemctl start docker" >&2
    exit 1
  fi

  if [[ "$KIND_MODE" == true ]]; then
    echo "  • kubectl source: $KUBECTL_SOURCE"
    echo "  • helm source: $HELM_SOURCE"
  fi

  echo "  ✓ Preflight checks passed."
}
run_preflight_checks

# --- prepare_tool_binaries: validate/copy custom URL sources, create build-context placeholders ---
# Called before docker build. Creates sandbox/__kubectl_local and sandbox/__helm_local:
#   - empty files when using an http(s) URL
#   - copy of the local binary when file:// was given (KUBECTL_SUPPLIED/HELM_SUPPLIED → true)
# In --kind mode, run_preflight_checks() auto-fills omitted kubectl/helm URLs from host PATH.
# Also computes KUBE_TAG and HELM_TAG for docker image cache-busting, and sets IMAGE_TAG.
prepare_tool_binaries() {
  local tool url local_path placeholder tag_val
  for tool in kubectl helm; do
    if [[ "$tool" == "kubectl" ]]; then
      url="$KUBECTL_URL"
      placeholder="$REPO_ROOT/sandbox/__kubectl_local"
    else
      url="$HELM_URL"
      placeholder="$REPO_ROOT/sandbox/__helm_local"
    fi

    if [[ -z "$url" ]]; then
      # Default: write empty placeholder; Dockerfile uses its own default ARG URL
      > "$placeholder"
      if [[ "$tool" == "kubectl" ]]; then KUBE_TAG="default"; else HELM_TAG="default"; fi

    elif [[ "$url" == file://* ]]; then
      local_path="${url#file://}"
      if [[ ! -f "$local_path" || ! -r "$local_path" ]]; then
        echo "Error: --${tool}-url file:// path not found or not readable: $local_path" >&2
        exit 1
      fi
      cp "$local_path" "$placeholder"
      tag_val=$(hash_file "$local_path" | cut -c1-8)
      if [[ "$tool" == "kubectl" ]]; then
        KUBECTL_SUPPLIED="true"
        KUBE_TAG="$tag_val"
      else
        HELM_SUPPLIED="true"
        HELM_TAG="$tag_val"
      fi

    elif [[ "$url" == http://* || "$url" == https://* ]]; then
      # Empty placeholder; URL forwarded as build arg
      > "$placeholder"
      tag_val=$(printf '%s' "$url" | hash_text | cut -c1-8)
      if [[ "$tool" == "kubectl" ]]; then KUBE_TAG="$tag_val"; else HELM_TAG="$tag_val"; fi

    else
      echo "Error: unsupported scheme in --${tool}-url: $url" >&2
      echo "  Accepted schemes: http://, https://, file://" >&2
      exit 1
    fi
  done
}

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
if ! PACK_JSON=$(cd "$REPO_ROOT/cli" && npm pack --ignore-scripts --json 2>/dev/null); then
  echo "Error: 'npm pack' failed while packaging the CLI." >&2
  echo "  Re-run it without the redirect to see the cause:" >&2
  echo "    cd \"$REPO_ROOT/cli\" && npm pack --ignore-scripts --json" >&2
  exit 1
fi
TGZ_NAME=$(printf '%s' "$PACK_JSON" | node -e '
  let raw = "";
  process.stdin.on("data", (chunk) => { raw += chunk; });
  process.stdin.on("end", () => {
    try {
      const parsed = JSON.parse(raw);
      const first = Array.isArray(parsed) ? parsed[0] : parsed;
      if (first && typeof first.filename === "string") process.stdout.write(first.filename);
    } catch {
      // Leave TGZ_NAME empty; the check below reports the failure.
    }
  });
')
if [[ -z "$TGZ_NAME" ]]; then
  echo "Error: could not determine the packed CLI tarball name from 'npm pack --json'." >&2
  exit 1
fi
TGZ_PATH="$REPO_ROOT/cli/$TGZ_NAME"

# Compute 12-char content hash of the tgz — this is the base cache key.
# Changing any CLI source file changes the tgz content → new hash → forces rebuild.
# Purely structural changes (backend, tests, docs) leave the hash unchanged → cache hit.
TGZ_HASH=$(hash_file "$TGZ_PATH" | cut -c1-12)

# Include files baked into the sandbox image so entrypoint/Dockerfile edits
# also invalidate the cached image tag.
SANDBOX_CONTEXT_HASH=$(cat \
  "$REPO_ROOT/sandbox/Dockerfile" \
  "$REPO_ROOT/sandbox/entrypoint.sh" \
  | hash_text | cut -c1-12)

# --- Phase 3: Compute image tag ---
# Default mode: tag = skillkit-sandbox:<TGZ_HASH>-ctx<CTX_HASH>          (no tools embedded)
# Kind mode:    tag = skillkit-sandbox:<TGZ_HASH>-ctx<CTX_HASH>-kind-k<KUBE_TAG>-h<HELM_TAG>
#
# The -kind- infix ensures default and kind images never collide in the local cache,
# even when built from the same CLI source. Tool source changes bust only kind tags.
# Build-context changes bust both default and kind tags.
# Append -cn suffix so CN and non-CN builds cache independently
CN_SUFFIX=""
[[ "$CN_MODE" == true ]] && CN_SUFFIX="-cn"

if [[ "$KIND_MODE" == true ]]; then
  KUBE_TAG="default"
  HELM_TAG="default"
  prepare_tool_binaries  # sets KUBE_TAG, HELM_TAG, KUBECTL_SUPPLIED, HELM_SUPPLIED
  IMAGE_TAG="skillkit-sandbox:${TGZ_HASH}-ctx${SANDBOX_CONTEXT_HASH}-kind-k${KUBE_TAG}-h${HELM_TAG}${CN_SUFFIX}"
else
  # Write empty placeholder files so Dockerfile COPY never fails even in default mode
  > "$REPO_ROOT/sandbox/__kubectl_local"
  > "$REPO_ROOT/sandbox/__helm_local"
  IMAGE_TAG="skillkit-sandbox:${TGZ_HASH}-ctx${SANDBOX_CONTEXT_HASH}${CN_SUFFIX}"
fi

# --- Phase 4: Docker build (skipped on cache hit) ---
if docker image inspect "$IMAGE_TAG" > /dev/null 2>&1; then
  echo "▶ Docker image up-to-date (${IMAGE_TAG}) — skipping build."
  rm -f "$TGZ_PATH"
  # Placeholders must still be cleaned up even on cache hit
  rm -f "$REPO_ROOT/sandbox/__kubectl_local" "$REPO_ROOT/sandbox/__helm_local"
else
  # Copy tgz into sandbox/ as Docker build context (removed after image build)
  CONTEXT_TGZ="$REPO_ROOT/sandbox/$TGZ_NAME"
  cp "$TGZ_PATH" "$CONTEXT_TGZ"
  rm -f "$TGZ_PATH"

  # Build args differ by mode: kind mode adds KIND_MODE=true + tool source args
  KIND_BUILD_ARGS=()
  if [[ "$KIND_MODE" == true ]]; then
    KIND_BUILD_ARGS=(
      --build-arg "KIND_MODE=true"
      --build-arg "KUBECTL_URL=${KUBECTL_URL:-}"
      --build-arg "HELM_URL=${HELM_URL:-}"
      --build-arg "KUBECTL_SUPPLIED=${KUBECTL_SUPPLIED}"
      --build-arg "HELM_SUPPLIED=${HELM_SUPPLIED}"
    )
  fi

  echo "▶ Building sandbox Docker image (${IMAGE_TAG})..."
  docker build \
    --build-arg "TGZ_NAME=$TGZ_NAME" \
    --build-arg "CN_MODE=$CN_MODE" \
    "${KIND_BUILD_ARGS[@]+"${KIND_BUILD_ARGS[@]}"}" \
    -f "$REPO_ROOT/sandbox/Dockerfile" \
    -t "$IMAGE_TAG" \
    "$REPO_ROOT/sandbox"

  rm -f "$CONTEXT_TGZ"
  CONTEXT_TGZ=""
  rm -f "$REPO_ROOT/sandbox/__kubectl_local" "$REPO_ROOT/sandbox/__helm_local"

  # Remove stale sandbox images to avoid unbounded growth (keep only newest 3)
  OLD_IMAGES=()
  while IFS= read -r stale_image; do
    [[ -n "$stale_image" ]] && OLD_IMAGES+=("$stale_image")
  done < <(
    docker images --format '{{.Repository}}:{{.Tag}} {{.CreatedAt}}' \
      | grep '^skillkit-sandbox:' \
      | grep -v "^${IMAGE_TAG} " \
      | sort -k2 -r \
      | tail -n +4 \
      | awk '{print $1}'
  )
  if [[ ${#OLD_IMAGES[@]} -gt 0 ]]; then
    echo "  Pruning ${#OLD_IMAGES[@]} stale sandbox image(s)..."
    docker rmi "${OLD_IMAGES[@]+"${OLD_IMAGES[@]}"}" > /dev/null 2>&1 || true
  fi
fi

# --- run_kind_registry: deploy backend via kind cluster + Helm ---
run_kind_registry() {
  for tool in kind kubectl helm; do
    command -v "$tool" > /dev/null 2>&1 || { echo "Error: '$tool' is required for --kind mode but was not found in PATH." >&2; exit 1; }
  done

  # Build backend Docker image
  echo "▶ Building backend Docker image (${BACKEND_IMAGE})..."
  docker build \
    -f "$REPO_ROOT/backend/Dockerfile" \
    -t "$BACKEND_IMAGE" \
    "$REPO_ROOT"

  # Remove stale cluster if it exists (e.g. from a previous failed run)
  if kind get clusters 2>/dev/null | grep -q "^${KIND_CLUSTER_NAME}$"; then
    echo "  ↷ Stale cluster '${KIND_CLUSTER_NAME}' found — deleting before re-create..."
    kind delete cluster --name "$KIND_CLUSTER_NAME"
  fi

  # Prepare certs.d directory and resolve kind config template
  mkdir -p "$REPO_ROOT/sandbox/certs.d"
  # BSD mktemp does not substitute a template that has a suffix after the Xs.
  KIND_CONFIG_TMP=$(mktemp /tmp/skillkit-sandbox-kind-config-XXXXXX)
  sed "s|__SANDBOX_CERTS_D__|$REPO_ROOT/sandbox/certs.d|g" \
    "$REPO_ROOT/sandbox/kind-config.yaml" > "$KIND_CONFIG_TMP"

  # Create kind cluster
  echo "▶ Creating kind cluster ($KIND_CLUSTER_NAME)..."
  kind create cluster --name "$KIND_CLUSTER_NAME" --config "$KIND_CONFIG_TMP" --wait 60s

  # Load backend image (avoids a registry pull)
  echo "▶ Loading backend image into kind cluster..."
  kind load docker-image "$BACKEND_IMAGE" --name "$KIND_CLUSTER_NAME"

  # Deploy via Helm (persistence.enabled=false → emptyDir, no PVC needed)
  echo "▶ Installing skills-registry chart..."
  helm install sr "$REPO_ROOT/charts/skills-registry" \
    --set "fullnameOverride=skills-registry" \
    --set "image.repository=skills-registry-sandbox" \
    --set "image.tag=local" \
    --set "image.pullPolicy=Never" \
    --set "auth.token=${SANDBOX_TOKEN}" \
    --set "config.publicRead=true" \
    --set "persistence.enabled=false" \
    --set "httproute.enabled=false" \
    --wait --timeout 90s

  # Port-forward: svc/skills-registry port 80 → localhost:SANDBOX_PORT
  echo "▶ Starting port-forward svc/skills-registry:80 → localhost:${SANDBOX_PORT}..."
  kubectl port-forward svc/skills-registry "${SANDBOX_PORT}:80" > /dev/null 2>&1 &
  KIND_PF_PID=$!

  # Health check (up to 10s for port-forward to bind)
  local ready=false
  for i in $(seq 1 20); do
    if curl -sf "http://localhost:${SANDBOX_PORT}/skills" > /dev/null 2>&1; then
      ready=true
      break
    fi
    sleep 0.5
  done
  if [[ "$ready" != true ]]; then
    echo "Error: registry did not become reachable within 10s." >&2
    kubectl logs deployment/skills-registry --tail=40 >&2 || true
    exit 1
  fi
  echo "  ✓ Registry ready at http://localhost:${SANDBOX_PORT} (kind/helm)"

  # Export kubeconfig (self-contained: all certs are base64-inline, no file refs)
  # This is bind-mounted read-only into the sandbox container below (see Phase 6).
  KUBECONFIG_TMP=$(mktemp /tmp/skillkit-sandbox-kubeconfig-XXXXXX)
  kind get kubeconfig --name "$KIND_CLUSTER_NAME" > "$KUBECONFIG_TMP"
  echo "  ✓ Kubeconfig exported to $KUBECONFIG_TMP"
}

# --- seed_skills: publish all non-draft skills from $SKILLS_DIR ---
seed_skills() {
  local skills_dir="$SKILLS_DIR"
  if [[ ! -d "$skills_dir" ]]; then
    echo "  ↷ No skills directory at $skills_dir — skipping seeding"
    echo "    (set SKILLS_DIR=<path to a skills repo checkout> to seed the registry)"
    return 0
  fi

  echo "▶ Seeding publishable skills from $skills_dir..."
  local count=0

  while IFS= read -r manifest; do
    local skilldir
    skilldir=$(dirname "$manifest")

    local name
    name=$(sed -n 's/^name:[[:space:]]*//p' "$manifest" | head -n1 | tr -d '"')
    name="${name:-$(basename "$skilldir")}"

    # Skip draft skills (metadata.draft: true in the SKILL.md frontmatter)
    if awk '/^---$/{n++} n==1 && /^[[:space:]]+draft:[[:space:]]*true/{found=1} END{exit !found}' "$manifest"; then
      echo "  ↷ Skipping $name (draft)"
      continue
    fi

    SKILLKIT_TOKEN="$SANDBOX_TOKEN" \
      SKILLKIT_REGISTRY="http://localhost:$SANDBOX_PORT" \
      node "$REPO_ROOT/cli/bin/skillkit.js" publish "$skilldir" > /dev/null 2>&1 || true
    echo "  ✓ $name"
    count=$((count + 1))
  done < <(find "$skills_dir" -mindepth 3 -maxdepth 3 -name "SKILL.md" | sort)

  echo "  Seeded $count skill(s)."
}

# --- Phase 5: Start registry ---
if [[ "$KIND_MODE" == true ]]; then
  run_kind_registry
else
  echo "▶ Starting local registry on port $SANDBOX_PORT..."
  SANDBOX_STORAGE=$(mktemp -d /tmp/skillkit-sandbox-storage-XXXXXX)
  SANDBOX_LOG=$(mktemp /tmp/skillkit-sandbox-backend-XXXXXX)

  SKILLREG_PORT="$SANDBOX_PORT" \
    SKILLREG_TOKEN="$SANDBOX_TOKEN" \
    SKILLREG_STORAGE_DIR="$SANDBOX_STORAGE" \
    SKILLREG_PUBLIC_READ=true \
    node "$REPO_ROOT/backend/dist/index.js" > "$SANDBOX_LOG" 2>&1 &
  BACKEND_PID=$!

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
  echo "  ✓ Registry ready at http://localhost:${SANDBOX_PORT} (node process)"
fi

# --- Phase 6: Seed skills ---
seed_skills

# --- Phase 7: Enter Docker sandbox ---
echo ""
echo "▶ Entering sandbox (type 'exit' to quit)..."
echo ""

# Build volume list: always mount mock-skill fixture; add the skills directory and
# skills.local/ when present so sandbox sessions can exercise publishable and local
# skill flows.
DOCKER_VOLS=()
DOCKER_VOLS+=("--volume" "$REPO_ROOT/tests/fixtures/mock-skill:/fixtures/mock-skill:ro")
if [[ -d "$SKILLS_DIR" ]]; then
  DOCKER_VOLS+=("--volume" "$SKILLS_DIR:/workspace/skills:ro")
fi
if [[ -d "$REPO_ROOT/skills.local" ]]; then
  DOCKER_VOLS+=("--volume" "$REPO_ROOT/skills.local:/workspace/skills.local:ro")
fi

SANDBOX_MODE_LABEL="docker"
[[ "$KIND_MODE" == true ]] && SANDBOX_MODE_LABEL="kind (helm/k8s)"

# Inject kubeconfig in kind mode: bind-mount the self-contained kubeconfig
# (exported by run_kind_registry()) read-only into /root/.kube/config.
# In default mode KUBECONFIG_TMP is empty, so no mount is added.
KUBECONFIG_ENV=()
if [[ "$KIND_MODE" == true && -n "$KUBECONFIG_TMP" ]]; then
  DOCKER_VOLS+=("--volume" "$KUBECONFIG_TMP:/root/.kube/config:ro")
  KUBECONFIG_ENV=("--env" "KUBECONFIG=/root/.kube/config")
fi

docker run -it --rm \
  --network=host \
  "${DOCKER_VOLS[@]+"${DOCKER_VOLS[@]}"}" \
  "${KUBECONFIG_ENV[@]+"${KUBECONFIG_ENV[@]}"}" \
  --env "SKILLKIT_REGISTRY=http://localhost:$SANDBOX_PORT" \
  --env "SKILLKIT_TOKEN=$SANDBOX_TOKEN" \
  --env "SANDBOX_PORT=$SANDBOX_PORT" \
  --env "SANDBOX_MODE=$SANDBOX_MODE_LABEL" \
  "$IMAGE_TAG" || true
