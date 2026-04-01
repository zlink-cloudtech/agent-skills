# Brand Configuration Guide

**Status**: Active | **Last Updated**: 2026-04-01

> This guide is written for **repository maintainers** who want to adapt this platform for their own organization or product. It focuses on *what you can configure* and *what visible effect each field has* — not on the underlying implementation.

---

## Why Brand Configuration Exists

The Agent Skills Platform ships with its own organisation name, package names, Docker image repository, Helm registry URL, and other identifiers baked into documentation and configuration files. When you fork or white-label the platform, you need all those references to point to your own brand.

Rather than doing a manual find-and-replace across dozens of files (risky and error-prone), the platform provides a **brand profile** system:

1. You describe your brand in one file (`brand.config.yaml`).
2. You run one command (`pnpm brand:active <profile>`) to switch profiles and apply.
3. Every mapped file is updated consistently and atomically.

---

## The Two Configuration Files

| File | What it is |
|------|-----------|
| `brand.config.yaml` | Defines your brand profiles and sets which one is currently active. |
| `brand-inventory.yaml` | Tells the tooling *which files* each brand field appears in. Maintained by the project; you normally do not need to edit this. |

---

## Brand Profile Fields

All fields live inside a named profile block under `profiles:` in `brand.config.yaml`. Required and optional fields are listed below.

### Required Fields

These fields must be present; applying a profile without them results in a validation error.

| Field | Example value | What it controls / Where it appears |
|-------|---------------|--------------------------------------|
| `org_name` | `my-company` | Organisation slug (lowercase). Appears in `package.json` name fields, Dockerfile labels, CI workflow names, the Helm chart, and internal documentation references. |
| `project_name` | `My Skills Platform` | Human-readable product name. Appears in `README.md` headings, `AGENTS.md`, `docs/quickstart.md`, `docs/configuration.md`, and the project constitution. |
| `npm_scope` | `@my-company` | NPM scope prefix. Applies to all three published packages and to CI publish workflows. |
| `npm_cli_package` | `@my-company/skillkit` | Full NPM package name for the CLI tool. Referenced in `README.md` install instructions, `AGENTS.md`, `docs/quickstart.md`, CI publish configuration, and the push-skills helper script. |
| `npm_registry_package` | `@my-company/skills-registry` | Full NPM package name for the backend registry. Referenced in the Dockerfile, CI workflows, and release documentation. |
| `npm_tests_package` | `@my-company/skillkit-tests` | Full NPM package name for the integration test suite. Referenced in workspace `package.json` and the system map. |
| `repo_url` | `https://github.com/my-company/agent-skills` | Source repository URL. Appears in `README.md` links, `AGENTS.md`, `docs/quickstart.md`, and the Helm chart metadata. |
| `docker_image` | `ghcr.io/my-company/skills-registry` | Docker image reference. Used in `README.md` pull instructions, CI publish workflow, and the Helm chart `values.yaml`. |

### Optional Fields

Omitting these fields leaves any existing value in place (the tool only replaces when a value is explicitly set).

| Field | Example value | What it controls / Where it appears |
|-------|---------------|--------------------------------------|
| `helm_oci_registry` | `oci://ghcr.io/my-company/charts` | Helm OCI registry URL. Appears in `docs/ci-cd.md` and the CI Helm publish workflow. Leave blank if you are not publishing a Helm chart. |
| `wiki_url` | `https://wiki.my-company.com/skills` | Link to your product wiki or documentation portal. Reserved for future documentation auto-linking; safe to leave blank. |
| `logo_url` | `https://my-company.com/logo.png` | Remote URL for your organisation logo. Used if your `README.md` template references a remote logo badge. Leave blank to omit the logo. |
| `logo_path` | `assets/logo.png` | Repository-relative path to a local logo file. Verified to be an existing file when the profile is applied. Leave blank if you are using `logo_url` instead. |
| `maintainer_name` | `my-company` | Maintainer display name written into the Helm chart metadata (`Chart.yaml`). |
| `maintainer_url` | `https://github.com/my-company` | Maintainer URL written into the Helm chart metadata (`Chart.yaml`). |

---

## Four Workflows

### 1. Activate — Switch and Apply a Profile

```bash
pnpm brand:active <profile>
```

Sets `active:` in `brand.config.yaml` to the named profile, then immediately applies it. This is the primary command for switching brands. Run without arguments to list available profiles and which one is currently active.

### 2. Preview — See What Would Change

Before touching any file, run:

```bash
pnpm brand:preview
```

The output shows a field-by-field diff of what the active profile would change across all mapped files — no files are written. Use this whenever you are unsure about the impact of switching profiles or editing a profile value.

### 3. Apply — Re-apply the Active Profile

```bash
pnpm brand:apply
```

Reads the profile named in `active:`, validates all required fields, and safely rewrites every mapped file. Use this when you have edited `brand.config.yaml` field values directly and want to re-apply without changing the active profile. If validation fails (e.g. a required field is missing, or `logo_path` does not exist on disk), no files are written and a clear error is reported.

