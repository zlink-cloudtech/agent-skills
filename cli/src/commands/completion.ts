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

  local commands="download upload list show init config sync installed completion help"

  # top-level command completion
  if [[ \${COMP_CWORD} -eq 1 ]]; then
    COMPREPLY=(\$(compgen -W "\${commands}" -- "\${cur}"))
    return 0
  fi

  local command="\${COMP_WORDS[1]}"

  case "\${command}" in
    download)
      case "\${prev}" in
        --agent)
          COMPREPLY=(\$(compgen -W "copilot claude roo" -- "\${cur}"))
          return 0
          ;;
        --output)
          COMPREPLY=(\$(compgen -d -- "\${cur}"))
          return 0
          ;;
        *)
          COMPREPLY=(\$(compgen -W "--agent --output --force" -- "\${cur}"))
          return 0
          ;;
      esac
      ;;
    upload)
      COMPREPLY=(\$(compgen -d -- "\${cur}"))
      return 0
      ;;
    list)
      COMPREPLY=(\$(compgen -W "--search" -- "\${cur}"))
      return 0
      ;;
    show)
      return 0
      ;;
    init)
      COMPREPLY=(\$(compgen -d -- "\${cur}"))
      return 0
      ;;
    config)
      if [[ \${COMP_CWORD} -eq 2 ]]; then
        COMPREPLY=(\$(compgen -W "set-token set-registry" -- "\${cur}"))
        return 0
      fi
      ;;
    sync)
      if [[ \${COMP_CWORD} -eq 2 && "\${cur}" != -* ]]; then
        COMPREPLY=(\$(compgen -W "init" -- "\${cur}"))
        [[ \${#COMPREPLY[@]} -gt 0 ]] && return 0
      fi
      case "\${prev}" in
        --config)
          COMPREPLY=(\$(compgen -f -- "\${cur}"))
          return 0
          ;;
        *)
          COMPREPLY=(\$(compgen -W "--config --force" -- "\${cur}"))
          return 0
          ;;
      esac
      ;;
    installed)
      case "\${prev}" in
        --agent)
          COMPREPLY=(\$(compgen -W "copilot claude roo" -- "\${cur}"))
          return 0
          ;;
        --output)
          COMPREPLY=(\$(compgen -d -- "\${cur}"))
          return 0
          ;;
        *)
          COMPREPLY=(\$(compgen -W "--agent --output" -- "\${cur}"))
          return 0
          ;;
      esac
      ;;
    completion)
      COMPREPLY=(\$(compgen -W "bash zsh fish" -- "\${cur}"))
      return 0
      ;;
  esac
}

complete -F _skillkit_completion skillkit
`;

const ZSH_COMPLETION = `#compdef skillkit
# zsh completion for skillkit
# Usage: skillkit completion zsh > "\${fpath[1]}/_skillkit"

_skillkit() {
  local state

  _arguments \\
    '1: :->command' \\
    '*: :->args'

  case \$state in
    command)
      local commands=(
        'download:Download and install a skill'
        'upload:Package and publish a skill'
        'list:List available skills in the registry'
        'show:Show skill versions and metadata'
        'init:Scaffold a new skill project'
        'config:Manage CLI configuration'
        'sync:Batch install skills from .skillkit.yaml'
        'installed:List locally installed skills'
        'completion:Output shell completion script'
        'help:Display help for command'
      )
      _describe 'command' commands
      ;;
    args)
      case \$words[2] in
        download)
          _arguments \\
            '--agent[target agent]:agent:(copilot claude roo)' \\
            '--output[custom install path]:directory:_directories' \\
            '--force[overwrite existing installation]'
          ;;
        upload|init)
          _arguments '*:directory:_directories'
          ;;
        list)
          _arguments '--search[filter by name or tag]:term'
          ;;
        config)
          local subcommands=('set-token:Save auth token' 'set-registry:Save registry URL')
          _describe 'subcommand' subcommands
          ;;
        sync)
          _arguments \\
            '--config[path to .skillkit.yaml]:file:_files' \\
            '--force[overwrite existing installations]'
          ;;
        installed)
          _arguments \\
            '--agent[target agent]:agent:(copilot claude roo)' \\
            '--output[custom skills path]:directory:_directories'
          ;;
        completion)
          local shells=('bash:Bash completion script' 'zsh:Zsh completion script' 'fish:Fish completion script')
          _describe 'shell' shells
          ;;
      esac
      ;;
  esac
}

