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

# Write PowerShell profile with skillkit completions
mkdir -p ~/.config/powershell
cat > ~/.config/powershell/Microsoft.PowerShell_profile.ps1 << 'PSEOF'
# Load skillkit completions
# Out-String is required to join the [string[]] output of the external command
# into a single [string] so that Invoke-Expression executes the full script block.
try { Invoke-Expression ((& skillkit completion powershell 2>$null) | Out-String) } catch {}
PSEOF

# Resolve installed version (best-effort)
VERSION=$(skillkit --version 2>/dev/null | head -1 || echo "unknown")
KUBECTL_VER=$(command -v kubectl > /dev/null 2>&1 && kubectl version --client --output=yaml 2>/dev/null | grep 'gitVersion' | head -1 | awk '{print $2}' || echo "n/a (default mode)")
HELM_VER=$(command -v helm > /dev/null 2>&1 && helm version --short 2>/dev/null || echo "n/a (default mode)")

cat <<EOF

=== skillkit sandbox (${SANDBOX_MODE:-docker}) ===
  version  : ${VERSION}
  registry : http://localhost:${SANDBOX_PORT:-3000}
  token    : sandbox-dev-token
  kubectl  : ${KUBECTL_VER}
  helm     : ${HELM_VER}
  workdir  : /workspace

  skillkit list                         list seeded skills
  skillkit download <name>              install a skill to ./
  skillkit installed                    show installed skills
  skillkit upload /fixtures/mock-skill  test skill upload
  skillkit <TAB><TAB>                   test completion
  ls skills/                            browse publishable skills
  ls skills.local/                      browse project-local skills
  pwsh                                  enter PowerShell (completions auto-loaded)
EOF

# kind-mode specific hints (only shown when running in --kind mode)
if [[ "${SANDBOX_MODE:-}" == *kind* ]]; then
  echo "  kubectl get pods  ← list cluster pods"
  echo "  helm list         ← show installed Helm releases"
  echo ""
  echo "  Registry mirrors: sandbox/certs.d/ is mounted into kind nodes."
  echo "  Add hosts.toml files there to configure mirrors (no restart needed)."
fi

cat <<EOF

  Type 'exit' to quit and stop the local registry.
=======================================

EOF

exec bash -i
