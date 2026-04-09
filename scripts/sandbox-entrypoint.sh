#!/usr/bin/env bash
# Runs inside the sandbox Docker container.
# Sets up bash completion, prints a welcome banner, and drops into an interactive shell.

# Write ~/.bashrc for the interactive bash session
cat > ~/.bashrc << 'RCEOF'
# Load bash-completion package (provides _init_completion for skillkit completion script)
source /usr/share/bash-completion/bash_completion 2>/dev/null || true

# Load skillkit completions
eval "$(skillkit completion bash)" 2>/dev/null || true

# Sandbox prompt
export PS1='\[\e[32m\][sandbox]\[\e[0m\] \w \$ '
RCEOF

# Resolve installed version (best-effort)
VERSION=$(skillkit --version 2>/dev/null | head -1 || echo "unknown")

cat <<EOF

=== skillkit sandbox (${SANDBOX_MODE:-docker}) ===
  version  : ${VERSION}
  registry : http://localhost:${SANDBOX_PORT:-3000}
  token    : sandbox-dev-token
  workdir  : /workspace

  skillkit list                         list seeded skills
  skillkit download <name>              install a skill to ./
  skillkit installed                    show installed skills
  skillkit upload /fixtures/mock-skill  test skill upload
  skillkit <TAB><TAB>                   test completion
  ls skills.local/                      browse project-local skills

  Type 'exit' to quit and stop the local registry.
=======================================

EOF

exec bash -i
