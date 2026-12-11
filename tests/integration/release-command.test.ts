import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { execFileSync, spawnSync, type SpawnSyncReturns } from "node:child_process";
import { fileURLToPath } from "node:url";
import { describe, it, expect } from "vitest";

/**
 * Integration tests for `pnpm release` (scripts/release.sh) and the changelog
 * generator it uses (scripts/changelog.mjs).
 *
 * Each test builds a throwaway git repository that mirrors the release-relevant
 * part of this repo: VERSION, the synced manifests, scripts/version.sh,
 * scripts/release.sh, scripts/changelog.mjs and .npmrc. The real pnpm version
 * command runs inside it, so the tests exercise the same lifecycle hook path a
 * developer uses.
 */

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(__dirname, "../..");

const COPIED_FILES = [
  path.join("scripts", "version.sh"),
  path.join("scripts", "release.sh"),
  path.join("scripts", "changelog.mjs"),
  path.join("backend", "package.json"),
  path.join("cli", "package.json"),
  path.join("cli", "src", "index.ts"),
  path.join("charts", "skills-registry", "Chart.yaml"),
  path.join("skills.local", "skillkit-update-protocol-guide", "SKILL.md"),
  path.join("skills", "skillkit-guide", "SKILL.md"),
];

// pnpm keeps its cache under $HOME; point HOME outside the fixture repository
// so `git status` stays clean during a release.
const fixtureHomes = new Map<string, string>();

function fixtureHome(root: string): string {
  const existing = fixtureHomes.get(root);
  if (existing) return existing;

  const home = fs.mkdtempSync(path.join(os.tmpdir(), "release-home-"));
  fixtureHomes.set(root, home);
  return home;
}

function fixtureEnv(root: string): NodeJS.ProcessEnv {
  const home = fixtureHome(root);
  return {
    ...process.env,
    GIT_CONFIG_NOSYSTEM: "1",
    HOME: home,
    XDG_CONFIG_HOME: home,
    HUSKY: "0",
    GIT_TERMINAL_PROMPT: "0",
  };
}

function runGit(root: string, args: string[]): string {
  return execFileSync(
    "git",
    ["-c", "commit.gpgsign=false", "-c", "core.hooksPath=/dev/null", ...args],
    { cwd: root, env: fixtureEnv(root), encoding: "utf8" },
  ).trim();
}

function makeFixture(version = "1.2.3", buildNum = 1000): string {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "release-command-"));

  for (const relativePath of COPIED_FILES) {
    const target = path.join(root, relativePath);
    fs.mkdirSync(path.dirname(target), { recursive: true });
    fs.copyFileSync(path.join(REPO_ROOT, relativePath), target);
  }

  fs.writeFileSync(
    path.join(root, "package.json"),
    `${JSON.stringify(
      {
        name: "release-command-fixture",
        version,
        scripts: {
          release: "bash scripts/release.sh",
          version: "bash scripts/version.sh adopt",
        },
      },
      null,
      2,
    )}\n`,
  );
  fs.writeFileSync(path.join(root, ".npmrc"), "message=chore: release v%s\ntag-version-prefix=v\n");
  fs.writeFileSync(path.join(root, "VERSION"), `VERSION=${version}\nBUILD_NUM=${buildNum}\n`);

  execFileSync("bash", [path.join(root, "scripts", "version.sh"), "sync"], {
    cwd: root,
    env: fixtureEnv(root),
    stdio: "pipe",
  });

  runGit(root, ["init", "-q", "-b", "main"]);
  runGit(root, ["config", "user.name", "Release Test"]);
  runGit(root, ["config", "user.email", "release-test@example.com"]);
  runGit(root, ["add", "."]);
  runGit(root, ["commit", "-q", "-m", "fixture baseline"]);
  runGit(root, ["tag", `v${version}`]);

  return root;
}

function addCommit(root: string, subject: string): void {
  runGit(root, ["commit", "-q", "--allow-empty", "-m", subject]);
}

function runRelease(
  root: string,
  args: string[],
  options: { env?: NodeJS.ProcessEnv } = {},
): SpawnSyncReturns<string> {
  return spawnSync("bash", [path.join(root, "scripts", "release.sh"), ...args], {
    cwd: root,
    env: { ...fixtureEnv(root), ...options.env },
    encoding: "utf8",
    input: "",
  });
}