_skillkit "\$@"
`;

const FISH_COMPLETION = `# fish completion for skillkit
# Usage: skillkit completion fish > ~/.config/fish/completions/skillkit.fish

set -l commands download upload list show init config sync installed completion help

# disable file completion for the main command
complete -c skillkit -f

# top-level commands
complete -c skillkit -n "not __fish_seen_subcommand_from \$commands" -a download   -d "Download and install a skill"
complete -c skillkit -n "not __fish_seen_subcommand_from \$commands" -a upload     -d "Package and publish a skill"
complete -c skillkit -n "not __fish_seen_subcommand_from \$commands" -a list       -d "List available skills in the registry"
complete -c skillkit -n "not __fish_seen_subcommand_from \$commands" -a show       -d "Show skill versions and metadata"
complete -c skillkit -n "not __fish_seen_subcommand_from \$commands" -a init       -d "Scaffold a new skill project"
complete -c skillkit -n "not __fish_seen_subcommand_from \$commands" -a config     -d "Manage CLI configuration"
complete -c skillkit -n "not __fish_seen_subcommand_from \$commands" -a sync       -d "Batch install skills from .skillkit.yaml"
complete -c skillkit -n "not __fish_seen_subcommand_from \$commands" -a installed  -d "List locally installed skills"
complete -c skillkit -n "not __fish_seen_subcommand_from \$commands" -a completion -d "Output shell completion script"
complete -c skillkit -n "not __fish_seen_subcommand_from \$commands" -a help       -d "Display help for command"

# download options
complete -c skillkit -n "__fish_seen_subcommand_from download" -l agent  -d "Target agent" -a "copilot claude roo"
complete -c skillkit -n "__fish_seen_subcommand_from download" -l output -d "Custom install path" -F
complete -c skillkit -n "__fish_seen_subcommand_from download" -l force  -d "Overwrite existing installation"

# list options
complete -c skillkit -n "__fish_seen_subcommand_from list" -l search -d "Filter by name or tag"

# sync options
complete -c skillkit -n "__fish_seen_subcommand_from sync" -a init   -d "Create .skillkit.yaml template"
complete -c skillkit -n "__fish_seen_subcommand_from sync" -l config -d "Path to .skillkit.yaml" -F
complete -c skillkit -n "__fish_seen_subcommand_from sync" -l force  -d "Overwrite existing installations"

# config subcommands
complete -c skillkit -n "__fish_seen_subcommand_from config" -a set-token    -d "Save auth token"
complete -c skillkit -n "__fish_seen_subcommand_from config" -a set-registry -d "Save registry URL"

# installed options
complete -c skillkit -n "__fish_seen_subcommand_from installed" -l agent  -d "Target agent" -a "copilot claude roo"
complete -c skillkit -n "__fish_seen_subcommand_from installed" -l output -d "Custom skills path" -F

# completion shells
complete -c skillkit -n "__fish_seen_subcommand_from completion" -a "bash zsh fish"
`;

/** skillkit completion [bash|zsh|fish] */
export function registerCompletion(program: Command): void {
  program
    .command("completion [shell]")
    .description("Output shell completion script (bash | zsh | fish)")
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
        default:
          process.stderr.write(
            `Error: unsupported shell '${shell}'. Supported shells: bash, zsh, fish\n`,
          );
          process.exitCode = 1;
      }
    });
}
