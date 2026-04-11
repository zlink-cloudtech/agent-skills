# Shell Completion

## Contents

- Design
- Registration
- Bash Script Template
- Zsh Script Template
- Fish Script Template
- Sync Rule

## Design

- **Embedded scripts**: bash / zsh / fish as string constants in `completion.ts`
- **Command**: `mytool completion [bash|zsh|fish]` — output to stdout
- **Dynamic completion**: supports fetching options from API

## Registration

```typescript
const BASH_SCRIPT = `...`;
const ZSH_SCRIPT = `...`;
const FISH_SCRIPT = `...`;

export function registerCompletion(program: Command): void {
  program
    .command("completion [shell]")
    .description("Output shell completion script")
    .action((shell?: string) => {
      const scripts: Record<string, string> = {
        bash: BASH_SCRIPT, zsh: ZSH_SCRIPT, fish: FISH_SCRIPT,
      };
      const target = shell ?? "bash";
      if (scripts[target]) process.stdout.write(scripts[target]);
      else { process.stderr.write(`Unsupported shell: ${target}\n`); process.exitCode = 1; }
    });
}
```

## Bash Script Template

```bash
_mytool_completion() {
  local cur prev command
  _init_completion || return

  # Top-level completion
  if [[ $COMP_CWORD -eq 1 ]]; then
    COMPREPLY=($(compgen -W "download list show upload init config sync add installed completion" -- "${cur}"))
    return
  fi

  command="${COMP_WORDS[1]}"

  # Filter out already-used options
  _filter_used_options() {
    local opts="$1"; shift
    local used=("$@")
    for u in "${used[@]}"; do
      opts="${opts//$u/}"
    done
    echo "$opts"
  }

  case "${command}" in
    download)
      case "${prev}" in
        --agent) COMPREPLY=($(compgen -W "copilot claude roo" -- "${cur}")) ;;
        --output) COMPREPLY=($(compgen -d -- "${cur}")) ;;
        *) local opts=$(_filter_used_options "--agent --output --force" "${COMP_WORDS[@]:2}")
           COMPREPLY=($(compgen -W "${opts}" -- "${cur}")) ;;
      esac ;;
    config)
      if [[ $COMP_CWORD -eq 2 ]]; then
        COMPREPLY=($(compgen -W "set-token set-registry set-release-token set-update-check set-update-protocol show" -- "${cur}"))
      fi ;;
    completion)
      COMPREPLY=($(compgen -W "bash zsh fish" -- "${cur}")) ;;
  esac
}
complete -F _mytool_completion mytool
```

## Zsh Script Template

```zsh
#compdef mytool
_mytool() {
  local -a commands=(
    'download:Download and install'
    'list:List available items'
    'show:Show item details'
    'upload:Upload a package'
    'config:Manage configuration'
    'completion:Output shell completion'
  )
  _arguments -C '1:command:->command' '*::args:->args'
  case $state in
    command) _describe 'commands' commands ;;
    args)
      case $words[1] in
        download) _arguments \
          '--agent[Target agent]:agent:(copilot claude roo)' \
          '--output[Output directory]:dir:_directories' \
          '--force[Overwrite existing]' ;;
        config) _arguments '1:subcommand:(set-token set-registry show)' ;;
        completion) _arguments '1:shell:(bash zsh fish)' ;;
      esac ;;
  esac
}
_mytool
```

## Fish Script Template

```fish
# Top-level commands
function __mytool_no_subcommand
  set -l cmd (commandline -opc)
  test (count $cmd) -eq 1
end

complete -c mytool -n __mytool_no_subcommand -a "download list show upload config completion" -f

# download options
complete -c mytool -n "__fish_seen_subcommand_from download" -l agent -a "copilot claude roo" -f
complete -c mytool -n "__fish_seen_subcommand_from download; not __fish_option_seen --force" -l force -f
complete -c mytool -n "__fish_seen_subcommand_from download" -l output -r -F

# completion shells
complete -c mytool -n "__fish_seen_subcommand_from completion" -a "bash zsh fish" -f
```

## Sync Rule

When a CLI command or option is **added, removed, or renamed**, update all three
shell scripts in the same commit:

| Change | bash | zsh | fish |
|--------|------|-----|------|
| New subcommand | Add to `commands` list | Add to `_describe` | Add `complete -a` line |
| New option | Add to `case` block | Add to `_arguments` | Add `complete -l` line |
| Removed command/option | Remove from all blocks | Remove from all blocks | Remove all related lines |

**Agent instruction file**: This sync rule must also appear in your `AGENTS.md` or `CLAUDE.md`
so that AI agents know to keep the completion scripts in sync. If you scaffolded the project
with `scripts/scaffold.sh --with-completion`, the rule was auto-injected. Otherwise, copy the
completion sync rule template from [tier4-agents-md.md](tier4-agents-md.md) into your agent
instruction file manually.
