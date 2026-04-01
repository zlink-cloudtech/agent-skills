# ADR-009: Docker Container Image for the Skills Registry Server

**Status**: Accepted  
**Date**: 2026-03-22  
**Deciders**: zlink-cloudtech team

---

## Context

The `@zlink-cloudtech/skills-registry` backend is a Node.js/Express HTTP server that must be deployable in self-hosted and cloud-hosted environments. Team members need a reproducible, distribution-ready artefact that:

- Includes all runtime dependencies without requiring Node.js or pnpm to be pre-installed on the host.
- Isolates the server process from the host filesystem (except for an explicit skills storage volume).
- Does not embed secrets (`REGISTRY_TOKEN`) into the image.
- Can be built from the pnpm monorepo without requiring a special publish step.

---

## Decision

Provide a multi-stage `backend/Dockerfile` (build context: repo root) that produces a minimal production image for the registry server.

**Build stages:**

| Stage | Base | Purpose |
|-------|------|---------|
| `builder` | `node:20-alpine` | Install all workspace deps; compile TypeScript → `dist/` |
| `production` | `node:20-alpine` | Install production deps only; copy `dist/`; expose port 3000 |

**Key constraints applied in the image:**

- `node:20-alpine` base keeps the image slim (~170 MB final).
- `REGISTRY_TOKEN` has no default value — the container refuses to accept uploads until the operator supplies it at runtime via `-e REGISTRY_TOKEN=<value>` or a secrets manager.
- Skill data is stored under `/data/skills` and declared as a `VOLUME`, so it survives container restarts when mounted as a named volume.
- The server process runs as the built-in `node` user (UID 1000), not as root.
- A `.dockerignore` at the repo root excludes `cli/`, `tests/`, `specs/`, `.env`, and `node_modules/` from the build context, keeping context transfer fast and preventing accidental secret leakage.

**Build arguments:**

| Argument | Default | Description |
|----------|---------|-------------|
| `NODE_VERSION` | `20` | Node.js major version used as the Alpine base image tag |
| `NPM_REGISTRY` | _(empty)_ | Optional npm/pnpm registry mirror URL (e.g. `http://npm-registry.home`). When set, `pnpm config set registry <URL>` is run in both build stages before `pnpm install`. When omitted, the default registry (`https://registry.npmjs.org`) is used. |

**Build command (from repo root):**

```bash
docker build -f backend/Dockerfile -t skills-registry:latest .
```

**Build with a custom npm registry mirror:**

```bash
docker build \
  --build-arg NPM_REGISTRY=http://npm-registry.home \
  -f backend/Dockerfile \
  -t skills-registry:latest .
```

**Minimal run example:**

```bash
docker run -d \
  -e REGISTRY_TOKEN=<your-secret-token> \
  -p 3000:3000 \
  -v skills-data:/data/skills \
  --name skills-registry \
  skills-registry:latest
```

---

## Alternatives Considered

- **`Dockerfile` at repo root**: Places the file away from the package it serves. Rejected in favour of co-location (`backend/Dockerfile`) so it is discovered alongside `backend/package.json`.
- **`npm ci` instead of `pnpm install`**: The project is a pnpm workspace; switching to npm would require maintaining a separate lockfile. Rejected — corepack activates pnpm inside the builder stage without any extra tooling.
- **`pnpm deploy` pruned deployment**: `pnpm deploy` correctly isolates a package and its transitive deps into a stand-alone directory. Considered as a future optimisation; deferred because the current production stage already installs only `--prod` deps, yielding the same result with simpler build steps.
- **Distroless / scratch base**: Would further reduce attack surface but requires a more complex entrypoint setup (no shell). Deferred — `node:20-alpine` provides a sufficient security baseline for the current threat model.

---

## Consequences

- **Positive**: Team members can build and run the registry with a single `docker build` + `docker run` command.
- **Positive**: Image reproducibility is guaranteed — `pnpm install --frozen-lockfile` is enforced in both stages.
- **Positive**: No secrets baked into the image; `REGISTRY_TOKEN` must be injected at runtime.
- **Positive**: Non-root execution (`USER node`) reduces the blast radius of any vulnerability in the Express layer.
- **Positive**: Layer caching means repeated builds after only source changes skip the dependency install step.
- **Negative**: The build context is the monorepo root, so operators must run `docker build` from there (not from `backend/`). This is documented in the Quickstart and Configuration guides.
- **Negative**: `node:20-alpine` pulls in `musl libc`; if a native Node.js addon is ever added as a dependency, the Alpine base may require extra build packages. This can be mitigated by switching to `node:20-slim` (Debian-based) at that point.
