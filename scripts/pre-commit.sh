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
echo "▶ [1/2] Lint (tsc --noEmit)..."
pnpm lint
echo ""

# ── 2. Version consistency ────────────────────────────────────────────────────
echo "▶ [2/2] Version consistency check..."
bash scripts/check-versions.sh
echo ""

echo "✓ Pre-commit checks passed."
echo "  (Build + integration tests run on push via pre-push hook or CI)"
