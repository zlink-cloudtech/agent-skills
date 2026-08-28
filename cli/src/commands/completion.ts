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
      COMPREPLY=($(compgen -W "bash zsh fish powershell" -- "\${cur}"))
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

const ZSH_COMPLETION = `#compdef skillkit
# zsh completion for skillkit
# Usage: skillkit completion zsh > "\${fpath[1]}/_skillkit"

_skillkit_complete_ref() {
  local registry="\${SKILLKIT_REGISTRY:-}"
  if [[ -z "$registry" ]] && [[ -f ~/.skillkitrc.json ]]; then
    if command -v jq &>/dev/null; then
      registry=$(jq -r '.registry // empty' ~/.skillkitrc.json 2>/dev/null)
    elif command -v python3 &>/dev/null; then
      registry=$(python3 -c "import json; d=json.load(open('$HOME/.skillkitrc.json')); print(d.get('registry',''))" 2>/dev/null)
    fi
  fi
  [[ -z "$registry" ]] && registry="https://registry.skills.zlink.dev"
  local -a skills
  if command -v jq &>/dev/null; then
    skills=(\${(f)"$(curl -sf "$registry/skills" 2>/dev/null | jq -r '.[].name' 2>/dev/null)"})
  elif command -v python3 &>/dev/null; then
    skills=(\${(f)"$(curl -sf "$registry/skills" 2>/dev/null | python3 -c "import json,sys; [print(s['name']) for s in json.load(sys.stdin)]" 2>/dev/null)"})
  fi
  [[ \${#skills[@]} -gt 0 ]] && compadd -a skills
}

_skillkit_complete_local_ref() {
  local dir="./skills.local"
  if [[ -d "$dir" ]]; then
    local -a local_skills
    local_skills=(\${(f)"$(command ls -1 "$dir" 2>/dev/null | sed 's|^|local:|')"})
    [[ \${#local_skills[@]} -gt 0 ]] && compadd -a local_skills
  fi
}

_skillkit_complete_all_refs() {
  _skillkit_complete_ref
  _skillkit_complete_local_ref
}

_skillkit() {
  local state

  _arguments \\
    '1: :->command' \\
    '*: :->args'

  case $state in
    command)
      local commands=(
        'download:Download and install a skill'
        'publish:Package and publish a skill directory or package'
        'pack:Package a skill directory into a .skill archive'
        'list:List available skills in the registry'
        'show:Show skill versions and metadata'
        'init:Scaffold a new skill project'
        'config:Manage CLI configuration'
        'add:Add a skill dependency to .skillkit.yaml'
        'sync:Batch install skills from .skillkit.yaml'
        'installed:List locally installed skills'
        'unpublish:Remove a specific published skill version'
        'completion:Output shell completion script'
        'help:Display help for command'
      )
      _describe 'command' commands
      ;;
    args)
      case $words[2] in
        download)
          _arguments \\
            '*:skill ref:_skillkit_complete_all_refs' \\
            '--agent[target agent]:agent:(copilot claude roo costrict)' \\
            '--output[custom install path]:directory:_directories' \\
            '--global[install to global home-directory path]' \\
            '--force[overwrite existing installation]'
          ;;
        publish)
          _arguments \
            '--no-auth[skip auth token requirement for local development]' \
            '*:path:_files -/'
          ;;
        pack)
          _arguments \
            '--out[write package to an explicit path]:file:_files' \
            '-o[write package to an explicit path]:file:_files' \
            '*:directory:_directories'
          ;;
        init)
          _arguments \\
            '*:directory:_directories' \\
            '--force[overwrite existing SKILL.md without prompting]'
          ;;
        list)
          _arguments '--search[filter by name or tag]:term'
          ;;
        show)
          _arguments '*:skill ref:_skillkit_complete_all_refs'
          ;;
        config)
          if [[ \${#words} -eq 3 ]]; then
            local subcommands=('set-token:Save auth token' 'set-registry:Save registry URL' 'set-release-token:Save GitHub Releases bearer token' 'set-update-check:Enable or disable automatic update checks' 'set-update-protocol:Set update-checker protocol' 'set-update-cooldown:Enable or disable the update cooldown gate' 'set-cooldown-threshold:Set the failure count before cooldown applies' 'set-cooldown-duration:Set the cooldown duration in milliseconds' 'reset-update-cooldown:Reset stored cooldown state' 'show:Show config file location and contents')
            _describe 'subcommand' subcommands
          elif [[ \${words[2]} == 'set-update-check' ]]; then
            _arguments '*:value:(true false)'
          elif [[ \${words[2]} == 'set-update-cooldown' ]]; then
            _arguments '*:value:(true false)'
          elif [[ \${words[2]} == 'set-update-protocol' ]]; then
            _arguments '*:protocol:(github-release npm-registry)'
          fi
          ;;
        add)
          _arguments \\
            '*:skill ref:_skillkit_complete_all_refs' \\
            '--agent[per-skill agent override]:agent:(copilot claude roo costrict hermes)' \\
            '--config[path to config file]:file:_files'
          ;;
        sync)
          _arguments \\
            '--config[path to .skillkit.yaml]:file:_files' \\
            '--force[overwrite existing installations]'
          ;;
        installed)
          _arguments \\
            '--agent[target agent]:agent:(copilot claude roo costrict)' \\
            '--output[custom skills path]:directory:_directories' \\
            '--global[list globally installed skills]'
          ;;
        completion)
          local shells=('bash:Bash completion script' 'zsh:Zsh completion script' 'fish:Fish completion script' 'powershell:PowerShell completion script')
          _describe 'shell' shells
          ;;
        unpublish)
          _arguments \\
            '*:skill ref:_skillkit_complete_ref' \\
            '--force[confirm unpublish]'
          ;;
      esac
      ;;
  esac
}

_skillkit "$@"
`;

