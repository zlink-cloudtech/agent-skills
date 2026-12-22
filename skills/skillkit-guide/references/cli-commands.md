# Skillkit CLI — Full Command Reference

## Global options

Every command accepts these options, both before and after the command name
(`skillkit --output-format json list` and `skillkit list --output-format json`):

| Flag | Description |
|------|-------------|
| `--output-format <format>` | `text` (default) or `json` |

### JSON output (`--output-format json`)

Use JSON output to drive `skillkit` from scripts. In JSON mode:

- **stdout carries exactly one JSON document.** Progress lines, notices and warnings move to
  stderr, so `skillkit ... --output-format json | jq` always works.
- **Exit codes do not change.** A failed command still exits non-zero.
- **Prompts never run.** `download` uses `copilot` as the agent and project-local scope unless
  `--agent`, `--global` or `--output` is passed; `download` without a ref is an error.
- **Confirmation prompts fail instead of hanging.** `init` on an existing `SKILL.md` needs
  `--force`; `publish` refuses a `draft: true` skill (set `draft: false` first).
- **Interactive pickers fail instead of hanging.** `update` needs `--yes` (apply everything) or
  `--check` (list only); it never guesses which skills to overwrite.
- **Secrets are redacted.** `config show` prints `"<redacted>"` for token-like fields.

Success document:

```json
{
  "success": true,
  "command": "list",
  "data": { "skills": [], "registryError": false }
}
```

Error document (also carries partial `data` when the command got that far):

```json
{
  "success": false,
  "command": "download",
  "error": { "message": "Skill \"a/b\" not found in registry.", "code": "not_found" },
  "data": { "...": "optional partial result" }
}
```

`data` by command:

| Command | `data` fields |
|---------|---------------|
| `list` | `skills[]` (`name`, `version`, `source`, `draft`, `downloads`, `localPath`), `registryError` |
| `show` | `ref`, `local`, `registry` (`name`, `ref`, `author`, `description`, `homepage`, `tags`, `license`, `publishedAt`, `downloads`, `versions[]`, `skillMdPreview`) |
| `installed` | `skillsBase`, `agent`, `output`, `global`, `skills[]` (`name`, `ref`, `version`, `installedAt`, `source`, `localPath`, `missing`), `missingLocal[]` |
| `update` | `registry`, `locations[]`, `checked`, `updates[]` (`name`, `ref`, `currentVersion`, `latestVersion`), `checkFailures[]` (`ref`, `reason`), `applied[]` (`name`, `ref`, `from`, `to`, `path`), `failed[]` (`name`, `ref`, `error`), `cancelled` |
| `download` | `requested`, `ref`, `name`, `version`, `path`, `source`, `agent`, `global`, `installed`, `alreadyInstalled` |
| `add` | `ref`, `config`, `configFileCreated`, `action`, `agent`, `installed` |
| `sync` | `config`, `installed[]`, `failed[]`, `summary` |
| `pack` | `path`, `name`, `namespace`, `version`, `sizeBytes` |
| `publish` | `input`, `package` (`null` when a generated temporary package was removed), `packageCreated`, `draftPromoted`, `name`, `version`, `sha256` |
| `unpublish` | `ref`, `author`, `name`, `version`, `unpublished` |
| `init` | `path`, `skillMd`, `created`, `overwritten` |
| `config set-*` | `configPath`, `key`, `value` (secrets are `"<redacted>"`) |
| `config reset-update-cooldown` | `cachePath`, `reset` |
| `config show` | `configPath`, `exists`, `config`, `parseError` |
| `completion` | `shell`, `script` |

Common `error.code` values include `not_found`, `version_not_found`, `interactive_not_supported`,
`config_exists`, `file_exists`, `sync_failed`, `install_failed`, `invalid_value`, `invalid_ref`,
`invalid_agent`, `no_token`, `confirmation_required`, `draft_confirmation_required`,
`registry_unavailable` and `update_failed`.

```bash
# Machine-readable listing
skillkit list --output-format json | jq -r '.data.skills[].name'

# Install and read the resolved version
skillkit download anthropics/mcp-builder --agent claude --output-format json \
  | jq -r '.data.version'
```

---

## `skillkit download <ref> [options]`

Download and install a skill from the registry or from `skills.local/`.

**Arguments:**
- `<ref>` — `<author>/<name>`, `<author>/<name>@<version>`, `<name>` (local-only lookup), or `file:///path/to/skill`

**Options:**