To do a dry-run (same output as `brand:preview`, accessible via this entry point):

```bash
pnpm brand:apply --dry-run
```

### 4. Check — CI Governance Gate

```bash
pnpm brand:check
```

Scans the files changed in a commit or pull request for brand identifiers that are *not* registered in `brand-inventory.yaml`. If any unregistered identifier is found, the command exits non-zero and reports the offending file and line.

This command runs automatically in CI on every push to `main` and on every pull request. Its purpose is to prevent new hardcoded brand strings from being merged without being added to the configurable inventory.

> **If `brand:check` blocks your PR**: Add the new brand-bearing file (or pattern) to the appropriate `files:` list in `brand-inventory.yaml`, then re-run locally to confirm it passes.

---

## Step-by-Step: Adapting the Platform to Your Brand

1. **Open `brand.config.yaml`** at the repository root.

2. **Add a new profile block** under `profiles:`, setting all required fields:

   ```yaml
   active: zlink-cloudtech   # will change in step 4

   profiles:
     zlink-cloudtech:        # existing default profile — keep for reference
       # ...

     my-company:             # ← your new profile
       org_name: my-company
       project_name: My Skills Platform
       npm_scope: "@my-company"
       npm_cli_package: "@my-company/skillkit"
       npm_registry_package: "@my-company/skills-registry"
       npm_tests_package: "@my-company/skillkit-tests"
       repo_url: https://github.com/my-company/agent-skills
       docker_image: ghcr.io/my-company/skills-registry
       helm_oci_registry: oci://ghcr.io/my-company/charts
       maintainer_name: my-company
       maintainer_url: https://github.com/my-company
   ```

3. **Activate the profile** — this updates `brand.config.yaml` and applies all changes in one step:

   ```bash
   pnpm brand:active my-company
   ```

4. **Verify** by reviewing the git diff: every brand reference in the mapped files should now reflect your new values.

5. **Remove the original profile** block (`zlink-cloudtech`) if you no longer need it, then commit.

---

## Working With Multiple Profiles

You can maintain multiple named profiles in `brand.config.yaml` at the same time — for example, a production profile, a staging profile, or separate profiles for different white-label customers. The profile listed in `active:` is always the one used by `brand:apply`; use `brand:active <profile>` to switch.

> **Tip**: Running `pnpm brand:preview` after switching the active profile (before applying) is the safest way to confirm exactly what will change.

---

## What Does NOT Change

The brand tooling rewrites brand-bearing *strings* in mapped files. The following are out of scope and remain unchanged regardless of which profile is applied:

- Source code logic (TypeScript files under `backend/src/`, `cli/src/`, `tests/`)
- Skill content files (anything under `skills/`)
- The `brand.config.yaml` and `brand-inventory.yaml` files themselves
- Git history or branch names

---

## Profile-Specific Symlinks (README.md)

Some files are managed as **symlinks** rather than through text substitution. Each profile
maintains its own version of the file, and `brand:apply` switches the symlink to point at the
active profile's variant.

**Convention:** for each entry in the `symlinks:` section of `brand-inventory.yaml`, the target
name uses `{profile}` as a placeholder for the active profile name.

| Symlink | Active profile | Target file |
|---------|---------------|-------------|
| `README.md` | `zlink-cloudtech` | `README.zlink-cloudtech.md` |
| `README.md` | `my-company` | `README.my-company.md` |

### Adding a Profile-Specific README

1. Copy the current README variant to a new file named `README.<your-profile>.md`:

   ```bash
   cp README.zlink-cloudtech.md README.my-company.md
   ```

2. Edit `README.my-company.md` with your own branding, badges, and content.

3. Run `pnpm brand:active my-company` — the tool creates a symlink from `README.md` to `README.my-company.md`.

> **Note:** Because `README.md` is a symlink, it is **not** listed in the text-substitution
> field mappings. Each profile maintains its own complete README file with its own branding.

---

## Reference: Default Profile (`zlink-cloudtech`)

The repository ships with one pre-configured profile that reflects the upstream project:

```yaml
org_name: zlink-cloudtech
project_name: Agent Skills Platform
npm_scope: "@zlink-cloudtech"
npm_cli_package: "@zlink-cloudtech/skillkit"
npm_registry_package: "@zlink-cloudtech/skills-registry"
npm_tests_package: "@zlink-cloudtech/skillkit-tests"
repo_url: https://github.com/zlink-cloudtech/agent-skills
docker_image: ghcr.io/zlink-cloudtech/skills-registry
helm_oci_registry: oci://ghcr.io/zlink-cloudtech/charts
maintainer_name: zlink-cloudtech
maintainer_url: https://github.com/zlink-cloudtech
```

This profile is the revert target. If you need to reset the repository to its original upstream brand, run `pnpm brand:active zlink-cloudtech`.
