# ---- Stage 1: Build ----
# Full workspace install + TypeScript compilation
ARG NODE_VERSION=20
# Optional: set a custom npm/pnpm registry mirror (e.g. http://npm-registry.home).
# If empty, the default registry (https://registry.npmjs.org) is used.
ARG NPM_REGISTRY
FROM node:${NODE_VERSION}-alpine AS builder

# Re-declare build-time ARGs that are used inside this stage
ARG NPM_REGISTRY

WORKDIR /workspace

# Enable pnpm via corepack (avoids a separate npm install step)
RUN corepack enable

# Configure custom npm/pnpm registry if NPM_REGISTRY build-arg was supplied.
# COREPACK_NPM_REGISTRY tells corepack to fetch the pnpm binary itself from the
# custom registry, avoiding a failed lookup to registry.npmjs.org on air-gapped builds.
RUN if [ -n "${NPM_REGISTRY}" ]; then COREPACK_NPM_REGISTRY="${NPM_REGISTRY}" pnpm config set registry "${NPM_REGISTRY}"; fi

# Copy workspace manifests first to maximise layer cache hits.
# A change to source files will NOT invalidate the install layer.
COPY package.json pnpm-workspace.yaml pnpm-lock.yaml ./
COPY backend/package.json ./backend/

# Install ALL workspace dependencies (devDependencies required for tsc)
RUN pnpm install --frozen-lockfile

# Copy shared TypeScript config + backend source
COPY tsconfig.base.json ./
COPY backend/tsconfig.json ./backend/
COPY backend/src/ ./backend/src/

# Compile TypeScript → backend/dist/
RUN pnpm --filter @zlink-cloudtech/skills-registry build

# ---- Stage 2: Production ----
# Lean image with only production dependencies and compiled output
FROM node:${NODE_VERSION}-alpine AS production

# Re-declare build-time ARGs that are used inside this stage
ARG NPM_REGISTRY

WORKDIR /app

RUN corepack enable

# Configure custom npm/pnpm registry if NPM_REGISTRY build-arg was supplied
RUN if [ -n "${NPM_REGISTRY}" ]; then COREPACK_NPM_REGISTRY="${NPM_REGISTRY}" pnpm config set registry "${NPM_REGISTRY}"; fi

# Copy workspace manifests so pnpm can resolve production deps
COPY package.json pnpm-workspace.yaml pnpm-lock.yaml ./
COPY backend/package.json ./backend/

# Install production-only dependencies (no TypeScript compiler, no test tools)
RUN pnpm install --frozen-lockfile --prod

# Copy compiled output from the build stage
COPY --from=builder /workspace/backend/dist ./backend/dist

# Create persistent storage directory and hand it to the 'node' user
RUN mkdir -p /data/skills && chown node:node /data/skills

# ------------------------------------------------------------
# Runtime configuration (all overridable at `docker run -e`)
# ------------------------------------------------------------
ENV NODE_ENV=production \
    SKILLREG_PORT=3000 \
    SKILLREG_STORAGE_DIR=/data/skills
# SKILLREG_TOKEN has no default — it MUST be supplied at runtime.

EXPOSE 3000

# Run as the built-in non-root user for reduced attack surface
USER node

WORKDIR /app/backend

# Mount /data/skills as a named volume to persist skill data across restarts:
#   docker run -v skills-data:/data/skills ...
VOLUME ["/data/skills"]

CMD ["node", "dist/index.js"]