const FISH_COMPLETION = `# fish completion for skillkit
# Usage: skillkit completion fish > ~/.config/fish/completions/skillkit.fish

set -l commands download publish pack list show init config add sync installed unpublish completion help

function __skillkit_download_skills
  set -l registry ""
  if set -q SKILLKIT_REGISTRY
    set registry $SKILLKIT_REGISTRY
  else if test -f ~/.skillkitrc.json; and command -v jq > /dev/null 2>&1
    set registry (jq -r '.registry // empty' ~/.skillkitrc.json 2>/dev/null)
  end
  test -z "$registry"; and set registry "https://registry.skills.zlink.dev"
  if command -v jq > /dev/null 2>&1
    curl -sf "$registry/skills" 2>/dev/null | jq -r '.[].name' 2>/dev/null
  else if command -v python3 > /dev/null 2>&1
    curl -sf "$registry/skills" 2>/dev/null | python3 -c "import json,sys; [print(s['name']) for s in json.load(sys.stdin)]" 2>/dev/null
  end
end

function __skillkit_local_skills
  if test -d ./skills.local
    for dir in ./skills.local/*/
      echo "local:"(basename $dir)
    end
  end
end

function __skillkit_all_refs
  __skillkit_download_skills
  __skillkit_local_skills
end

# disable file completion for the main command
complete -c skillkit -f

# top-level commands
complete -c skillkit -n "not __fish_seen_subcommand_from $commands" -a download   -d "Download and install a skill"
complete -c skillkit -n "not __fish_seen_subcommand_from $commands" -a publish    -d "Package and publish a skill directory or package"
complete -c skillkit -n "not __fish_seen_subcommand_from $commands" -a pack       -d "Package a skill directory into a .skill archive"
complete -c skillkit -n "not __fish_seen_subcommand_from $commands" -a list       -d "List available skills in the registry"
complete -c skillkit -n "not __fish_seen_subcommand_from $commands" -a show       -d "Show skill versions and metadata"
complete -c skillkit -n "not __fish_seen_subcommand_from $commands" -a init       -d "Scaffold a new skill project"
complete -c skillkit -n "not __fish_seen_subcommand_from $commands" -a config     -d "Manage CLI configuration"
complete -c skillkit -n "not __fish_seen_subcommand_from $commands" -a add        -d "Add a skill dependency to .skillkit.yaml"
complete -c skillkit -n "not __fish_seen_subcommand_from $commands" -a sync       -d "Batch install skills from .skillkit.yaml"
complete -c skillkit -n "not __fish_seen_subcommand_from $commands" -a installed  -d "List locally installed skills"
complete -c skillkit -n "not __fish_seen_subcommand_from $commands" -a unpublish  -d "Remove a specific published skill version"
complete -c skillkit -n "not __fish_seen_subcommand_from $commands" -a completion -d "Output shell completion script"
complete -c skillkit -n "not __fish_seen_subcommand_from $commands" -a help       -d "Display help for command"

# download: complete skill ref (registry + local) when current token does not start with '-'
complete -c skillkit -n "__fish_seen_subcommand_from download; and not string match -q -- '-*' (commandline -ct)" -a "(__skillkit_all_refs)" -d "Skill ref" -f

# show: complete skill ref (registry + local) when current token does not start with '-'
complete -c skillkit -n "__fish_seen_subcommand_from show; and not string match -q -- '-*' (commandline -ct)" -a "(__skillkit_all_refs)" -d "Skill ref" -f

# add: complete skill ref (registry + local) when current token does not start with '-'
complete -c skillkit -n "__fish_seen_subcommand_from add; and not string match -q -- '-*' (commandline -ct)" -a "(__skillkit_all_refs)" -d "Skill ref" -f

# add options (with deduplication)
complete -c skillkit -n "__fish_seen_subcommand_from add; and not __fish_option_seen --agent"   -l agent  -d "Per-skill agent override" -a "copilot claude roo costrict hermes"
complete -c skillkit -n "__fish_seen_subcommand_from add; and not __fish_option_seen --config"  -l config -d "Path to config file" -F

# download options (with deduplication)
complete -c skillkit -n "__fish_seen_subcommand_from download; and not __fish_option_seen --agent"   -l agent  -d "Target agent" -a "copilot claude roo costrict hermes"
complete -c skillkit -n "__fish_seen_subcommand_from download; and not __fish_option_seen --output"  -l output -d "Custom install path" -F
complete -c skillkit -n "__fish_seen_subcommand_from download; and not __fish_option_seen --global"  -l global -d "Install to global home-directory path"
complete -c skillkit -n "__fish_seen_subcommand_from download; and not __fish_option_seen --force"   -l force  -d "Overwrite existing installation"

# publish options and file/directory inputs
complete -c skillkit -n "__fish_seen_subcommand_from publish; and not __fish_option_seen --no-auth" -l no-auth -d "Skip auth token requirement for local development"
complete -c skillkit -n "__fish_seen_subcommand_from publish; and not string match -q -- '-*' (commandline -ct)" -a "(__fish_complete_path)" -f

# pack options
complete -c skillkit -n "__fish_seen_subcommand_from pack; and not __fish_option_seen --out" -l out -d "Write package to an explicit path" -F
complete -c skillkit -n "__fish_seen_subcommand_from pack" -s o -d "Write package to an explicit path" -F
complete -c skillkit -n "__fish_seen_subcommand_from pack; and not string match -q -- '-*' (commandline -ct)" -a "(__fish_complete_directories)" -f

# list options
complete -c skillkit -n "__fish_seen_subcommand_from list" -l search -d "Filter by name or tag"

# init options
complete -c skillkit -n "__fish_seen_subcommand_from init; and not __fish_option_seen --force" -l force -d "Overwrite existing SKILL.md without prompting"

# unpublish: complete skill ref and --force option
complete -c skillkit -n "__fish_seen_subcommand_from unpublish; and not string match -q -- '-*' (commandline -ct)" -a "(__skillkit_download_skills)" -d "Skill ref" -f
complete -c skillkit -n "__fish_seen_subcommand_from unpublish; and not __fish_option_seen --force" -l force -d "Confirm unpublish"

# sync options (with deduplication)
complete -c skillkit -n "__fish_seen_subcommand_from sync" -a init   -d "Create .skillkit.yaml template"
complete -c skillkit -n "__fish_seen_subcommand_from sync; and not __fish_option_seen --config"  -l config -d "Path to .skillkit.yaml" -F
complete -c skillkit -n "__fish_seen_subcommand_from sync; and not __fish_option_seen --force"   -l force  -d "Overwrite existing installations"

# config subcommands
complete -c skillkit -n "__fish_seen_subcommand_from config; and not __fish_seen_subcommand_from set-token set-registry set-release-token set-update-check set-update-protocol set-update-cooldown set-cooldown-threshold set-cooldown-duration reset-update-cooldown show" -a set-token              -d "Save auth token"
complete -c skillkit -n "__fish_seen_subcommand_from config; and not __fish_seen_subcommand_from set-token set-registry set-release-token set-update-check set-update-protocol set-update-cooldown set-cooldown-threshold set-cooldown-duration reset-update-cooldown show" -a set-registry           -d "Save registry URL"
complete -c skillkit -n "__fish_seen_subcommand_from config; and not __fish_seen_subcommand_from set-token set-registry set-release-token set-update-check set-update-protocol set-update-cooldown set-cooldown-threshold set-cooldown-duration reset-update-cooldown show" -a set-release-token      -d "Save GitHub Releases bearer token"
complete -c skillkit -n "__fish_seen_subcommand_from config; and not __fish_seen_subcommand_from set-token set-registry set-release-token set-update-check set-update-protocol set-update-cooldown set-cooldown-threshold set-cooldown-duration reset-update-cooldown show" -a set-update-check       -d "Enable or disable automatic update checks"
complete -c skillkit -n "__fish_seen_subcommand_from config; and not __fish_seen_subcommand_from set-token set-registry set-release-token set-update-check set-update-protocol set-update-cooldown set-cooldown-threshold set-cooldown-duration reset-update-cooldown show" -a set-update-protocol    -d "Set update-checker protocol"
complete -c skillkit -n "__fish_seen_subcommand_from config; and not __fish_seen_subcommand_from set-token set-registry set-release-token set-update-check set-update-protocol set-update-cooldown set-cooldown-threshold set-cooldown-duration reset-update-cooldown show" -a set-update-cooldown    -d "Enable or disable the update cooldown gate"
complete -c skillkit -n "__fish_seen_subcommand_from config; and not __fish_seen_subcommand_from set-token set-registry set-release-token set-update-check set-update-protocol set-update-cooldown set-cooldown-threshold set-cooldown-duration reset-update-cooldown show" -a set-cooldown-threshold -d "Set the failure count before cooldown applies"
complete -c skillkit -n "__fish_seen_subcommand_from config; and not __fish_seen_subcommand_from set-token set-registry set-release-token set-update-check set-update-protocol set-update-cooldown set-cooldown-threshold set-cooldown-duration reset-update-cooldown show" -a set-cooldown-duration  -d "Set the cooldown duration in milliseconds"
complete -c skillkit -n "__fish_seen_subcommand_from config; and not __fish_seen_subcommand_from set-token set-registry set-release-token set-update-check set-update-protocol set-update-cooldown set-cooldown-threshold set-cooldown-duration reset-update-cooldown show" -a reset-update-cooldown  -d "Reset stored cooldown state"
complete -c skillkit -n "__fish_seen_subcommand_from config; and not __fish_seen_subcommand_from set-token set-registry set-release-token set-update-check set-update-protocol set-update-cooldown set-cooldown-threshold set-cooldown-duration reset-update-cooldown show" -a show                   -d "Show config file location and contents"
# config set-update-check argument
complete -c skillkit -n "__fish_seen_subcommand_from config; and __fish_seen_subcommand_from set-update-check" -a "true false" -d "Enable or disable update checks"
# config set-update-cooldown argument
complete -c skillkit -n "__fish_seen_subcommand_from config; and __fish_seen_subcommand_from set-update-cooldown" -a "true false" -d "Enable or disable update cooldown"
# config set-update-protocol argument
complete -c skillkit -n "__fish_seen_subcommand_from config; and __fish_seen_subcommand_from set-update-protocol" -a "github-release npm-registry" -d "Update-checker protocol"

# installed options (with deduplication)
complete -c skillkit -n "__fish_seen_subcommand_from installed; and not __fish_option_seen --agent"   -l agent  -d "Target agent" -a "copilot claude roo costrict hermes"
complete -c skillkit -n "__fish_seen_subcommand_from installed; and not __fish_option_seen --output"  -l output -d "Custom skills path" -F
complete -c skillkit -n "__fish_seen_subcommand_from installed; and not __fish_option_seen --global"  -l global -d "List globally installed skills"

# completion shells
complete -c skillkit -n "__fish_seen_subcommand_from completion" -a "bash zsh fish powershell"
`;