function runChangelog(root: string, args: string[]): SpawnSyncReturns<string> {
  return spawnSync("node", [path.join(root, "scripts", "changelog.mjs"), ...args], {
    cwd: root,
    env: fixtureEnv(root),
    encoding: "utf8",
    input: "",
  });
}

function readVersionState(root: string): { version: string; buildNum: number } {
  const raw = fs.readFileSync(path.join(root, "VERSION"), "utf8");
  const versionMatch = raw.match(/^VERSION=(.+)$/m);
  const buildNumMatch = raw.match(/^BUILD_NUM=(\d+)$/m);
  if (!versionMatch || !buildNumMatch) throw new Error("invalid VERSION file");
  return { version: versionMatch[1].trim(), buildNum: Number(buildNumMatch[1]) };
}

function readPackageVersion(root: string, relativePath: string): string {
  const pkg = JSON.parse(fs.readFileSync(path.join(root, relativePath), "utf8")) as {
    version: string;
  };
  return pkg.version;
}

function expectSyncedVersion(root: string, version: string): void {
  expect(readVersionState(root).version).toBe(version);
  expect(readPackageVersion(root, "package.json")).toBe(version);
  expect(readPackageVersion(root, path.join("backend", "package.json"))).toBe(version);
  expect(readPackageVersion(root, path.join("cli", "package.json"))).toBe(version);

  const cliIndex = fs.readFileSync(path.join(root, "cli", "src", "index.ts"), "utf8");
  expect(cliIndex).toContain(`.version("${version}")`);

  const chart = fs.readFileSync(path.join(root, "charts", "skills-registry", "Chart.yaml"), "utf8");
  expect(chart).toMatch(new RegExp(`^version: ${version.replace(/\./g, "\\.")}$`, "m"));
  expect(chart).toMatch(new RegExp(`^appVersion: "${version.replace(/\./g, "\\.")}"$`, "m"));

  for (const relativePath of [
    path.join("skills.local", "skillkit-update-protocol-guide", "SKILL.md"),
    path.join("skills", "skillkit-guide", "SKILL.md"),
  ]) {
    const manifest = fs.readFileSync(path.join(root, relativePath), "utf8");
    expect(manifest).toMatch(new RegExp(`^[ \\t]+version: ${version.replace(/\./g, "\\.")}$`, "m"));
  }
}

function committedFiles(root: string): string[] {
  return runGit(root, ["show", "--name-only", "--pretty=format:", "HEAD"])
    .split("\n")
    .filter(Boolean);
}