| Flag | Description |
|------|-------------|
| `--agent <name>` | Target agent: `copilot` (default), `claude`, `roo`, `hermes`, `dsh` |
| `--output <path>` | Custom install directory (overrides `--agent`) |
| `--force` | Overwrite existing installation |
| `--registry <url>` | Override registry URL for this command |

**Local skill resolution:** When `<ref>` matches a directory name in `skills.local/`, the skill is installed from the local filesystem — no registry request is made. Local skills take priority over registry skills when names conflict; the CLI prints `Using local version of "<name>" from skills.local/<name>`.

**Examples:**
```bash
skillkit download anthropics/mcp-builder
skillkit download anthropics/mcp-builder@1.0.0 --agent claude
skillkit download anthropics/mcp-builder --output /workspace/.skills/

# Install a project-local skill (resolved from skills.local/my-tool/)
skillkit download my-tool
skillkit download my-tool --agent claude --force

# Install from a local skill directory
skillkit download file:///path/to/my-skill --agent copilot
```

---

## `skillkit list [options]`

List skills available in the registry and in `skills.local/`.

**Options:**

| Flag | Description |
|------|-------------|
| `--search <query>` | Filter by name or tag (includes local skills) |
| `--registry <url>` | Override registry URL |

**Local skill display:** Skills found in `skills.local/` are merged with registry results, sorted before registry skills, and tagged with a `[local]` badge in the SOURCE column. Draft local skills (`draft: true` in `SKILL.md` frontmatter) also show a `[draft]` annotation. If the registry is unreachable, local skills are shown and a warning is printed to stderr (exit 0).

**Example:**
```bash
skillkit list --search mcp
```

---

## `skillkit show <ref>`

Display all versions and metadata for a skill. For local skills, shows `SKILL.md` frontmatter metadata, a `Location:` line, and a `[local]` label.

**Arguments:**
- `<ref>` — `<author>/<name>` or `<name>` (for local-only skills)

**Behavior:** If  the name exists both locally and in the registry, the local section is shown first (`[local]`), followed by the registry version list (`[registry]`).

**Example:**
```bash
skillkit show anthropics/mcp-builder
skillkit show my-tool    # local skill lookup
```

---

## `skillkit pack <dir> [options]`

Package a skill directory into a `.skill` archive without uploading it.

**Arguments:**
- `<dir>` — path to the skill project directory containing `SKILL.md`

**Options:**

| Flag | Description |
|------|-------------|
| `-o, --out <path>` | Write the package to an explicit output path |

**Example:**
```bash
skillkit pack ./my-skill
skillkit pack ./my-skill --out ./dist/my-skill.skill
```

---

## `skillkit upload <path>`

Package and publish a skill to the registry.

**Arguments:**
- `<path>` — either a skill project directory containing `SKILL.md`, a `.skill` package, or a legacy `.tgz` package

**Options:**

| Flag | Description |
|------|-------------|
| `--no-auth` | Skip auth token requirement for local development only |

**Notes:**
- If the input is a directory, the CLI prints `Packing skill...`, builds a `.skill` package, and then uploads it.
- If the input is an existing `.skill` or `.tgz` file, the CLI uploads it directly.
- If `SKILL.md` frontmatter has `draft: true`, the CLI prompts for confirmation before uploading a directory.
- Requires a valid auth token (set via `skillkit config set-token` or `SKILLKIT_TOKEN`).

**Example:**
```bash
skillkit upload ./my-skill
skillkit upload ./dist/my-skill.skill
```

---

## `skillkit delete <ref> --force`

Delete a specific published skill version from the registry. Requires the same auth token as upload.

**Arguments:**
- `<ref>` — skill ref in the format `<author>/<name>@<version>` (version is required)

**Options:**

| Flag | Description |
|------|-------------|
| `--force` | Required confirmation flag; without it the command exits with an error |

**Notes:**
- `<ref>` must include `@version` (e.g. `anthropics/mcp-builder@1.2.0`); omitting the version is an error.
- Without `--force`: prints a warning and exits with code 1. No deletion occurs.
- With `--force`: calls `DELETE /skills/:author/:name/:version` and prints `✓ Deleted ...` on success.
- Requires a configured token (`SKILLKIT_TOKEN` env var or `skillkit config set-token`).

**Example:**
```bash
skillkit delete anthropics/mcp-builder@1.2.0 --force
```

---

## `skillkit init <dir>`

Scaffold a new skill project by creating a `SKILL.md` template in the target directory.

