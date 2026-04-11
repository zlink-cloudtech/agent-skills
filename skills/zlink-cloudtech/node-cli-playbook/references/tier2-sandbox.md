# Dev Sandbox — Docker E2E Environment

## Contents

- Purpose
- Design Goals
- Entry Script
- Six-Phase Flow
- Content-Hash Image Cache
- Dockerfile.sandbox
- Container Entrypoint
- Seed Skills
- Volume Mounts & Docker Run
- Cleanup (trap EXIT)
- Use Cases

## Purpose

When a project has both CLI and backend, the sandbox provides a full production-like
experience locally: globally installed CLI, bash completion, real registry, and
`skills.local/` mounts — without actual publishing.

## Design Goals

| Goal | Implementation |
|------|---------------|
| End-to-end fidelity | Global CLI install inside Docker (not `node src/index.ts`) |
| Content-hash cache | Image tag = `mytool-sandbox:<tgz-sha256[:12]>`; skip rebuild if unchanged |
| Zero pollution | Temp registry storage + isolated Docker network; auto-cleanup on exit |
| Local skills aware | Auto-mount `skills.local/` volume; consistent path inside container |
| Completion testable | `bash-completion` + `eval "$(mytool completion bash)"` inside container |

## Entry Script

```bash
./scripts/sandbox.sh              # build + enter sandbox
./scripts/sandbox.sh --no-build   # skip pnpm build (reuse dist/)
./scripts/sandbox.sh --port 14000 # custom registry port
```

## Six-Phase Flow

```
Phase 1: pnpm build (backend + cli)
Phase 2: npm pack → cli.tgz, compute sha256[:12] as image tag
Phase 3: Docker build (only on cache miss)
Phase 4: Start local registry (background + health check)
Phase 5: seed_skills — upload all non-draft skills from skills/
Phase 6: docker run -it — mount skills.local/ + inject env vars
```

## Content-Hash Image Cache

```bash
TGZ_HASH=$(sha256sum "$TGZ_PATH" | awk '{print $1}' | head -c 12)
IMAGE_TAG="mytool-sandbox:${TGZ_HASH}"

if docker image inspect "$IMAGE_TAG" > /dev/null 2>&1; then
  echo "Docker image up-to-date — skipping build."
else
  docker build --build-arg "TGZ_NAME=$TGZ_NAME" \
    -f scripts/Dockerfile.sandbox -t "$IMAGE_TAG" scripts/
fi

# Keep only latest 3 sandbox images
mapfile -t OLD_IMAGES < <(
  docker images --format '{{.Repository}}:{{.Tag}} {{.CreatedAt}}' \
    | grep '^mytool-sandbox:' | grep -v "^${IMAGE_TAG} " \
    | sort -k2 -r | tail -n +4 | awk '{print $1}'
)
[[ ${#OLD_IMAGES[@]} -gt 0 ]] && docker rmi "${OLD_IMAGES[@]}" > /dev/null 2>&1 || true
```

## Dockerfile.sandbox

```dockerfile
FROM node:20-slim
RUN apt-get update \
    && apt-get install -y --no-install-recommends bash-completion curl jq \
    && rm -rf /var/lib/apt/lists/*
ARG TGZ_NAME
COPY ${TGZ_NAME} /tmp/mytool.tgz
RUN npm install -g /tmp/mytool.tgz && rm /tmp/mytool.tgz
COPY sandbox-entrypoint.sh /entrypoint.sh
RUN chmod +x /entrypoint.sh
WORKDIR /workspace
ENTRYPOINT ["/entrypoint.sh"]
```

## Container Entrypoint

```bash
#!/usr/bin/env bash
cat > ~/.bashrc << 'RCEOF'
source /usr/share/bash-completion/bash_completion 2>/dev/null || true
eval "$(mytool completion bash)" 2>/dev/null || true
export PS1='\[\e[32m\][sandbox]\[\e[0m\] \w \$ '
RCEOF

VERSION=$(mytool --version 2>/dev/null | head -1 || echo "unknown")
cat <<EOF
=== mytool sandbox ===
  version  : ${VERSION}
  registry : http://localhost:${SANDBOX_PORT:-3000}
  Type 'exit' to quit
======================
EOF
exec bash -i
```

## Seed Skills

```bash
while IFS= read -r manifest; do
  skilldir=$(dirname "$manifest")
  # Skip draft skills
  if node -e "process.exitCode=JSON.parse(require('fs').readFileSync(process.argv[1],'utf8')).draft===true?0:1;" \
    -- "$manifest" 2>/dev/null; then
    echo "  ↷ Skipping $(basename "$skilldir") (draft)"
    continue
  fi
  MYTOOL_TOKEN="$SANDBOX_TOKEN" MYTOOL_REGISTRY="http://localhost:$SANDBOX_PORT" \
    node "$REPO_ROOT/cli/bin/mytool.js" upload "$skilldir" > /dev/null 2>&1 || true
done < <(find skills/ -mindepth 3 -maxdepth 3 -name "manifest.json" | sort)
```

## Volume Mounts & Docker Run

```bash
DOCKER_VOLS=()
DOCKER_VOLS+=("--volume" "$REPO_ROOT/tests/fixtures:/fixtures:ro")
[[ -d "$REPO_ROOT/skills.local" ]] && \
  DOCKER_VOLS+=("--volume" "$REPO_ROOT/skills.local:/workspace/skills.local:ro")

docker run -it --rm \
  --network=host \
  "${DOCKER_VOLS[@]}" \
  --env "MYTOOL_REGISTRY=http://localhost:$SANDBOX_PORT" \
  --env "MYTOOL_TOKEN=$SANDBOX_TOKEN" \
  "$IMAGE_TAG"
```

> `--network=host` lets the container directly access the host's registry process.

## Cleanup (trap EXIT)

```bash
cleanup() {
  [[ -n "$BACKEND_PID" ]]    && kill "$BACKEND_PID" 2>/dev/null || true
  [[ -n "$SANDBOX_STORAGE" ]] && rm -rf "$SANDBOX_STORAGE"
  [[ -n "$CONTEXT_TGZ" ]]    && rm -f  "$CONTEXT_TGZ"
}
trap cleanup EXIT
```

## Use Cases

| Scenario | Description |
|----------|-------------|
| Pre-PR manual testing | Verify new command UX before merge |
| Completion debugging | Actually press Tab, not just unit tests |
| Local skill validation | Test `add local:name` + `installed` in container |
| New-hire onboarding | One command to enter a full environment |
