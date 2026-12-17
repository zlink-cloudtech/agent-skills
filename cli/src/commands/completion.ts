import type { Command } from "commander";
import { addOutputFormatOption, Output } from "../lib/output.js";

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

  local commands="download publish pack list show init config add sync installed unpublish update completion help"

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
          COMPREPLY=($(compgen -W "copilot claude roo costrict hermes dsh" -- "\${cur}"))
          return 0
          ;;
        --output)
          COMPREPLY=($(compgen -d -- "\${cur}"))
          compopt -o filenames 2>/dev/null
          return 0
          ;;
        --output-format)
          COMPREPLY=($(compgen -W "text json" -- "\${cur}"))
          return 0
          ;;
        *)
          if [[ "\${cur}" != -* ]]; then
            local skills
            skills=$( { _skillkit_list_skills; _skillkit_list_local_skills; } 2>/dev/null )
            COMPREPLY=($(compgen -W "\${skills}" -- "\${cur}"))
            return 0
          fi
          local opts=$(_filter_used_options "--agent --output --global --force --output-format")
          COMPREPLY=($(compgen -W "\${opts}" -- "\${cur}"))
          return 0
          ;;
      esac
      ;;
    publish)
      if [[ "\${cur}" == -* ]]; then
        local opts=$(_filter_used_options "--no-auth --output-format")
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
        --output-format)
          COMPREPLY=($(compgen -W "text json" -- "\${cur}"))
          return 0
          ;;
      esac
      if [[ "\${cur}" == -* ]]; then
        local opts=$(_filter_used_options "--out -o --output-format")
        COMPREPLY=($(compgen -W "\${opts}" -- "\${cur}"))
      else
        COMPREPLY=($(compgen -d -- "\${cur}"))
        compopt -o dirnames 2>/dev/null
      fi
      return 0
      ;;
    list)
      case "\${prev}" in
        --output-format)
          COMPREPLY=($(compgen -W "text json" -- "\${cur}"))
          return 0
          ;;
      esac
      COMPREPLY=($(compgen -W "--search --output-format" -- "\${cur}"))
      return 0
      ;;
    show)
      if [[ "\${cur}" != -* ]]; then
        local skills
        skills=$( { _skillkit_list_skills; _skillkit_list_local_skills; } 2>/dev/null )
        COMPREPLY=($(compgen -W "\${skills}" -- "\${cur}"))
        return 0
      fi
      case "\${prev}" in
        --output-format)
          COMPREPLY=($(compgen -W "text json" -- "\${cur}"))
          return 0
          ;;
      esac
      COMPREPLY=($(compgen -W "--output-format" -- "\${cur}"))
      return 0
      ;;
    init)
      if [[ "\${cur}" == -* ]]; then
        local opts=$(_filter_used_options "--force --output-format")
        COMPREPLY=($(compgen -W "\${opts}" -- "\${cur}"))
        return 0
      fi
      COMPREPLY=($(compgen -d -- "\${cur}"))
      compopt -o filenames 2>/dev/null
      return 0
      ;;
    config)
      if [[ "\${prev}" == "--output-format" ]]; then
        COMPREPLY=($(compgen -W "text json" -- "\${cur}"))
        return 0
      fi
      if [[ "\${cur}" == -* ]]; then
        COMPREPLY=($(compgen -W "--output-format" -- "\${cur}"))
        return 0
      fi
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
          COMPREPLY=($(compgen -W "copilot claude roo costrict hermes dsh" -- "\${cur}"))
          return 0
          ;;
        --config)
          COMPREPLY=($(compgen -f -- "\${cur}"))
          return 0
          ;;
        --output-format)
          COMPREPLY=($(compgen -W "text json" -- "\${cur}"))
          return 0
          ;;
        *)
          if [[ "\${cur}" != -* ]]; then
            local skills
            skills=$( { _skillkit_list_skills; _skillkit_list_local_skills; } 2>/dev/null )
            COMPREPLY=($(compgen -W "\${skills}" -- "\${cur}"))
            return 0
          fi
          local opts=$(_filter_used_options "--agent --config --output-format")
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
        --output-format)
          COMPREPLY=($(compgen -W "text json" -- "\${cur}"))
          return 0
          ;;
        *)
          if [[ "\${COMP_WORDS[1]}" == "sync" && "\${COMP_WORDS[2]}" == "init" ]]; then
            local opts=$(_filter_used_options "--force --output-format")
          else
            local opts=$(_filter_used_options "--config --force --output-format")
          fi
          COMPREPLY=($(compgen -W "\${opts}" -- "\${cur}"))
          return 0
          ;;
      esac
      ;;
    installed)
      case "\${prev}" in
        --agent)
          COMPREPLY=($(compgen -W "copilot claude roo costrict hermes dsh" -- "\${cur}"))
          return 0
          ;;
        --output)
          COMPREPLY=($(compgen -d -- "\${cur}"))
          compopt -o filenames 2>/dev/null
          return 0
          ;;
        --output-format)
          COMPREPLY=($(compgen -W "text json" -- "\${cur}"))
          return 0
          ;;
        *)
          local opts=$(_filter_used_options "--agent --output --global --output-format")
          COMPREPLY=($(compgen -W "\${opts}" -- "\${cur}"))
          return 0
          ;;
      esac
      ;;
    completion)
      case "\${prev}" in
        --output-format)
          COMPREPLY=($(compgen -W "text json" -- "\${cur}"))
          return 0
          ;;
      esac
      if [[ "\${cur}" == -* ]]; then
        COMPREPLY=($(compgen -W "--output-format" -- "\${cur}"))
      else
        COMPREPLY=($(compgen -W "bash zsh" -- "\${cur}"))
      fi
      return 0
      ;;
    unpublish)
      if [[ "\${cur}" != -* ]]; then
        local skills
        skills=$(_skillkit_list_skills 2>/dev/null)
        COMPREPLY=($(compgen -W "\${skills}" -- "\${cur}"))
        return 0
      fi
      case "\${prev}" in
        --output-format)
          COMPREPLY=($(compgen -W "text json" -- "\${cur}"))
          return 0
          ;;
      esac
      local opts=$(_filter_used_options "--force --output-format")
      COMPREPLY=($(compgen -W "\${opts}" -- "\${cur}"))
      return 0
      ;;
    update)
      case "\${prev}" in
        --agent)
          COMPREPLY=($(compgen -W "copilot claude roo costrict hermes dsh" -- "\${cur}"))
          return 0
          ;;
        --output)
          COMPREPLY=($(compgen -d -- "\${cur}"))
          compopt -o filenames 2>/dev/null
          return 0
          ;;
        --output-format)
          COMPREPLY=($(compgen -W "text json" -- "\${cur}"))
          return 0
          ;;
        *)
          local opts=$(_filter_used_options "--yes -y --check --agent --output --global --output-format")
          COMPREPLY=($(compgen -W "\${opts}" -- "\${cur}"))
          return 0
          ;;
      esac
      ;;
  esac
}

