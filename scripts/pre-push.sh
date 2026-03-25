#!/usr/bin/env bash
# pre-push.sh — Pre-push hook: build and integration tests.
#
# Runs the slower checks (build + full integration test suite) before pushing,
# giving a final local safety net before CI picks up the changes.
#
# Install as a git hook via:
#   scripts/setup-hooks.sh
#
# Or manually:
#   cp scripts/pre-push.sh .git/hooks/pre-push && chmod +x .git/hooks/pre-push
#
# Skip for a specific push:
#   git push --no-verify

set -euo pipefail

REPO_ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$REPO_ROOT"

echo "╔══════════════════════════════════════════════════╗"
echo "║           Pre-push checks                        ║"
echo "╚══════════════════════════════════════════════════╝"
echo ""

# ── 1. Build ──────────────────────────────────────────────────────────────────
echo "▶ [1/2] Build..."
pnpm build
echo ""

# ── 2. Integration tests ──────────────────────────────────────────────────────
echo "▶ [2/2] Integration tests..."
pnpm test
echo ""

echo "✓ Pre-push checks passed."
