# Agent-Skills Version Dev Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Add `pnpm version:dev` to generate `x.y.z-dev-<hash8>` versions from the current base version, keep all synced manifests consistent, and make `pnpm version:bump` normalize dev versions into the next release version.

**Architecture:** Keep the existing shell-based versioning workflow centered on the root `VERSION` file. Add one new shell entrypoint for dev version generation, extend the existing sync and bump scripts to accept release and dev formats, and drive the change with fixture-based integration tests in the existing `versioning.test.ts` file.

**Tech Stack:** Bash, Node.js JSON file mutation via inline `node -e`, pnpm workspaces, Vitest.

---

## File Structure

- Modify: `package.json`
  - Add the `version:dev` script entry.
- Create: `scripts/version-dev.sh`
  - Generate `x.y.z-dev-<hash8>` from the current release base and sync manifests.
- Modify: `scripts/version-bump.sh`
  - Parse dev versions from `VERSION` and normalize them into release bumps.
- Modify: `scripts/version-sync.sh`
  - Accept both release and dev formats and sync the exact version string.
- Modify: `scripts/check-versions.sh`
  - Accept both release and dev formats during consistency validation.
- Modify: `tests/integration/versioning.test.ts`
  - Add failing and passing integration coverage for dev generation, sync, check, and bump normalization.

### Task 1: Add failing integration coverage for dev version semantics

**Files:**
- Modify: `tests/integration/versioning.test.ts`
- Test: `tests/integration/versioning.test.ts`

- [ ] **Step 1: Add fixture helpers for `version-dev.sh` and dev-version validation**

Insert these helpers near the existing fixture utilities in `tests/integration/versioning.test.ts`:

```ts
const RELEASE_VERSION_RE = /^\d+\.\d+\.\d+$/;
const DEV_VERSION_RE = /^\d+\.\d+\.\d+-dev-[0-9a-f]{8}$/;
const RELEASE_OR_DEV_VERSION_RE = /^(?:\d+\.\d+\.\d+|\d+\.\d+\.\d+-dev-[0-9a-f]{8})$/;

function makeVersionWorkflowFixture(): string {
  const fixtureRoot = fs.mkdtempSync(path.join(os.tmpdir(), "agent-skills-version-workflow-"));

  for (const dir of [
    "scripts",
    "backend",
    path.join("cli", "src"),
    path.join("charts", "skills-registry"),
    path.join("skills", "zlink-cloudtech", "node-cli-playbook", "assets", "templates"),
  ]) {
    fs.mkdirSync(path.join(fixtureRoot, dir), { recursive: true });
  }

  const filesToCopy = [
    "VERSION",
    path.join("scripts", "version-bump.sh"),
    path.join("scripts", "version-sync.sh"),
    path.join("scripts", "check-versions.sh"),
    path.join("backend", "package.json"),
    path.join("cli", "package.json"),
    path.join("cli", "src", "index.ts"),
    path.join("charts", "skills-registry", "Chart.yaml"),
    path.join("skills", "zlink-cloudtech", "node-cli-playbook", "assets", "templates", "cli-index.ts"),
  ];

  for (const relativePath of filesToCopy) {
    fs.copyFileSync(path.join(REPO_ROOT, relativePath), path.join(fixtureRoot, relativePath));
  }

  return fixtureRoot;
}
```

- [ ] **Step 2: Add failing tests for dev generation, sync acceptance, and bump normalization**

Append these tests below the existing version consistency coverage in `tests/integration/versioning.test.ts`:

```ts
describe("dev version workflow", () => {
  it("generates x.y.z-dev-hash8 from a release version", () => {
    const fixtureRoot = makeVersionWorkflowFixture();
    fs.copyFileSync(
      path.join(REPO_ROOT, "scripts", "version-dev.sh"),
      path.join(fixtureRoot, "scripts", "version-dev.sh"),
    );

    fs.writeFileSync(path.join(fixtureRoot, "VERSION"), "1.2.3\n");

    execFileSync("git", ["init"], { cwd: fixtureRoot, stdio: "pipe" });
    execFileSync("git", ["config", "user.name", "Test User"], { cwd: fixtureRoot, stdio: "pipe" });
    execFileSync("git", ["config", "user.email", "test@example.com"], { cwd: fixtureRoot, stdio: "pipe" });
    execFileSync("git", ["add", "."], { cwd: fixtureRoot, stdio: "pipe" });
    execFileSync("git", ["commit", "-m", "fixture"], { cwd: fixtureRoot, stdio: "pipe" });

    execFileSync("bash", [path.join(fixtureRoot, "scripts", "version-dev.sh")], {
      cwd: fixtureRoot,
      stdio: "pipe",
    });

    expect(fs.readFileSync(path.join(fixtureRoot, "VERSION"), "utf8").trim()).toMatch(DEV_VERSION_RE);
  });

  it("check-versions.sh accepts a synced dev version", () => {
    const fixtureRoot = makeVersionWorkflowFixture();
    const devVersion = "1.2.3-dev-deadbeef";

    fs.writeFileSync(path.join(fixtureRoot, "VERSION"), `${devVersion}\n`);
    execFileSync("bash", [path.join(fixtureRoot, "scripts", "version-sync.sh")], {
      cwd: fixtureRoot,
      stdio: "pipe",
    });

    expect(() =>
      execFileSync("bash", [path.join(fixtureRoot, "scripts", "check-versions.sh")], {
        cwd: fixtureRoot,
        stdio: "pipe",
      }),
    ).not.toThrow();
  });

  it("patch bump from a dev version produces the next release", () => {
    const fixtureRoot = makeVersionWorkflowFixture();

    fs.writeFileSync(path.join(fixtureRoot, "VERSION"), "1.2.3-dev-deadbeef\n");
    execFileSync("bash", [path.join(fixtureRoot, "scripts", "version-bump.sh"), "patch", "--no-commit"], {
      cwd: fixtureRoot,
      stdio: "pipe",
    });

    expect(fs.readFileSync(path.join(fixtureRoot, "VERSION"), "utf8").trim()).toBe("1.2.4");
  });
});
```

- [ ] **Step 3: Run the targeted test file to verify the new cases fail**

Run:

```bash
cd /home/wang_hongqi/Documents/work/zlink-cloudtech/scaffold-aicoding/repos/agent-skills
pnpm --filter @zlink-cloudtech/skillkit-tests test -- tests/integration/versioning.test.ts
```

Expected: FAIL because `scripts/version-dev.sh` does not exist yet and the existing shell scripts still reject dev versions.

- [ ] **Step 4: Commit the failing test state**

Run:

```bash
cd /home/wang_hongqi/Documents/work/zlink-cloudtech/scaffold-aicoding/repos/agent-skills
git add tests/integration/versioning.test.ts
git commit -m "test: add failing dev version workflow coverage"
```

### Task 2: Implement `version:dev` and make sync/check accept dev versions

**Files:**
- Modify: `package.json`
- Create: `scripts/version-dev.sh`
- Modify: `scripts/version-sync.sh`
- Modify: `scripts/check-versions.sh`
- Test: `tests/integration/versioning.test.ts`

- [ ] **Step 1: Add the `version:dev` package script**

Update the root script block in `package.json` to include:

```json
{
  "scripts": {
    "version:check": "bash scripts/check-versions.sh",
    "version:dev": "bash scripts/version-dev.sh"
  }
}
```

- [ ] **Step 2: Create `scripts/version-dev.sh` with release-base parsing and hash generation**

Create `scripts/version-dev.sh` with this content:

```bash
#!/usr/bin/env bash
set -euo pipefail

REPO_ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
VERSION_FILE="$REPO_ROOT/VERSION"
RELEASE_RE='^([0-9]+\.[0-9]+\.[0-9]+)$'
DEV_RE='^([0-9]+\.[0-9]+\.[0-9]+)-dev-([0-9a-f]{8})$'

[[ -f "$VERSION_FILE" ]] || { echo "ERROR: $VERSION_FILE not found" >&2; exit 1; }

current="$(tr -d '[:space:]' < "$VERSION_FILE")"

if [[ "$current" =~ $RELEASE_RE ]]; then
  base_version="${BASH_REMATCH[1]}"
elif [[ "$current" =~ $DEV_RE ]]; then
  base_version="${BASH_REMATCH[1]}"
else
  echo "ERROR: VERSION '$current' is not valid semver (expected x.y.z or x.y.z-dev-hash8)" >&2
  exit 1
fi

hash="$(git -C "$REPO_ROOT" rev-parse --short=8 HEAD 2>/dev/null || true)"
[[ "$hash" =~ ^[0-9a-f]{8}$ ]] || { echo "ERROR: unable to resolve current git hash" >&2; exit 1; }

echo "${base_version}-dev-${hash}" > "$VERSION_FILE"
bash "$REPO_ROOT/scripts/version-sync.sh"
echo "Dev version: ${base_version}-dev-${hash}"
```

- [ ] **Step 3: Relax `version-sync.sh` validation to accept release and dev versions**

Replace the validation block in `scripts/version-sync.sh` with:

```bash
RELEASE_RE='^[0-9]+\.[0-9]+\.[0-9]+$'
DEV_RE='^[0-9]+\.[0-9]+\.[0-9]+-dev-[0-9a-f]{8}$'

version=$(tr -d '[:space:]' < "$VERSION_FILE")

if [[ ! "$version" =~ $RELEASE_RE && ! "$version" =~ $DEV_RE ]]; then
  echo "ERROR: VERSION '$version' is not valid semver (expected x.y.z or x.y.z-dev-hash8)" >&2
  exit 1
fi
```

Also replace the CLI source update expressions with a version-agnostic quoted capture so the same script can write both release and dev strings:

```bash
sed -i "s/\.version(\"[^\"]*\")/.version(\"$version\")/" "$CLI_INDEX"
sed -i "s/\.version(\"[^\"]*\")/.version(\"$version\")/" "$TEMPLATE_CLI_INDEX"
```

- [ ] **Step 4: Relax `check-versions.sh` validation to accept release and dev versions**

Replace the source-version regex handling in `scripts/check-versions.sh` with:

```bash
RELEASE_RE='^[0-9]+\.[0-9]+\.[0-9]+$'
DEV_RE='^[0-9]+\.[0-9]+\.[0-9]+-dev-[0-9a-f]{8}$'

source_version=$(tr -d '[:space:]' < "$VERSION_FILE")

if [[ ! "$source_version" =~ $RELEASE_RE && ! "$source_version" =~ $DEV_RE ]]; then
  echo "✗ VERSION: '$source_version' is not valid semver (expected x.y.z or x.y.z-dev-hash8)" >&2
  exit 1
fi
```

- [ ] **Step 5: Run the targeted tests again to verify the new dev workflow cases now pass except for dev-aware bump variants**

Run:

```bash
cd /home/wang_hongqi/Documents/work/zlink-cloudtech/scaffold-aicoding/repos/agent-skills
pnpm --filter @zlink-cloudtech/skillkit-tests test -- tests/integration/versioning.test.ts
```

Expected: partial improvement. `version:dev` generation and dev-compatible sync/check tests pass, while any dev-aware bump expectations still fail until `version-bump.sh` is extended.

- [ ] **Step 6: Commit the dev-generation and sync/check implementation**

Run:

```bash
cd /home/wang_hongqi/Documents/work/zlink-cloudtech/scaffold-aicoding/repos/agent-skills
git add package.json scripts/version-dev.sh scripts/version-sync.sh scripts/check-versions.sh
git commit -m "feat: add dev version generation workflow"
```

### Task 3: Extend release bumping to normalize dev versions