const POWERSHELL_COMPLETION = `# powershell completion for skillkit
# Usage: Invoke-Expression (& skillkit completion powershell | Out-String)
#   or add to your PowerShell profile for persistent completion:
#        skillkit completion powershell >> $PROFILE

Register-ArgumentCompleter -Native -CommandName skillkit -ScriptBlock {
  param($wordToComplete, $commandAst, $cursorPosition)

  function Get-SkillkitRegistry {
    if ($env:SKILLKIT_REGISTRY) { return $env:SKILLKIT_REGISTRY }
    $rc = Join-Path $HOME '.skillkitrc.json'
    if (Test-Path $rc) {
      try {
        $cfg = Get-Content $rc -Raw | ConvertFrom-Json
        if ($cfg.registry) { return $cfg.registry }
      } catch {}
    }
    return 'https://registry.skills.zlink.dev'
  }

  function Get-SkillkitRefs {
    try {
      $registry = Get-SkillkitRegistry
      $skills = Invoke-RestMethod -Uri "$registry/skills" -ErrorAction Stop
      $skills | ForEach-Object { $_.name }
    } catch {}
  }

  function Get-LocalSkillkitRefs {
    if (Test-Path './skills.local' -PathType Container) {
      Get-ChildItem './skills.local' -Directory | ForEach-Object { "local:$($_.Name)" }
    }
  }

  function Test-FlagUsed($flag) {
    $commandAst.CommandElements | Where-Object { $_.ToString() -eq $flag } | Select-Object -First 1
  }

  function New-Completion($text, $tooltip) {
    [System.Management.Automation.CompletionResult]::new($text, $text, 'ParameterValue', $tooltip)
  }

  $elements = $commandAst.CommandElements
  $nElements = $elements.Count
  $subcommand = if ($nElements -gt 1) { $elements[1].ToString() } else { '' }
  $prevToken = if ($wordToComplete -and $nElements -ge 2) {
    $elements[$nElements - 2].ToString()
  } elseif (-not $wordToComplete -and $nElements -ge 1) {
    $elements[$nElements - 1].ToString()
  } else { '' }

  # top-level command completion
  if ($nElements -le 2 -and $subcommand -eq $wordToComplete) {
    $commands = @(
      @{ name = 'download';   help = 'Download and install a skill' }
      @{ name = 'publish';    help = 'Package and publish a skill directory or package' }
      @{ name = 'pack';       help = 'Package a skill directory into a .skill archive' }
      @{ name = 'list';       help = 'List available skills in the registry' }
      @{ name = 'show';       help = 'Show skill versions and metadata' }
      @{ name = 'init';       help = 'Scaffold a new skill project' }
      @{ name = 'config';     help = 'Manage CLI configuration' }
      @{ name = 'add';        help = 'Add a skill dependency to .skillkit.yaml' }
      @{ name = 'sync';       help = 'Batch install skills from .skillkit.yaml' }
      @{ name = 'installed';  help = 'List locally installed skills' }
      @{ name = 'unpublish';  help = 'Remove a specific published skill version' }
      @{ name = 'completion'; help = 'Output shell completion script' }
      @{ name = 'help';       help = 'Display help for command' }
    )
    $commands | Where-Object { $_.name -like "$wordToComplete*" } | ForEach-Object {
      New-Completion $_.name $_.help
    }
    return
  }

  $agentValues = @('copilot', 'claude', 'roo', 'costrict', 'hermes')

  switch ($subcommand) {
    'download' {
      if ($prevToken -eq '--agent') {
        $agentValues | Where-Object { $_ -like "$wordToComplete*" } | ForEach-Object { New-Completion $_ 'Agent' }
        return
      }
      if ($prevToken -eq '--output') {
        Get-ChildItem -Directory | Where-Object { $_.Name -like "$wordToComplete*" } | ForEach-Object { New-Completion $_.Name 'Directory' }
        return
      }
      if (-not $wordToComplete.StartsWith('-')) {
        @(Get-SkillkitRefs) + @(Get-LocalSkillkitRefs) | Where-Object { $_ -like "$wordToComplete*" } | ForEach-Object { New-Completion $_ 'Skill ref' }
        return
      }
      $opts = @('--agent', '--output', '--global', '--force') | Where-Object { -not (Test-FlagUsed $_) }
      $opts | Where-Object { $_ -like "$wordToComplete*" } | ForEach-Object { New-Completion $_ $_ }
    }
    'publish' {
      if ('--no-auth' -like "$wordToComplete*" -and -not (Test-FlagUsed '--no-auth')) {
        New-Completion '--no-auth' 'Skip auth token requirement for local development'
      }
      if (-not $wordToComplete.StartsWith('-')) {
        Get-ChildItem | Where-Object { $_.Name -like "$wordToComplete*" } | ForEach-Object {
          $kind = if ($_.PSIsContainer) { 'Directory' } else { 'File' }
          New-Completion $_.Name $kind
        }
      }
    }
    'pack' {
      if ($prevToken -eq '--out' -or $prevToken -eq '-o') {
        Get-ChildItem | Where-Object { $_.Name -like "$wordToComplete*" } | ForEach-Object { New-Completion $_.Name 'File' }
        return
      }
      if (-not (Test-FlagUsed '--out') -and '--out' -like "$wordToComplete*") {
        New-Completion '--out' 'Write package to an explicit path'
      }
      if ('-o' -like "$wordToComplete*") {
        New-Completion '-o' 'Write package to an explicit path'
      }
      if (-not $wordToComplete.StartsWith('-')) {
        Get-ChildItem -Directory | Where-Object { $_.Name -like "$wordToComplete*" } | ForEach-Object { New-Completion $_.Name 'Directory' }
      }
    }
    'list' {
      if (-not (Test-FlagUsed '--search') -and '--search' -like "$wordToComplete*") {
        New-Completion '--search' 'Filter by name or tag'
      }
    }
    'show' {
      if (-not $wordToComplete.StartsWith('-')) {
        @(Get-SkillkitRefs) + @(Get-LocalSkillkitRefs) | Where-Object { $_ -like "$wordToComplete*" } | ForEach-Object { New-Completion $_ 'Skill ref' }
      }
    }
    'init' {
      Get-ChildItem -Directory | Where-Object { $_.Name -like "$wordToComplete*" } | ForEach-Object { New-Completion $_.Name 'Directory' }
    }
    'config' {
      $configSub = if ($nElements -gt 2) { $elements[2].ToString() } else { '' }
      if ($prevToken -eq 'config' -or $configSub -eq $wordToComplete) {
        $configSubcmds = @(
          @{ name = 'set-token';           help = 'Save auth token' }
          @{ name = 'set-registry';        help = 'Save registry URL' }
          @{ name = 'set-release-token';   help = 'Save GitHub Releases bearer token' }
          @{ name = 'set-update-check';    help = 'Enable or disable automatic update checks' }
          @{ name = 'set-update-protocol'; help = 'Set update-checker protocol' }
          @{ name = 'set-update-cooldown'; help = 'Enable or disable the update cooldown gate' }
          @{ name = 'set-cooldown-threshold'; help = 'Set the failure count before cooldown applies' }
          @{ name = 'set-cooldown-duration'; help = 'Set the cooldown duration in milliseconds' }
          @{ name = 'reset-update-cooldown'; help = 'Reset stored cooldown state' }
          @{ name = 'show';                help = 'Show config file location and contents' }
        )
        $configSubcmds | Where-Object { $_.name -like "$wordToComplete*" } | ForEach-Object {
          New-Completion $_.name $_.help
        }
        return
      }
      switch ($configSub) {
        'set-update-check' {
          @('true', 'false') | Where-Object { $_ -like "$wordToComplete*" } | ForEach-Object { New-Completion $_ $_ }
        }
        'set-update-cooldown' {
          @('true', 'false') | Where-Object { $_ -like "$wordToComplete*" } | ForEach-Object { New-Completion $_ $_ }
        }
        'set-update-protocol' {
          @('github-release', 'npm-registry') | Where-Object { $_ -like "$wordToComplete*" } | ForEach-Object { New-Completion $_ $_ }
        }
      }
    }
    'add' {
      if ($prevToken -eq '--agent') {
        $agentValues | Where-Object { $_ -like "$wordToComplete*" } | ForEach-Object { New-Completion $_ 'Agent' }
        return
      }
      if ($prevToken -eq '--config') {
        Get-ChildItem -File | Where-Object { $_.Name -like "$wordToComplete*" } | ForEach-Object { New-Completion $_.Name 'File' }
        return
      }
      if (-not $wordToComplete.StartsWith('-')) {
        @(Get-SkillkitRefs) + @(Get-LocalSkillkitRefs) | Where-Object { $_ -like "$wordToComplete*" } | ForEach-Object { New-Completion $_ 'Skill ref' }
        return
      }
      $opts = @('--agent', '--config') | Where-Object { -not (Test-FlagUsed $_) }
      $opts | Where-Object { $_ -like "$wordToComplete*" } | ForEach-Object { New-Completion $_ $_ }
    }
    'sync' {
      $syncSub = if ($nElements -gt 2) { $elements[2].ToString() } else { '' }
      if ($syncSub -ne 'init' -and -not $wordToComplete.StartsWith('-')) {
        if ('init' -like "$wordToComplete*") { New-Completion 'init' 'Create .skillkit.yaml template' }
      }
      if ($prevToken -eq '--config') {
        Get-ChildItem -File | Where-Object { $_.Name -like "$wordToComplete*" } | ForEach-Object { New-Completion $_.Name 'File' }
        return
      }
      $opts = @('--config', '--force') | Where-Object { -not (Test-FlagUsed $_) }
      $opts | Where-Object { $_ -like "$wordToComplete*" } | ForEach-Object { New-Completion $_ $_ }
    }
    'installed' {
      if ($prevToken -eq '--agent') {
        $agentValues | Where-Object { $_ -like "$wordToComplete*" } | ForEach-Object { New-Completion $_ 'Agent' }
        return
      }
      if ($prevToken -eq '--output') {
        Get-ChildItem -Directory | Where-Object { $_.Name -like "$wordToComplete*" } | ForEach-Object { New-Completion $_.Name 'Directory' }
        return
      }
      $opts = @('--agent', '--output', '--global') | Where-Object { -not (Test-FlagUsed $_) }
      $opts | Where-Object { $_ -like "$wordToComplete*" } | ForEach-Object { New-Completion $_ $_ }
    }
    'completion' {
      @('bash', 'zsh', 'fish', 'powershell') | Where-Object { $_ -like "$wordToComplete*" } | ForEach-Object { New-Completion $_ $_ }
    }
    'unpublish' {
      if (-not $wordToComplete.StartsWith('-')) {
        @(Get-SkillkitRefs) | Where-Object { $_ -like "$wordToComplete*" } | ForEach-Object { New-Completion $_ 'Skill ref' }
        return
      }
      $opts = @('--force') | Where-Object { -not (Test-FlagUsed $_) }
      $opts | Where-Object { $_ -like "$wordToComplete*" } | ForEach-Object { New-Completion $_ $_ }
    }
  }
}
`;

/** skillkit completion [bash|zsh|fish|powershell] */
export function registerCompletion(program: Command): void {
  program
    .command("completion [shell]")
    .description("Output shell completion script (bash | zsh | fish | powershell)")
    .action((shell: string = "bash") => {
      switch (shell.toLowerCase()) {
        case "bash":
          process.stdout.write(BASH_COMPLETION);
          break;
        case "zsh":
          process.stdout.write(ZSH_COMPLETION);
          break;
        case "fish":
          process.stdout.write(FISH_COMPLETION);
          break;
        case "powershell":
          process.stdout.write(POWERSHELL_COMPLETION);
          break;
        default:
          process.stderr.write(
            `Error: unsupported shell '${shell}'. Supported shells: bash, zsh, fish, powershell\n`,
          );
          process.exitCode = 1;
      }
    });
}
