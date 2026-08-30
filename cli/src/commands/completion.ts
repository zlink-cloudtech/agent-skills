import type { Command } from "commander";

const BASH_COMPLETION = `# bash completion for skillkit
# Usage: source <(skillkit completion bash)
#   or:  skillkit completion bash > /etc/bash_completion.d/skillkit

_skillkit_completion() {
  local cur prev words cword
  # _init_completion is provided by the bash-completion package.
  # The fallback block handles systems where bash-completion is not installed.
  _init_completion 2>/dev/null || {
    COMPREPLY=()
    cur="\${COMP_WORDS[COMP_CWORD]}"
    prev="\${COMP_WORDS[COMP_CWORD-1]}"
  }

  local commands="download publish pack list show init config add sync installed unpublish completion help"

  # top-level command completion
  if [[ \${COMP_CWORD} -eq 1 ]]; then
    COMPREPLY=($(compgen -W "\${commands}" -- "\${cur}"))
    return 0
  fi

  local command="\${COMP_WORDS[1]}"

  # Helper function to filter out already-used options
  _filter_used_options() {
    local available_opts="$1"
    local used_opts=()
    local i
    
    # Collect all used options from COMP_WORDS
    for ((i = 2; i < COMP_CWORD; i++)); do
      if [[ "\${COMP_WORDS[i]}" == --* ]]; then
        used_opts+=("\${COMP_WORDS[i]}")
      fi
    done
    
    # Filter out used options
    local result=""
    for opt in \${available_opts}; do
      local is_used=0
      for used_opt in "\${used_opts[@]}"; do
        if [[ "\${opt}" == "\${used_opt}" ]]; then
          is_used=1
          break
        fi
      done
      if [[ \${is_used} -eq 0 ]]; then
        result+=" \${opt}"
      fi
    done
    
    echo "\${result# }"
  }

  _skillkit_registry_url() {
    local url="\${SKILLKIT_REGISTRY:-}"
    if [[ -z "\${url}" ]] && [[ -f "\${HOME}/.skillkitrc.json" ]]; then
      if command -v jq &>/dev/null; then
        url=$(jq -r '.registry // empty' "\${HOME}/.skillkitrc.json" 2>/dev/null)
      elif command -v python3 &>/dev/null; then
        url=$(python3 -c "import json; d=json.load(open('\${HOME}/.skillkitrc.json')); print(d.get('registry',''))" 2>/dev/null)
      fi
    fi
    echo "\${url:-https://registry.skills.zlink.dev}"
  }

  _skillkit_list_skills() {
    local registry
    registry=$(_skillkit_registry_url)
    if command -v jq &>/dev/null; then
      curl -sf "\${registry}/skills" 2>/dev/null | jq -r '.[].name' 2>/dev/null
    elif command -v python3 &>/dev/null; then
      curl -sf "\${registry}/skills" 2>/dev/null | python3 -c "import json,sys; [print(s['name']) for s in json.load(sys.stdin)]" 2>/dev/null
    fi
  }

  _skillkit_list_local_skills() {
    local dir="./skills.local"
    if [[ -d "\${dir}" ]]; then
      local name
      for name in "\${dir}"/*/; do
        [[ -d "\${name}" ]] || continue
        name="\${name%/}"
        name="\${name##*/}"
        echo "local:\${name}"
      done
    fi
  }

  case "\${command}" in
    download)
      case "\${prev}" in
        --agent)
          COMPREPLY=($(compgen -W "copilot claude roo costrict hermes" -- "\${cur}"))
          return 0
          ;;
        --output)
          COMPREPLY=($(compgen -d -- "\${cur}"))
          compopt -o filenames 2>/dev/null
          return 0
          ;;
        *)
          if [[ "\${cur}" != -* ]]; then
            local skills
            skills=$( { _skillkit_list_skills; _skillkit_list_local_skills; } 2>/dev/null )
            COMPREPLY=($(compgen -W "\${skills}" -- "\${cur}"))
            return 0
          fi
          local opts=$(_filter_used_options "--agent --output --global --force")
          COMPREPLY=($(compgen -W "\${opts}" -- "\${cur}"))
          return 0
          ;;
      esac
      ;;
    publish)
      if [[ "\${cur}" == -* ]]; then
        local opts=$(_filter_used_options "--no-auth")
        COMPREPLY=($(compgen -W "\${opts}" -- "\${cur}"))
      else
        COMPREPLY=($(compgen -f -d -- "\${cur}"))
        compopt -o filenames 2>/dev/null
      fi
      return 0
      ;;
    pack)
      case "\${prev}" in
        --out|-o)
          COMPREPLY=($(compgen -f -- "\${cur}"))
          compopt -o filenames 2>/dev/null
          return 0
          ;;
      esac
      if [[ "\${cur}" == -* ]]; then
        local opts=$(_filter_used_options "--out -o")
        COMPREPLY=($(compgen -W "\${opts}" -- "\${cur}"))
      else
        COMPREPLY=($(compgen -d -- "\${cur}"))
        compopt -o dirnames 2>/dev/null
      fi
      return 0
      ;;
    list)
      COMPREPLY=($(compgen -W "--search" -- "\${cur}"))
      return 0
      ;;
    show)
      if [[ "\${cur}" != -* ]]; then
        local skills
        skills=$( { _skillkit_list_skills; _skillkit_list_local_skills; } 2>/dev/null )
        COMPREPLY=($(compgen -W "\${skills}" -- "\${cur}"))
        return 0
      fi
      ;;
    init)
      if [[ "\${cur}" == -* ]]; then
        local opts=$(_filter_used_options "--force")
        COMPREPLY=($(compgen -W "\${opts}" -- "\${cur}"))
        return 0
      fi
      COMPREPLY=($(compgen -d -- "\${cur}"))
      compopt -o filenames 2>/dev/null
      return 0
      ;;
    config)
      if [[ \${COMP_CWORD} -eq 2 ]]; then
        COMPREPLY=($(compgen -W "set-token set-registry set-release-token set-update-check set-update-protocol set-update-cooldown set-cooldown-threshold set-cooldown-duration reset-update-cooldown show" -- "\${cur}"))
        return 0
      fi
      case "\${prev}" in
        set-update-check)
          COMPREPLY=($(compgen -W "true false" -- "\${cur}"))
          return 0
          ;;
        set-update-cooldown)
          COMPREPLY=($(compgen -W "true false" -- "\${cur}"))
          return 0
          ;;
        set-update-protocol)
          COMPREPLY=($(compgen -W "github-release npm-registry" -- "\${cur}"))
          return 0
          ;;
      esac
      ;;
    add)
      case "\${prev}" in
        --agent)
          COMPREPLY=($(compgen -W "copilot claude roo costrict hermes" -- "\${cur}"))
          return 0
          ;;
        --config)
          COMPREPLY=($(compgen -f -- "\${cur}"))
          return 0
          ;;
        *)
          if [[ "\${cur}" != -* ]]; then
            local skills
            skills=$( { _skillkit_list_skills; _skillkit_list_local_skills; } 2>/dev/null )
            COMPREPLY=($(compgen -W "\${skills}" -- "\${cur}"))
            return 0
          fi
          local opts=$(_filter_used_options "--agent --config")
          COMPREPLY=($(compgen -W "\${opts}" -- "\${cur}"))
          return 0
          ;;
      esac
      ;;
    sync)
      if [[ \${COMP_CWORD} -eq 2 && "\${cur}" != -* ]]; then
        COMPREPLY=($(compgen -W "init" -- "\${cur}"))
        [[ \${#COMPREPLY[@]} -gt 0 ]] && return 0
      fi
      case "\${prev}" in
        --config)
          COMPREPLY=($(compgen -f -- "\${cur}"))
          return 0
          ;;
        *)
          local opts=$(_filter_used_options "--config --force")
          COMPREPLY=($(compgen -W "\${opts}" -- "\${cur}"))
          return 0
          ;;
      esac
      ;;
    installed)
      case "\${prev}" in
        --agent)
          COMPREPLY=($(compgen -W "copilot claude roo costrict hermes" -- "\${cur}"))
          return 0
          ;;
        --output)
          COMPREPLY=($(compgen -d -- "\${cur}"))
          compopt -o filenames 2>/dev/null
          return 0
          ;;
        *)
          local opts=$(_filter_used_options "--agent --output --global")
          COMPREPLY=($(compgen -W "\${opts}" -- "\${cur}"))
          return 0
          ;;
      esac
      ;;
    completion)
      COMPREPLY=($(compgen -W "bash" -- "\${cur}"))
      return 0
      ;;
    unpublish)
      if [[ "\${cur}" != -* ]]; then
        local skills
        skills=$(_skillkit_list_skills 2>/dev/null)
        COMPREPLY=($(compgen -W "\${skills}" -- "\${cur}"))
        return 0
      fi
      local opts=$(_filter_used_options "--force")
      COMPREPLY=($(compgen -W "\${opts}" -- "\${cur}"))
      return 0
      ;;
  esac
}

complete -F _skillkit_completion skillkit
`;
/** skillkit completion [bash] */
export function registerCompletion(program: Command): void {
  program
    .command("completion [shell]")
    .description("Output bash completion script")
    .action((shell: string = "bash") => {
      switch (shell.toLowerCase()) {
        case "bash":
          process.stdout.write(BASH_COMPLETION);
          break;
        default:
          process.stderr.write(
            `Error: unsupported shell '${shell}'. Supported shells: bash\n`,
          );
          process.exitCode = 1;
      }
    });
}