complete -F _skillkit_completion skillkit
`;
const ZSH_COMPLETION = `#compdef skillkit
# zsh completion for skillkit
# Install: skillkit completion zsh > "\${fpath[1]}/_skillkit"
# Or for the current session:
#   source <(skillkit completion zsh)
#   compdef _skillkit skillkit

_skillkit_registry_url() {
  local registry="$SKILLKIT_REGISTRY"
  if [[ -z "$registry" ]] && [[ -f ~/.skillkitrc.json ]]; then
    if command -v jq &>/dev/null; then
      registry=$(jq -r '.registry // empty' ~/.skillkitrc.json 2>/dev/null)
    elif command -v python3 &>/dev/null; then
      registry=$(python3 -c "import json; d=json.load(open('$HOME/.skillkitrc.json')); print(d.get('registry',''))" 2>/dev/null)
    fi
  fi
  if [[ -z "$registry" ]]; then
    registry="https://registry.skills.zlink.dev"
  fi
  print -r -- "$registry"
}

_skillkit_remote_refs() {
  local -a refs
  local registry
  registry=$(_skillkit_registry_url)
  if command -v jq &>/dev/null; then
    refs=(\${(f)"$(curl -sf "$registry/skills" 2>/dev/null | jq -r '.[].name' 2>/dev/null)"})
  elif command -v python3 &>/dev/null; then
    refs=(\${(f)"$(curl -sf "$registry/skills" 2>/dev/null | python3 -c "import json,sys; [print(s['name']) for s in json.load(sys.stdin)]" 2>/dev/null)"})
  fi
  (( \${#refs[@]} )) && compadd -a refs
}

_skillkit_local_refs() {
  local dir="./skills.local"
  [[ -d "$dir" ]] || return 0
  local -a refs
  refs=(\${(f)"$(command ls -1 "$dir" 2>/dev/null | sed 's|^|local:|')"})
  (( \${#refs[@]} )) && compadd -a refs
}

_skillkit_refs() {
  _skillkit_remote_refs
  _skillkit_local_refs
}

_skillkit() {
  local state

  _arguments '1: :->command' '*: :->args'

  case $state in
    command)
      local -a commands
      commands=(
        'download:Download and install a skill'
        'publish:Package and publish a skill to the registry'
        'pack:Package a skill directory into a .skill archive'
        'list:List available skills in the registry'
        'show:Show metadata and version list for a skill'
        'init:Scaffold a new skill directory with SKILL.md'
        'config:Manage CLI configuration'
        'add:Add a skill dependency to .skillkit.yaml'
        'sync:Install all skills declared in .skillkit.yaml'
        'installed:List locally installed skills'
        'unpublish:Remove a specific published skill version'
        'update:Update installed skills to their latest versions'
        'completion:Output shell completion script'
        'help:Display help for command'
      )
      _describe 'command' commands
      ;;
    args)
      case $words[2] in
        download)
          local -a specs
          specs=(
            '*:skill ref:_skillkit_refs'
            '--agent[target agent]:agent:(copilot claude roo costrict hermes dsh)'
            '--output[custom install path]:directory:_directories'
            '--global[install to global home-directory path]'
            '--force[overwrite existing installation]'
            '--output-format[output format]:format:(text json)'
          )
          _arguments "\${specs[@]}"
          ;;
        publish)
          local -a specs
          specs=(
            '--no-auth[skip auth token requirement for local development]'
            '--output-format[output format]:format:(text json)'
            '*:path:_files -/'
          )
          _arguments "\${specs[@]}"
          ;;
        pack)
          local -a specs
          specs=(
            '--out[write package to an explicit path]:file:_files'
            '-o[write package to an explicit path]:file:_files'
            '--output-format[output format]:format:(text json)'
            '*:directory:_directories'
          )
          _arguments "\${specs[@]}"
          ;;
        list)
          _arguments '--search[filter by name or tag]:term' '--output-format[output format]:format:(text json)'
          ;;
        show)
          _arguments '*:skill ref:_skillkit_refs' '--output-format[output format]:format:(text json)'
          ;;
        init)
          local -a specs
          specs=(
            '*:directory:_directories'
            '--force[overwrite existing SKILL.md without prompting]'
            '--output-format[output format]:format:(text json)'
          )
          _arguments "\${specs[@]}"
          ;;
        config)
          if [[ "$words[CURRENT]" == -* ]]; then
            _arguments '--output-format[output format]:format:(text json)'
          elif (( CURRENT == 3 )) && [[ "$words[3]" != -* ]]; then
            local -a subcommands
            subcommands=(
              'set-token:Save auth token to ~/.skillkitrc.json'
              'set-registry:Save custom registry URL'
              'set-release-token:Save GitHub Releases bearer token'
              'set-update-check:Enable or disable automatic update checks'
              'set-update-protocol:Set update-checker protocol'
              'set-update-cooldown:Enable or disable the update cooldown gate'
              'set-cooldown-threshold:Set the failure count before cooldown applies'
              'set-cooldown-duration:Set the cooldown duration in milliseconds'
              'reset-update-cooldown:Reset stored cooldown state'
              'show:Show config file location and contents'
            )
            _describe 'subcommand' subcommands
          elif (( CURRENT == 4 )); then
            case "$words[3]" in
              set-update-check|set-update-cooldown)
                _values 'value' true false
                ;;
              set-update-protocol)
                _values 'protocol' github-release npm-registry
                ;;
              set-token|set-registry|set-release-token|set-cooldown-threshold|set-cooldown-duration)
                _message 'value'
                ;;
            esac
          fi
          ;;
        add)
          local -a specs
          specs=(
            '*:skill ref:_skillkit_refs'
            '--agent[per-skill agent override]:agent:(copilot claude roo costrict hermes dsh)'
            '--config[path to the config file]:file:_files'
            '--output-format[output format]:format:(text json)'
          )
          _arguments "\${specs[@]}"
          ;;
        sync)
          if (( CURRENT == 3 )) && [[ "$words[3]" != -* ]]; then
            local -a subcommands
            subcommands=('init:Create a .skillkit.yaml template in the current directory')
            _describe 'subcommand' subcommands
          elif [[ "$words[3]" == "init" ]]; then
            _arguments '--force[overwrite existing file]' '--output-format[output format]:format:(text json)'
          else
            local -a specs
            specs=(
              '--config[path to the config file]:file:_files'
              '--force[overwrite existing skill installs]'
              '--output-format[output format]:format:(text json)'
            )
            _arguments "\${specs[@]}"
          fi
          ;;
        installed)
          local -a specs
          specs=(
            '--agent[target agent]:agent:(copilot claude roo costrict hermes dsh)'
            '--output[custom skills path]:directory:_directories'
            '--global[list globally installed skills]'
            '--output-format[output format]:format:(text json)'
          )
          _arguments "\${specs[@]}"
          ;;
        completion)
          if [[ "$words[CURRENT]" == -* ]]; then
            _arguments '--output-format[output format]:format:(text json)'
          else
            local -a shells
            shells=('bash:Bash completion script' 'zsh:Zsh completion script')
            _describe 'shell' shells
          fi
          ;;
        unpublish)
          local -a specs
          specs=(
            '*:skill ref:_skillkit_remote_refs'
            '--force[confirm unpublish]'
            '--output-format[output format]:format:(text json)'
          )
          _arguments "\${specs[@]}"
          ;;
        update)
          local -a specs
          specs=(
            '--yes[update every skill without prompting]'
            '-y[update every skill without prompting]'
            '--check[only report available updates]'
            '--agent[only scan one agent]:agent:(copilot claude roo costrict hermes dsh)'
            '--output[only scan a custom skills directory]:directory:_directories'
            '--global[only scan the global skills path]'
            '--output-format[output format]:format:(text json)'
          )
          _arguments "\${specs[@]}"
          ;;
      esac
      ;;
  esac
}

if [ "$funcstack[1]" = "_skillkit" ]; then
  _skillkit "$@"
fi
`;

/** skillkit completion [shell] */
export function registerCompletion(program: Command): void {
  const command = program
    .command("completion [shell]")
    .description("Output shell completion script");
  addOutputFormatOption(command);
  command.action((shell: string = "bash", _options: unknown, cmd: Command) => {
    const out = new Output(cmd, "completion");
    switch (shell.toLowerCase()) {
      case "bash":
        if (out.isJson) {
          out.emit({ shell: "bash", script: BASH_COMPLETION });
        } else {
          process.stdout.write(BASH_COMPLETION);
        }
        break;
      case "zsh":
        if (out.isJson) {
          out.emit({ shell: "zsh", script: ZSH_COMPLETION });
        } else {
          process.stdout.write(ZSH_COMPLETION);
        }
        break;
      default:
        out.fail(`Error: unsupported shell '${shell}'. Supported shells: bash, zsh\n`, {
          code: "unsupported_shell",
        });
    }
  });
}
