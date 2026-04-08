# Skillkit CLI — Full Command Reference

## `skillkit download <ref> [options]`

Download and install a skill from the registry or a local path.

**Arguments:**
- `<ref>` — `<author>/<name>`, `<author>/<name>@<version>`, or `file:///path/to/skill`

**Options:**

| Flag | Description |
|------|-------------|
| `--agent <name>` | Target agent: `copilot` (default), `claude`, `roo` |
| `--output <path>` | Custom install directory (overrides `--agent`) |
| `--force` | Overwrite existing installation |
| `--registry <url>` | Override registry URL for this command |

**Examples:**
```bash
skillkit download anthropics/mcp-builder
skillkit download anthropics/mcp-builder@1.0.0 --agent claude
skillkit download anthropics/mcp-builder --output /workspace/.skills/

# Install from a local skill directory
skillkit download file:///path/to/my-skill --agent copilot

# Install from a pre-built .tgz tarball
skillkit download file:///path/to/skill-package.tgz --output ./skills/
```

---

## `skillkit list [options]`

List skills available in the registry.

**Options:**

| Flag | Description |
|------|-------------|
| `--search <query>` | Filter by name or tag |
| `--registry <url>` | Override registry URL |

**Example:**
```bash
skillkit list --search mcp
```

---

## `skillkit show <ref>`

Display all versions and metadata for a skill.

**Arguments:**
- `<ref>` — `<author>/<name>` (version optional)

**Example:**
```bash
skillkit show anthropics/mcp-builder
```

---

## `skillkit upload <dir>`

Package and publish a skill to the registry.

**Arguments:**
- `<dir>` — path to the skill project directory containing `skill.json`

**Options:**

| Flag | Description |
|------|-------------|
| `--registry <url>` | Override registry URL |
| `--token <token>` | Override auth token |

**Notes:**
- If `skill.json` has `"draft": true`, the CLI prompts for confirmation before uploading.
- Requires a valid auth token (set via `skillkit config set-token` or `SKILLKIT_TOKEN`).

**Example:**
```bash
skillkit upload ./my-skill
```

---

## `skillkit init <dir>`

Scaffold a new skill project with `skill.json` and `SKILL.md` templates.

**Arguments:**
- `<dir>` — directory to create (will be created if it doesn't exist)

**Example:**
```bash
skillkit init ./my-new-skill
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

Add or update a skill dependency in `.skillkit.yaml`. If the skill already exists (same `<author>/<name>`), its entry is updated to the new ref/agent.

**Arguments:**
- `<ref>` — `<author>/<name>` or `<author>/<name>@<version>`

**Options:**

| Flag | Description |
|------|-------------|
| `--agent <name>` | Per-skill agent override (`copilot`, `claude`, `roo`) |
| `--config <path>` | Path to `.skillkit.yaml` (default: current dir) |

**Examples:**
```bash
skillkit add anthropics/mcp-builder@1.2.0
skillkit add anthropics/skill-creator --agent claude
skillkit add zlink-cloudtech/readme-creator --config /workspace/.skillkit.yaml
```

**Notes:**
- Creates `.skillkit.yaml` if it does not exist.
- If the skill is already listed, the entry is updated; version/agent changes are reflected.
- If the ref and agent are unchanged, outputs `ℹ already listed` and exits without modifying the file.

---

## `skillkit sync [options]`

Batch-install all skills listed in `.skillkit.yaml`.

**Options:**

| Flag | Description |
|------|-------------|
| `--config <path>` | Path to `.skillkit.yaml` (default: current dir) |
| `--force` | Reinstall skills even if already present |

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

List skills installed locally (reads `.skillkit-meta.json`).

**Options:**

| Flag | Description |
|------|-------------|
| `--agent <name>` | Target agent: `copilot` (default), `claude`, `roo` |
| `--output <path>` | Custom install directory |

**Example:**
```bash
skillkit installed --agent claude
```

---

## `skillkit completion [shell]`

Output a shell completion script that enables tab-completion for all `skillkit` commands and options.

**Arguments:**
- `[shell]` — `bash` (default), `zsh`, or `fish`

**Setup:**

```bash
# Bash — add to your shell profile for persistent completion
skillkit completion bash > /etc/bash_completion.d/skillkit
# or inline (add to ~/.bashrc):
source <(skillkit completion bash)

# Zsh — write to your fpath
skillkit completion zsh > "${fpath[1]}/_skillkit"

# Fish
skillkit completion fish > ~/.config/fish/completions/skillkit.fish
```

**Notes:**
- If no shell is specified, the bash script is output (default).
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

---

## `skillkit update`

Upgrade skillkit to the latest version.

Fetches the latest available version using the configured update-checker protocol, then runs `pnpm add -g @zlink-cloudtech/skillkit@<latest>` if a newer version is found. Falls back to `npm install -g` when pnpm is not available on PATH.

```bash
skillkit update
```

**Output examples:**

```
# Already up to date:
Current version: 1.0.16
Checking for updates…
✓ Already up to date (1.0.16)

# Update found and installed via pnpm:
Current version: 1.0.15
Checking for updates…
⚡ Update available! 1.0.15 → 1.0.16
Installing @zlink-cloudtech/skillkit@1.0.16 via pnpm…
✓ Successfully updated to 1.0.16
```

**Notes:**
- Uses the same update-checker protocol as the automatic update check (`github-release` by default).
- `pnpm` is used when available on PATH; otherwise falls back to `npm`.
- The update-check that normally runs after each command is skipped when `skillkit update` is the subcommand.
