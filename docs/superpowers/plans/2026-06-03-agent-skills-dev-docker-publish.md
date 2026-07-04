# Agent-Skills Dev Docker Publish Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Add a repo-local `agent-skills` dev Docker publish flow that normalizes to `x.y.z-dev-<hash8>`, and add a root `scaffold-aicoding` command plus `.repos.json` support to forward a configured `docker-registry` into that flow.

**Architecture:** `agent-skills` owns version normalization, Docker tag construction, and push behavior inside its existing image helper surface. `scaffold-aicoding` only reads `.repos.json`, validates `docker-registry`, and delegates to the repo-local helper for supported repos.

**Tech Stack:** Bash, pnpm, Docker CLI, Vitest, Python unittest

---

### Task 1: Add failing tests for repo-local dev image publish behavior

**Files:**
- Modify: `repos/agent-skills/tests/integration/versioning.test.ts`
- Modify: `repos/agent-skills/package.json`
- Modify: `repos/agent-skills/scripts/build-dev-image.sh`

- [ ] **Step 1: Write the failing integration tests for the helper contract**

```ts
it("fails when docker registry argument is missing", () => {
  const fixtureRoot = makeVersionSyncFixture();
  copyVersionDevScriptToFixture(fixtureRoot);
  copyScriptToFixture(fixtureRoot, "build-dev-image.sh");
  initializeFixtureGitRepo(fixtureRoot);

  expect(() =>
    execFileSync("bash", [path.join(fixtureRoot, "scripts", "build-dev-image.sh")], {
      cwd: fixtureRoot,
      stdio: "pipe",
      env: { ...process.env, PATH: process.env.PATH ?? "" },
    }),
  ).toThrow(/registry/i);
});

it("normalizes VERSION to x.y.z-dev-hash8 before building and pushing", () => {
  const fixtureRoot = makeVersionSyncFixture();
  copyVersionDevScriptToFixture(fixtureRoot);
  copyScriptToFixture(fixtureRoot, "build-dev-image.sh");
  initializeFixtureGitRepo(fixtureRoot);
  writeFixtureVersionState(fixtureRoot, "1.2.3");
  installFakeDocker(fixtureRoot);

  execFileSync(
    "bash",
    [path.join(fixtureRoot, "scripts", "build-dev-image.sh"), "repo.zlinkcloudtech.com/library/skills-registry"],
    { cwd: fixtureRoot, stdio: "pipe" },
  );

  const expectedVersion = `1.2.3-dev-${readFixtureGitStdout(fixtureRoot, ["rev-parse", "--short=8", "HEAD"])}`;
  expectVersionState(fixtureRoot, expectedVersion);
  expect(readFakeDockerLog(fixtureRoot)).toContain(`repo.zlinkcloudtech.com/library/skills-registry:${expectedVersion}`);
});
```

- [ ] **Step 2: Run the targeted Vitest command and verify RED**

Run: `cd /home/wang_hongqi/Documents/work/zlink-cloudtech/scaffold-aicoding/repos/agent-skills && pnpm exec vitest run tests/integration/versioning.test.ts`

Expected: FAIL because `build-dev-image.sh` still accepts missing registry through env/default behavior and still tags images as `dev-<sha>` instead of `x.y.z-dev-<hash8>`.

- [ ] **Step 3: Implement the minimal repo-local script and package entry changes**

```json
{
  "scripts": {
    "docker:dev": "bash scripts/build-dev-image.sh"
  }
}
```

```bash
registry_target="${1:-}"
[[ -n "$registry_target" ]] || { echo "ERROR: docker registry target is required" >&2; exit 1; }

current_hash="$(git rev-parse --short=8 HEAD)"
current_version="$(tr -d '[:space:]' < VERSION)"
expected_dev_suffix="-dev-${current_hash}"

if [[ "$current_version" != *"${expected_dev_suffix}" ]]; then
  pnpm version:dev >/dev/null
fi

synced_version="$(tr -d '[:space:]' < VERSION)"
image_ref="${registry_target}:${synced_version}"

docker build --file backend/Dockerfile --tag "$image_ref" .
docker push "$image_ref"
```

- [ ] **Step 4: Re-run the targeted Vitest command and verify GREEN**

Run: `cd /home/wang_hongqi/Documents/work/zlink-cloudtech/scaffold-aicoding/repos/agent-skills && pnpm exec vitest run tests/integration/versioning.test.ts`

Expected: PASS for the new helper behavior and existing dev-version tests.

### Task 2: Add failing tests for root workspace delegation and config parsing

**Files:**
- Modify: `tests/test_repos.py`
- Modify: `.repos.json`
- Modify: `scripts/repos.py`

- [ ] **Step 1: Write the failing unittest cases for docker-registry and delegation**

