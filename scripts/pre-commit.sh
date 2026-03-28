#!/usr/bin/env bash
# pre-commit.sh — Pre-commit hook: fast local checks (lint + version consistency).
#
# Intentionally lightweight (~6s) so every commit stays responsive.
# Build and integration tests run in:
#   - pre-push hook (required): scripts/pre-push.sh
#   - CI: GitHub Actions (always enforced)
#
# Run directly for manual validation, or install as a git hook via:
#   scripts/setup-hooks.sh

set -euo pipefail

REPO_ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$REPO_ROOT"

echo "╔══════════════════════════════════════════════════╗"
echo "║           Pre-commit checks                      ║"
echo "╚══════════════════════════════════════════════════╝"
echo ""

# ── 1. Lint (TypeScript type-check) ───────────────────────────────────────────
echo "▶ [1/4] Lint (tsc --noEmit)..."
pnpm lint
echo ""

# ── 2. ESLint ─────────────────────────────────────────────────────────────────
echo "▶ [2/4] ESLint..."
pnpm lint:eslint
echo ""

# ── 3. Prettier ───────────────────────────────────────────────────────────────
echo "▶ [3/5] Prettier format check..."
pnpm lint:prettier
echo ""

# ── 4. Markdown lint ──────────────────────────────────────────────────────────
echo "▶ [4/5] Markdown lint..."
pnpm lint:md
echo ""

# ── 5. Version consistency ────────────────────────────────────────────────────
echo "▶ [5/5] Version consistency check..."
bash scripts/check-versions.sh
echo ""

echo "✓ Pre-commit checks passed."
echo "  (Build + integration tests run on push via pre-push hook or CI)"