describe("scripts/release.sh", () => {
  it("bumps, writes the changelog, commits and tags in one command", () => {
    const root = makeFixture();
    addCommit(root, "feat: add widget");
    addCommit(root, "fixbug: repair gadget");

    const result = runRelease(root, ["patch", "--yes"]);

    expect(result.status, result.stderr).toBe(0);
    expect(readVersionState(root)).toEqual({ version: "1.2.4", buildNum: 1001 });
    expectSyncedVersion(root, "1.2.4");

    const changelog = fs.readFileSync(path.join(root, "CHANGELOG.md"), "utf8");
    expect(changelog).toContain("## [1.2.4]");
    expect(changelog).toContain("### Features");
    expect(changelog).toContain("- add widget");
    expect(changelog).toContain("### Bug Fixes");
    expect(changelog).toContain("- repair gadget");

    expect(runGit(root, ["log", "-1", "--pretty=%s"])).toBe("chore: release v1.2.4");
    expect(runGit(root, ["tag", "--list", "v1.2.4"])).toBe("v1.2.4");
    expect(runGit(root, ["cat-file", "-t", "v1.2.4"])).toBe("tag");
    expect(runGit(root, ["status", "--porcelain"])).toBe("");

    expect(committedFiles(root)).toEqual(
      expect.arrayContaining([
        "CHANGELOG.md",
        "VERSION",
        "package.json",
        "backend/package.json",
        "cli/package.json",
        "cli/src/index.ts",
        "charts/skills-registry/Chart.yaml",
        "skills.local/skillkit-update-protocol-guide/SKILL.md",
        "skills/skillkit-guide/SKILL.md",
      ]),
    );

    expect(result.stdout).toContain("pushed: no");
  });

  it("pushes the commit and tag only when --push is given", () => {
    const root = makeFixture();
    addCommit(root, "feat: ship it");

    const remote = fs.mkdtempSync(path.join(os.tmpdir(), "release-remote-"));
    runGit(remote, ["init", "-q", "--bare"]);
    runGit(root, ["remote", "add", "origin", remote]);
    runGit(root, ["push", "-q", "-u", "origin", "main"]);

    const result = runRelease(root, ["patch", "--yes", "--push"]);

    expect(result.status, result.stderr).toBe(0);
    expect(result.stdout).toContain("pushed: yes");
    expect(runGit(remote, ["tag", "--list"])).toBe("v1.2.4");
    expect(runGit(remote, ["rev-parse", "main"])).toBe(runGit(root, ["rev-parse", "HEAD"]));
  });

  it("refuses a dirty worktree before writing anything", () => {
    const root = makeFixture();
    const headBefore = runGit(root, ["rev-parse", "HEAD"]);
    fs.writeFileSync(path.join(root, "untracked.txt"), "dirty\n");

    const result = runRelease(root, ["patch", "--yes"]);

    expect(result.status).not.toBe(0);
    expect(result.stderr).toContain("working tree is not clean");
    expect(readVersionState(root).version).toBe("1.2.3");
    expect(runGit(root, ["rev-parse", "HEAD"])).toBe(headBefore);
    expect(runGit(root, ["tag", "--list", "v1.2.4"])).toBe("");
  });

  it("refuses when the release tag already exists", () => {
    const root = makeFixture();
    runGit(root, ["tag", "v1.2.4"]);

    const result = runRelease(root, ["patch", "--yes"]);

    expect(result.status).not.toBe(0);
    expect(result.stderr).toContain("already exists");
    expect(readVersionState(root).version).toBe("1.2.3");
    expect(runGit(root, ["log", "-1", "--pretty=%s"])).toBe("fixture baseline");
  });

  it("refuses a tag that already exists on origin", () => {
    const root = makeFixture();
    const remote = fs.mkdtempSync(path.join(os.tmpdir(), "release-remote-"));
    runGit(remote, ["init", "-q", "--bare"]);
    runGit(root, ["remote", "add", "origin", remote]);
    runGit(root, ["tag", "v1.2.4"]);
    runGit(root, ["push", "-q", "origin", "v1.2.4"]);
    runGit(root, ["tag", "-d", "v1.2.4"]);

    const result = runRelease(root, ["patch", "--yes"]);

    expect(result.status).not.toBe(0);
    expect(result.stderr).toContain("already exists on origin");
    expect(readVersionState(root).version).toBe("1.2.3");
  });

  it("rolls the bump back when the release commit fails", () => {
    const root = makeFixture();
    const hook = path.join(root, ".git", "hooks", "pre-commit");
    fs.writeFileSync(hook, "#!/usr/bin/env bash\nexit 1\n", { mode: 0o755 });
    const headBefore = runGit(root, ["rev-parse", "HEAD"]);

    const result = runRelease(root, ["patch", "--yes"]);

    expect(result.status).not.toBe(0);
    expect(result.stderr).toContain("Rolling back");
    expect(readVersionState(root)).toEqual({ version: "1.2.3", buildNum: 1000 });
    expect(runGit(root, ["rev-parse", "HEAD"])).toBe(headBefore);
    expect(runGit(root, ["tag", "--list", "v1.2.4"])).toBe("");
    expect(runGit(root, ["status", "--porcelain"])).toBe("");
    expect(fs.existsSync(path.join(root, "CHANGELOG.md"))).toBe(false);
  });

  it("skips local hooks with --no-verify", () => {
    const root = makeFixture();
    const hook = path.join(root, ".git", "hooks", "pre-commit");
    fs.writeFileSync(hook, "#!/usr/bin/env bash\nexit 1\n", { mode: 0o755 });

    const result = runRelease(root, ["patch", "--yes", "--no-verify"]);

    expect(result.status, result.stderr).toBe(0);
    expect(runGit(root, ["tag", "--list", "v1.2.4"])).toBe("v1.2.4");
  });

  it("refuses a version that is already released", () => {
    const root = makeFixture();

    const result = runRelease(root, ["1.2.3", "--yes"]);

    expect(result.status).not.toBe(0);
    expect(result.stderr).toContain("already the current release");
    expect(readVersionState(root).version).toBe("1.2.3");
  });

  it("refuses to run without --yes when stdin is not a terminal", () => {
    const root = makeFixture();

    const result = runRelease(root, ["patch"]);

    expect(result.status).not.toBe(0);
    expect(result.stderr).toContain("--yes");
    expect(readVersionState(root).version).toBe("1.2.3");
  });

  it("prints the plan without changing anything on --dry-run", () => {
    const root = makeFixture();
    addCommit(root, "feat: add widget");

    const result = runRelease(root, ["minor", "--dry-run"]);

    expect(result.status, result.stderr).toBe(0);
    expect(result.stdout).toContain("1.3.0");
    expect(result.stdout).toContain("## [1.3.0]");
    expect(result.stdout).toContain("Dry run");
    expect(readVersionState(root).version).toBe("1.2.3");
    expect(fs.existsSync(path.join(root, "CHANGELOG.md"))).toBe(false);
    expect(runGit(root, ["tag", "--list"])).toBe("v1.2.3");
  });

  it("releases an explicit version", () => {
    const root = makeFixture();

    const result = runRelease(root, ["2.0.0", "--yes"]);

    expect(result.status, result.stderr).toBe(0);
    expect(readVersionState(root).version).toBe("2.0.0");
    expect(runGit(root, ["tag", "--list", "v2.0.0"])).toBe("v2.0.0");
    expect(fs.readFileSync(path.join(root, "CHANGELOG.md"), "utf8")).toContain("## [2.0.0]");
  });

  it("skips the changelog with --no-changelog", () => {
    const root = makeFixture();

    const result = runRelease(root, ["patch", "--yes", "--no-changelog"]);

    expect(result.status, result.stderr).toBe(0);
    expect(fs.existsSync(path.join(root, "CHANGELOG.md"))).toBe(false);
    expect(committedFiles(root)).not.toContain("CHANGELOG.md");
  });

  it("uses the commit message template from .npmrc", () => {
    const root = makeFixture();
    fs.writeFileSync(
      path.join(root, ".npmrc"),
      "message=chore(release): v%s\ntag-version-prefix=v\n",
    );
    runGit(root, ["add", ".npmrc"]);
    runGit(root, ["commit", "-q", "-m", "chore: adjust release template"]);

    const result = runRelease(root, ["patch", "--yes"]);

    expect(result.status, result.stderr).toBe(0);
    expect(runGit(root, ["log", "-1", "--pretty=%s"])).toBe("chore(release): v1.2.4");
  });

  it("prints usage on --help without touching the repository", () => {
    const root = makeFixture();

    const result = runRelease(root, ["--help"]);

    expect(result.status).toBe(0);
    expect(result.stdout).toContain("Usage:");
    expect(result.stdout).toContain("--push");
    expect(readVersionState(root).version).toBe("1.2.3");
  });
});