**Files:**
- Modify: `scripts/version-bump.sh`
- Modify: `tests/integration/versioning.test.ts`
- Test: `tests/integration/versioning.test.ts`

- [ ] **Step 1: Add failing coverage for minor, major, and explicit normalization behavior**

Append these tests to `tests/integration/versioning.test.ts`:

```ts
it("minor bump from a dev version resets patch", () => {
  const fixtureRoot = makeVersionWorkflowFixture();

  fs.writeFileSync(path.join(fixtureRoot, "VERSION"), "1.2.3-dev-deadbeef\n");
  execFileSync("bash", [path.join(fixtureRoot, "scripts", "version-bump.sh"), "minor", "--no-commit"], {
    cwd: fixtureRoot,
    stdio: "pipe",
  });

  expect(fs.readFileSync(path.join(fixtureRoot, "VERSION"), "utf8").trim()).toBe("1.3.0");
});

it("major bump from a dev version resets minor and patch", () => {
  const fixtureRoot = makeVersionWorkflowFixture();

  fs.writeFileSync(path.join(fixtureRoot, "VERSION"), "1.2.3-dev-deadbeef\n");
  execFileSync("bash", [path.join(fixtureRoot, "scripts", "version-bump.sh"), "major", "--no-commit"], {
    cwd: fixtureRoot,
    stdio: "pipe",
  });

  expect(fs.readFileSync(path.join(fixtureRoot, "VERSION"), "utf8").trim()).toBe("2.0.0");
});

it("explicit release target from a dev version remains supported", () => {
  const fixtureRoot = makeVersionWorkflowFixture();

  fs.writeFileSync(path.join(fixtureRoot, "VERSION"), "1.2.3-dev-deadbeef\n");
  execFileSync("bash", [path.join(fixtureRoot, "scripts", "version-bump.sh"), "2.0.0", "--no-commit"], {
    cwd: fixtureRoot,
    stdio: "pipe",
  });

  expect(fs.readFileSync(path.join(fixtureRoot, "VERSION"), "utf8").trim()).toBe("2.0.0");
});
```

- [ ] **Step 2: Update `version-bump.sh` to derive the release base from release or dev input**

Replace the current `VERSION` parsing and bump calculation block in `scripts/version-bump.sh` with:

```bash
RELEASE_RE='^([0-9]+)\.([0-9]+)\.([0-9]+)$'
DEV_RE='^([0-9]+)\.([0-9]+)\.([0-9]+)-dev-([0-9a-f]{8})$'

current=$(tr -d '[:space:]' < "$VERSION_FILE")

if [[ "$current" =~ $RELEASE_RE ]]; then
  major="${BASH_REMATCH[1]}"
  minor="${BASH_REMATCH[2]}"
  patch="${BASH_REMATCH[3]}"
elif [[ "$current" =~ $DEV_RE ]]; then
  major="${BASH_REMATCH[1]}"
  minor="${BASH_REMATCH[2]}"
  patch="${BASH_REMATCH[3]}"
else
  echo "ERROR: VERSION '$current' is not valid semver (expected x.y.z or x.y.z-dev-hash8)" >&2
  exit 1
fi
```

Keep the explicit version handling release-only and continue using the existing bump switch:

```bash
if [[ -n "$EXPLICIT_VERSION" ]]; then
  new_version="$EXPLICIT_VERSION"
else
  case "$BUMP_TYPE" in
    patch) new_version="$major.$minor.$((patch + 1))" ;;
    minor) new_version="$major.$((minor + 1)).0" ;;
    major) new_version="$((major + 1)).0.0" ;;
  esac
fi
```

- [ ] **Step 3: Run the targeted tests to verify the full dev version workflow passes**

Run:

```bash
cd /home/wang_hongqi/Documents/work/zlink-cloudtech/scaffold-aicoding/repos/agent-skills
pnpm --filter @zlink-cloudtech/skillkit-tests test -- tests/integration/versioning.test.ts
```