**Arguments:**
- `<dir>` — directory to initialize (will be created if it doesn't exist)

**Options:**

| Flag | Description |
|------|-------------|
| `--force` | Overwrite an existing `SKILL.md` without prompting |

If `SKILL.md` already exists in the target directory, the CLI will prompt for confirmation before overwriting (default: no). Pass `--force` to skip the prompt.

**Example:**
```bash
skillkit init ./my-new-skill
skillkit init ./my-existing-skill --force
```

---

## `skillkit config show`

Display the config file path and its current contents.

```bash
skillkit config show
```

**Output example:**
```
Config file: /home/alice/.skillkitrc.json
{
  "token": "ghp_...",
  "registry": "https://registry.skills.zlink.dev",
  "checkUpdates": true
}
```

If the config file does not exist yet, the path is still printed with a `(no config file found)` message.

---

## `skillkit config set-token <token>`

Persist an auth token to `~/.skillkitrc.json`.

```bash
skillkit config set-token ghp_xxxxxxxxxxxxx
```

---

## `skillkit config set-registry <url>`

Persist a registry URL to `~/.skillkitrc.json`.

```bash
skillkit config set-registry https://registry.skills.zlink.dev
```

---

## `skillkit add <ref> [options]`

Add or update a skill dependency in `.skillkit.yaml`. If the skill already exists (same `<author>/<name>` or `local:<name>`), its entry is updated to the new ref/agent.

**Arguments:**
- `<ref>` — `<author>/<name>`, `<author>/<name>@<version>`, or `local:<name>`

**Options:**

| Flag | Description |
|------|-------------|
| `--agent <name>` | Per-skill agent override (`copilot`, `claude`, `roo`, `hermes`, `dsh`) |
| `--config <path>` | Path to `.skillkit.yaml` (default: current dir) |

**Examples:**
```bash
skillkit add anthropics/mcp-builder@1.2.0
skillkit add anthropics/skill-creator --agent claude
skillkit add zlink-cloudtech/readme-creator --config /workspace/.skillkit.yaml

# Add a project-local skill (validates skills.local/my-tool/ exists with a valid SKILL.md)
skillkit add local:my-tool
skillkit add local:my-tool --agent claude
```

**Notes:**
- Creates `.skillkit.yaml` if it does not exist.
- If the skill is already listed, the entry is updated; version/agent changes are reflected.
- If the ref and agent are unchanged, outputs `ℹ already listed` and exits without modifying the file.
- For `local:<name>` refs: validates that `skills.local/<name>/` exists as a real directory (not a symlink) and contains a parseable `SKILL.md` with required frontmatter fields. If validation fails, exits non-zero with a user-friendly error message.
- `version` is **not** allowed alongside a `local:` entry — use it only for registry refs.

---

## `skillkit sync [options]`

Batch-install all skills listed in `.skillkit.yaml`. Supports both registry skills and project-local (`local:<name>`) entries. Local entries are installed from `skills.local/<name>/` without any network requests.

**Options:**

| Flag | Description |
|------|-------------|
| `--config <path>` | Path to `.skillkit.yaml` (default: current dir) |
| `--force` | Reinstall skills even if already present |

**Local skill behavior:**
- `local:<name>` entries are resolved to `skills.local/<name>/` on disk.
- If `skills.local/<name>/` is missing, the skill is marked as failed (partial-failure isolation) — other skills continue; exit is non-zero if any failures occurred.
- A `local:` entry with a `version` key is a validation error (non-zero exit, no installs).

**Example:**
```bash
skillkit sync
skillkit sync --force --config /workspace/.skillkit.yaml
```

---

## `skillkit sync init [options]`

Create a `.skillkit.yaml` template in the current directory.

**Options:**

| Flag | Description |
|------|-------------|
| `--force` | Overwrite existing `.skillkit.yaml` |

**Example:**
```bash
skillkit sync init
```

---

## `skillkit installed [options]`

List skills installed locally (reads `.skillkit-meta.json`). Shows a `[local]` badge and `localPath` column for skills installed from `skills.local/`. If the `localPath` directory no longer exists, appends `[missing]` to that row and prints a summary warning.

**Options:**

| Flag | Description |
|------|-------------|
| `--agent <name>` | Target agent: `copilot` (default), `claude`, `roo`, `hermes`, `dsh` |
| `--output <path>` | Custom install directory |

**Example:**
```bash
skillkit installed --agent claude
```

---

## `skillkit update [options]`

Bring installed skills up to date with the newest version published in the registry.

There is no ref argument: the command scans every skills base directory the CLI knows about
(`~/.copilot/skills`, `~/.claude/skills`, `~/.roo/skills`, `~/.hermes/skills`,
`$DSH_HOME/skills`, plus their project-local counterparts), reads each `.skillkit-meta.json`, and
queries the registry for the newest version of every registry-sourced skill. Skills installed from
`skills.local/` are skipped — they come from disk and have no published version to compare against.

**Options:**

| Flag | Description |
|------|-------------|
| `-y, --yes` | Update every skill that has an update, without prompting |
| `--check` | Only report the available updates; install nothing |
| `--agent <name>` | Only scan one agent (`copilot`, `claude`, `roo`, `costrict`, `hermes`, `dsh`) |
| `--output <path>` | Only scan a custom skills directory (overrides `--agent`) |
| `--global` | Only scan the global (home-directory) skills path |

**Interactive selection:** in a TTY the command lists each outdated skill as
`<name>  <installed> → <latest>  (<location>)` and opens a multi-select with **every row already
checked**, so pressing Enter updates everything. Deselect rows with space to update a subset;
confirming with nothing selected updates nothing (exit 0).

Without a TTY, or with `--output-format json`, the command never prompts: it fails with
`interactive_not_supported` and an actionable message. Pass `--yes` to apply all updates or
`--check` to only list them.

Per-skill failures (download error, checksum mismatch, version deleted from the registry) are
isolated: the remaining skills still update, failures are reported, and the exit code is 1 with
`error.code` `update_failed`. When no skill can be checked at all (registry unreachable) the
command fails with `registry_unavailable` instead of claiming everything is up to date.

Updated versions are written back to the same `.skillkit-meta.json` entry, so `skillkit installed`
shows the new version immediately.

**Examples:**
```bash
skillkit update                  # pick which skills to update (all pre-selected)
skillkit update --yes            # update everything (scripts, CI)
skillkit update --check          # dry run: list what is outdated
skillkit update --agent dsh --global --yes
skillkit update --output ./my-skills --yes --output-format json | jq ".data.applied"
```

---

## `skillkit completion [shell]`

Output a shell completion script that enables tab-completion for all `skillkit` commands and options.

**Arguments:**
- `[shell]` — `bash` (default) or `zsh`

**Setup:**

```bash
# Bash — add to your shell profile for persistent completion
skillkit completion bash > /etc/bash_completion.d/skillkit
# or inline (add to ~/.bashrc):
source <(skillkit completion bash)

# Zsh — install into a directory on $fpath
skillkit completion zsh > "${fpath[1]}/_skillkit"
# or load it for the current session:
source <(skillkit completion zsh)
compdef _skillkit skillkit
```

**Notes:**
- If no shell is specified, the bash script is output (default).
- The zsh script uses `_arguments` and `_describe`, completes registry and `skills.local/` refs, and must be loaded as `_skillkit` (either on `$fpath` or via `compdef`).
- On Windows, `npm install -g @zlink-cloudtech/skillkit` automatically appends the PowerShell loader to both the PS 7 (`PowerShell/profile.ps1`) and PS 5.1 (`WindowsPowerShell/profile.ps1`) `CurrentUserAllHosts` profile files — only if they do not already contain a `skillkit` entry.
- Unsupported shell names print an error and exit with a non-zero status.

---

## `skillkit config set-release-token <token>`

Persist a GitHub Releases bearer token to `~/.skillkitrc.json` (used for private repos).

```bash
skillkit config set-release-token ghp_xxxxxxxxxxxxx
```

Alternatively, set `SKILLKIT_RELEASE_TOKEN` as an environment variable.

---

## `skillkit config set-update-check <true|false>`

Enable or disable the automatic update check that runs after each command.

```bash
skillkit config set-update-check false   # disable
skillkit config set-update-check true    # re-enable
```

---

## `skillkit config set-update-protocol <protocol>`

Set the protocol plugin used by the update checker (default: `github-release`).

```bash
skillkit config set-update-protocol github-release   # built-in default
skillkit config set-update-protocol my-custom-protocol
```

See the `zlink-cloudtech/skillkit-update-protocol-guide` skill for how to build custom protocol plugins.

## Upstream skill references

Registry skills from configured upstreams use `<upstreamId>:<namespace>/<name>[@version]`. Use this reference in the existing `download`, `show`, `add` and `sync` workflows. For example:

```bash
skillkit download company-1:example-org/my-skill@1.0.0
skillkit show company-1:example-org/my-skill
skillkit list company-1:
```