describe("scripts/changelog.mjs", () => {
  it("groups conventional commits into ordered sections and skips release commits", () => {
    const root = makeFixture();
    addCommit(root, "chore: release v1.2.3");
    addCommit(root, "fixbug: repair gadget");
    addCommit(root, "feat(cli): add widget");
    addCommit(root, "docs: describe widget");

    const result = runChangelog(root, ["--version", "1.2.4", "--date", "2026-12-11", "--print"]);

    expect(result.status, result.stderr).toBe(0);
    const entry = result.stdout;
    expect(entry).toContain("## [1.2.4] - 2026-12-11");

    const features = entry.indexOf("### Features");
    const fixes = entry.indexOf("### Bug Fixes");
    const docs = entry.indexOf("### Documentation");
    expect(features).toBeGreaterThan(-1);
    expect(features).toBeLessThan(fixes);
    expect(fixes).toBeLessThan(docs);

    expect(entry).toContain("- **cli:** add widget");
    expect(entry).not.toContain("release v1.2.3");
  });

  it("lists breaking changes first", () => {
    const root = makeFixture();
    addCommit(root, "feat!: drop node 18 support");

    const result = runChangelog(root, ["--version", "1.2.4", "--date", "2026-12-11"]);

    expect(result.status, result.stderr).toBe(0);
    expect(result.stdout).toContain("### Breaking Changes");
    expect(result.stdout).toContain("- drop node 18 support");
    expect(result.stdout.indexOf("### Breaking Changes")).toBeLessThan(
      result.stdout.indexOf("### Features"),
    );
  });

  it("records an explicit empty range", () => {
    const root = makeFixture();

    const result = runChangelog(root, [
      "--version",
      "1.2.4",
      "--date",
      "2026-12-11",
      "--from",
      "HEAD",
    ]);

    expect(result.status, result.stderr).toBe(0);
    expect(result.stdout).toContain("- No changes recorded since HEAD.");
  });

  it("replaces the same release section instead of duplicating it", () => {
    const root = makeFixture();
    addCommit(root, "feat: add widget");

    runChangelog(root, ["--version", "1.2.4", "--date", "2026-12-11", "--write"]);
    runChangelog(root, ["--version", "1.2.4", "--date", "2026-12-11", "--write"]);

    const changelog = fs.readFileSync(path.join(root, "CHANGELOG.md"), "utf8");
    expect(changelog.match(/## \[1\.2\.4\]/g)).toHaveLength(1);
  });

  it("keeps the newest release at the top of the file", () => {
    const root = makeFixture();
    addCommit(root, "feat: add widget");

    runChangelog(root, ["--version", "1.2.4", "--date", "2026-12-11", "--write"]);
    runChangelog(root, ["--version", "1.2.5", "--date", "2026-12-12", "--write"]);

    const changelog = fs.readFileSync(path.join(root, "CHANGELOG.md"), "utf8");
    expect(changelog.indexOf("## [1.2.5]")).toBeGreaterThan(-1);
    expect(changelog.indexOf("## [1.2.5]")).toBeLessThan(changelog.indexOf("## [1.2.4]"));
  });

  it("rejects a non-release version", () => {
    const root = makeFixture();

    const result = runChangelog(root, ["--version", "1.2.3-rc.1"]);

    expect(result.status).not.toBe(0);
    expect(result.stderr).toContain("release version");
  });

  it("generates a file that passes the repo prettier config", () => {
    const root = makeFixture();
    addCommit(root, "feat(cli): add widget");
    addCommit(root, "fixbug: repair gadget");

    runChangelog(root, ["--version", "1.2.4", "--date", "2026-12-11", "--write"]);

    const prettier = path.join(REPO_ROOT, "node_modules", ".bin", "prettier");
    const result = spawnSync(
      prettier,
      [
        "--check",
        "--config",
        path.join(REPO_ROOT, ".prettierrc.json"),
        path.join(root, "CHANGELOG.md"),
      ],
      { encoding: "utf8" },
    );
    expect(result.status, result.stderr).toBe(0);
  });
});

describe("release entry point wiring", () => {
  it("exposes pnpm release through the root package.json", () => {
    const pkg = JSON.parse(fs.readFileSync(path.join(REPO_ROOT, "package.json"), "utf8")) as {
      scripts: Record<string, string>;
    };
    expect(pkg.scripts.release).toBe("bash scripts/release.sh");
    expect(pkg.scripts.version).toBe("bash scripts/version.sh adopt");
  });

  it("keeps the release scripts executable", () => {
    for (const relativePath of [
      path.join("scripts", "release.sh"),
      path.join("scripts", "changelog.mjs"),
    ]) {
      const mode = fs.statSync(path.join(REPO_ROOT, relativePath)).mode;
      expect(mode & 0o111, relativePath).not.toBe(0);
    }
  });

  it("documents the one-command release", () => {
    expect(fs.readFileSync(path.join(REPO_ROOT, "AGENTS.md"), "utf8")).toContain("pnpm release");
    expect(fs.readFileSync(path.join(REPO_ROOT, "docs", "ci-cd.md"), "utf8")).toContain(
      "pnpm release",
    );
    expect(fs.readFileSync(path.join(REPO_ROOT, "docs", "dev.md"), "utf8")).toContain(
      "pnpm release",
    );
  });
});
