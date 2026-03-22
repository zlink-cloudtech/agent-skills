#!/bin/bash
# Push all skills to registry

cd "$(dirname "$0")/.." || exit 1
exec node scripts/push-skills.js "$@"