```python
class PublishDevImageTests(unittest.TestCase):
    def test_publish_dev_image_requires_configured_docker_registry(self) -> None:
        repo = {
            "url": "https://github.com/example/demo.git",
            "name": "agent-skills",
            "branch": "main",
        }

        with self.assertRaisesRegex(SystemExit, "docker-registry"):
            repos.publish_dev_image(repo)

    def test_publish_dev_image_delegates_to_agent_skills_script(self) -> None:
        with tempfile.TemporaryDirectory() as tmpdir:
            root = Path(tmpdir)
            repos_dir = root / "repos"
            repo_dir = repos_dir / "agent-skills"
            repo_dir.mkdir(parents=True)

            repo = {
                "url": "https://github.com/zlink-cloudtech/agent-skills.git",
                "name": "agent-skills",
                "branch": "main",
                "docker-registry": "repo.zlinkcloudtech.com/library/skills-registry",
            }

            with mock.patch.object(repos, "REPOS_DIR", repos_dir), mock.patch.object(repos, "run") as run_mock:
                repos.publish_dev_image(repo)

            run_mock.assert_called_once_with(
                ["pnpm", "docker:dev", "--", "repo.zlinkcloudtech.com/library/skills-registry"],
                cwd=repo_dir,
            )
```

- [ ] **Step 2: Run the targeted unittest command and verify RED**

Run: `cd /home/wang_hongqi/Documents/work/zlink-cloudtech/scaffold-aicoding && python3 -m unittest tests.test_repos`

Expected: FAIL because `scripts/repos.py` does not yet have publish helpers, `.repos.json` does not define `docker-registry`, and the command surface does not expose a publish action.

- [ ] **Step 3: Implement the minimal root delegation flow**

```json
{
  "name": "agent-skills",
  "url": "https://github.com/zlink-cloudtech/agent-skills.git",
  "branch": "main",
  "base": "main",
  "docker-registry": "repo.zlinkcloudtech.com/library/skills-registry"
}
```

```python
def publish_dev_image(repo: dict) -> None:
    name = ((repo.get("name") or "").strip()) or repo_name_from_url(repo.get("url", ""))
    registry = (repo.get("docker-registry") or "").strip()
    if not registry:
        logger.error("Repo '%s' is missing docker-registry configuration.", name)
        sys.exit(1)
    if name != "agent-skills":
        logger.error("Repo '%s' does not support dev image publish.", name)
        sys.exit(1)

    repo_dir = REPOS_DIR / name
    if not repo_dir.exists():
        logger.error("Repo directory does not exist: %s", repo_dir)
        sys.exit(1)

    run(["pnpm", "docker:dev", "--", registry], cwd=repo_dir)
```

```python
COMMANDS = {
    "sync": (cmd_sync, "Clone or update all repos defined in .repos.json"),
    "publish-dev-image": (cmd_publish_dev_image, "Publish a configured dev Docker image for a repo"),
}
```

- [ ] **Step 4: Re-run the targeted unittest command and verify GREEN**

Run: `cd /home/wang_hongqi/Documents/work/zlink-cloudtech/scaffold-aicoding && python3 -m unittest tests.test_repos`

Expected: PASS for existing sync behavior and the new publish delegation coverage.

### Task 3: Document the manual dev publish flow and run focused verification

**Files:**
- Modify: `repos/agent-skills/docs/ci-cd.md`
- Modify: `repos/agent-skills/docs/dev.md`
- Modify: `scaffold-aicoding/AGENTS.md` or another root-facing doc if command discoverability needs an update

- [ ] **Step 1: Update docs with the exact manual commands**

```md
## Manual dev Docker publish

From `agent-skills`:

```bash
pnpm docker:dev -- repo.zlinkcloudtech.com/library/skills-registry
```

From `scaffold-aicoding`:

```bash
python3 scripts/repos.py publish-dev-image agent-skills
```

The published image tag is exactly the synchronized repo version, for example:

```text
repo.zlinkcloudtech.com/library/skills-registry:1.2.3-dev-deadbeef
```
```

- [ ] **Step 2: Run the focused documentation-adjacent verification commands**

Run: `cd /home/wang_hongqi/Documents/work/zlink-cloudtech/scaffold-aicoding/repos/agent-skills && pnpm exec vitest run tests/integration/versioning.test.ts`

Expected: PASS

Run: `cd /home/wang_hongqi/Documents/work/zlink-cloudtech/scaffold-aicoding && python3 -m unittest tests.test_repos`

Expected: PASS

- [ ] **Step 3: Run one cross-repo final verification pass**

Run: `cd /home/wang_hongqi/Documents/work/zlink-cloudtech/scaffold-aicoding/repos/agent-skills && pnpm exec markdownlint-cli2 docs/ci-cd.md docs/dev.md`

Expected: PASS

Run: `cd /home/wang_hongqi/Documents/work/zlink-cloudtech/scaffold-aicoding && python3 -m unittest tests.test_repos`

Expected: PASS
