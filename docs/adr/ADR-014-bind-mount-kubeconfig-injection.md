# ADR-014: Bind-Mount Kubeconfig Injection for kind Mode

**Status**: Accepted  
**Date**: 2026-04-11  
**Branch**: `feat/003-sandbox-kind-integration`

---

## Context

`scripts/sandbox.sh --kind` deploys the `skills-registry` Helm chart into a local
[kind](https://kind.sigs.k8s.io/) cluster and then starts an interactive Docker container
("the sandbox") so a developer can run `kubectl` and `helm` against the live cluster.

For this to work, the kubeconfig produced by the kind cluster must be made available inside
the container. Two injection approaches were evaluated:

### Option A — Environment variable (`KUBECONFIG_DATA`)

Pass the kubeconfig YAML as a base64-encoded (or raw) environment variable to `docker run`.
The container entrypoint would decode it and write `~/.kube/config` before dropping into
the interactive shell.

**Problems**:
- A typical kind kubeconfig is ~10 KB of base64-inline certificates. Shell `--env` args
  are subject to `ARG_MAX` limits (≈ 2 MB on Linux, but varies), and Docker's env-var
  handling silently truncates values in some edge cases.
- Requires entrypoint changes — the entrypoint must know to decode and write the file,
  creating a new implicit contract between host and container that future entrypoint
  maintainers must know about.
- The raw kubeconfig contains private key material; piping it through an environment
  variable is less auditable than a file-based approach.

### Option B — Temporary host file + bind-mount (chosen)

Export the kubeconfig to a `mktemp`-created host file, then bind-mount it read-only into
the container at `/root/.kube/config`.

---

## Decision

Use **Option B**: export a self-contained kubeconfig to a temporary file on the host and
inject it into the sandbox container via a bind-mount volume.

Concretely, in `run_kind_registry()` (after the registry health check passes):

```bash
KUBECONFIG_TMP=$(mktemp /tmp/skillkit-sandbox-kubeconfig-XXXXXX.yaml)
kind get kubeconfig --name "$KIND_CLUSTER_NAME" > "$KUBECONFIG_TMP"
```

And in Phase 7 (docker run), in `--kind` mode only:

```bash
DOCKER_VOLS+=("--volume" "$KUBECONFIG_TMP:/root/.kube/config:ro")
KUBECONFIG_ENV=("--env" "KUBECONFIG=/root/.kube/config")
```

The container uses `--network=host`, so `127.0.0.1:<apiserver-port>` is reachable from
inside — the kubeconfig server address written by `kind get kubeconfig` requires no
rewriting.

The temp file is removed in the `cleanup()` EXIT trap:

```bash
[[ -n "$KUBECONFIG_TMP" && -f "$KUBECONFIG_TMP" ]] && rm -f "$KUBECONFIG_TMP"
```

---

## Consequences

**Positive**:
- **No entrypoint coupling**: `sandbox-entrypoint.sh` needs no special handling; the
  kubeconfig file is simply present at the expected path when the shell starts.
- **Safe default**: the `:ro` mount flag prevents accidental writes from inside the
  container from corrupting the host temp file.
- **`mktemp` mode 600**: temp files are created with mode `600` on Linux by default,
  satisfying Constitution §IV (Secure by Default) — the private key material in the
  kubeconfig is not world-readable.
- **Clean lifecycle**: the EXIT trap in `sandbox.sh` ensures the temp file is always
  deleted, even when the user Ctrl-C's out of the container.
- **No size concerns**: bind-mount has no practical size limit; 10 KB kubeconfigs are
  trivially small.
- **kubectl and helm work immediately**: after entering the container, no additional setup
  is needed — `kubectl get pods` and `helm list` work out of the box.

**Negative / Trade-offs**:
- The bind-mount path (`/root/.kube/config`) assumes the container runs as root. The
  sandbox container is currently root-based (no USER directive in `Dockerfile.sandbox`);
  if a non-root user is added in future, the mount path must be updated.
- In non-kind mode (`KUBECONFIG_TMP` is empty), `kubectl` is available in the container
  but unconfigured — this is intentional and expected; users running without `--kind`
  do not need cluster access.

**Rejected Alternative — Option A (env var)**:
Rejected because it requires entrypoint changes (adds coupling), has theoretical truncation
risks for large kubeconfigs, and is less auditable for security review (private key in an
env var vs. a mode-600 file).