Expected: PASS with all versioning workflow tests green.

- [ ] **Step 4: Commit the dev-aware bump normalization changes**

Run:

```bash
cd /home/wang_hongqi/Documents/work/zlink-cloudtech/scaffold-aicoding/repos/agent-skills
git add scripts/version-bump.sh tests/integration/versioning.test.ts
git commit -m "feat: normalize dev versions during release bump"
```

### Task 4: Run repository-level verification for the changed slice

**Files:**
- Modify: `tests/integration/versioning.test.ts`
- Modify: `package.json`
- Modify: `scripts/version-dev.sh`
- Modify: `scripts/version-bump.sh`
- Modify: `scripts/version-sync.sh`
- Modify: `scripts/check-versions.sh`

- [ ] **Step 1: Run the focused integration test file one more time**

Run:

```bash
cd /home/wang_hongqi/Documents/work/zlink-cloudtech/scaffold-aicoding/repos/agent-skills
pnpm --filter @zlink-cloudtech/skillkit-tests test -- tests/integration/versioning.test.ts
```

Expected: PASS.

- [ ] **Step 2: Run version consistency validation from the repository root**

Run:

```bash
cd /home/wang_hongqi/Documents/work/zlink-cloudtech/scaffold-aicoding/repos/agent-skills
pnpm version:check
```

Expected: PASS with all version checks reported as matching `VERSION`.

- [ ] **Step 3: Smoke-test the new dev command and verify consistency after it runs**

Run:

```bash
cd /home/wang_hongqi/Documents/work/zlink-cloudtech/scaffold-aicoding/repos/agent-skills
pnpm version:dev
pnpm version:check
git diff -- VERSION backend/package.json cli/package.json cli/src/index.ts charts/skills-registry/Chart.yaml skills/zlink-cloudtech/node-cli-playbook/assets/templates/cli-index.ts
```

Expected:

- `pnpm version:dev` prints a dev version in the form `x.y.z-dev-<hash8>`
- `pnpm version:check` passes
- `git diff` shows the same dev version string propagated to all synced files

- [ ] **Step 4: Normalize back to the next release version and re-run consistency checks**

Run:

```bash
cd /home/wang_hongqi/Documents/work/zlink-cloudtech/scaffold-aicoding/repos/agent-skills
bash scripts/version-bump.sh patch --no-commit
pnpm version:check
```

Expected:

- `VERSION` moves from `x.y.z-dev-<hash8>` to `x.y.(z+1)`
- `pnpm version:check` passes again with release versions synchronized

- [ ] **Step 5: Commit the final verified implementation state**

Run:

```bash
cd /home/wang_hongqi/Documents/work/zlink-cloudtech/scaffold-aicoding/repos/agent-skills
git add package.json scripts/version-dev.sh scripts/version-bump.sh scripts/version-sync.sh scripts/check-versions.sh tests/integration/versioning.test.ts VERSION backend/package.json cli/package.json cli/src/index.ts charts/skills-registry/Chart.yaml skills/zlink-cloudtech/node-cli-playbook/assets/templates/cli-index.ts
git commit -m "feat: support dev version workflow"
```

## Self-Review Checklist

- Spec coverage check:
  - `version:dev` command addition is covered in Task 2.
  - `x.y.z-dev-<hash8>` generation is covered in Tasks 1 and 2.
  - dev-compatible sync and consistency checking are covered in Task 2.
  - dev-to-release normalization in `version:bump` is covered in Task 3.
  - focused executable verification is covered in Task 4.
- Placeholder scan:
  - No `TBD`, `TODO`, or deferred implementation notes remain.
  - Each code-changing step includes a concrete snippet.
  - Each validation step includes a concrete command and expected result.
- Type and naming consistency:
  - The version formats are consistently `x.y.z` and `x.y.z-dev-<hash8>`.
  - The new script path is consistently `scripts/version-dev.sh`.
  - The test file remains `tests/integration/versioning.test.ts` throughout.