import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { describe, it, expect } from "vitest";
import yaml from "js-yaml";

/**
 * Tests for the unified versioning strategy (docs/ci-cd.md).
 *
 * VERSION is the single source of truth. All synced version surfaces must match it:
 *   backend/package.json  →  version
 *   cli/package.json      →  version
 *   Chart.yaml            →  appVersion (and version must be valid semver)
 *   skills.local/.../SKILL.md → frontmatter version
 *
 * Also unit-tests the patch bump arithmetic mirrored in version-bump.sh.
 */

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(__dirname, "../..");
const ROOT_PACKAGE_JSON = path.join(REPO_ROOT, "package.json");
const VERSION_FILE = path.join(REPO_ROOT, "VERSION");
const BACKEND_PKG = path.join(REPO_ROOT, "backend", "package.json");
const CLI_PKG = path.join(REPO_ROOT, "cli", "package.json");
const CLI_INDEX = path.join(REPO_ROOT, "cli", "src", "index.ts");
const CHART_YAML = path.join(REPO_ROOT, "charts", "skills-registry", "Chart.yaml");
const TEMPLATE_CLI_INDEX = path.join(
  REPO_ROOT,
  "skills",
  "zlink-cloudtech",
  "node-cli-playbook",
  "assets",
  "templates",
  "cli-index.ts",
);
const LOCAL_SKILL_MANIFEST = path.join(
  REPO_ROOT,
  "skills.local",
  "skillkit-update-protocol-guide",
  "SKILL.md",
);
const VERSION_RE = /^\d+\.\d+\.\d+(?:-dev-[0-9a-f]{8})?$/;
const DEV_VERSION_RE = /^\d+\.\d+\.\d+-dev-[0-9a-f]{8}$/;

function copyFixtureFile(fixtureRoot: string, relativePath: string): void {
  fs.copyFileSync(path.join(REPO_ROOT, relativePath), path.join(fixtureRoot, relativePath));
}

function readVersion(): string {
  return fs.readFileSync(VERSION_FILE, "utf8").trim();
}

function bumpPatch(version: string): string {
  const releaseVersion = version.replace(/-dev-[0-9a-f]{8}$/, "");
  const [major, minor, patch] = releaseVersion.split(".").map(Number);
  return `${major}.${minor}.${patch + 1}`;
}

function readProgramVersion(filePath: string): string | undefined {
  const match = fs.readFileSync(filePath, "utf8").match(/\.version\("([^"]+)"\)/);
  return match?.[1];
}

function readPackageVersion(filePath: string): string {
  const pkg = JSON.parse(fs.readFileSync(filePath, "utf8")) as { version: string };
  return pkg.version;
}

function readSkillManifestVersion(filePath: string): string | undefined {
  const match = fs.readFileSync(filePath, "utf8").match(/^version:\s*(.+)$/m);
  return match?.[1]?.trim();
}

function readRootScript(command: string): string | undefined {
  const pkg = JSON.parse(fs.readFileSync(ROOT_PACKAGE_JSON, "utf8")) as {
    scripts?: Record<string, string>;
  };
  return pkg.scripts?.[command];
}

function readChartVersions(filePath: string): { version: string; appVersion: string } {
  const chart = yaml.load(fs.readFileSync(filePath, "utf8")) as Record<string, unknown>;
  return {
    version: String(chart.version),
    appVersion: String(chart.appVersion),
  };
}

function expectVersionState(fixtureRoot: string, version: string): void {
  expect(fs.readFileSync(path.join(fixtureRoot, "VERSION"), "utf8").trim()).toBe(version);
  expect(readPackageVersion(path.join(fixtureRoot, "backend", "package.json"))).toBe(version);
  expect(readPackageVersion(path.join(fixtureRoot, "cli", "package.json"))).toBe(version);
  expect(readProgramVersion(path.join(fixtureRoot, "cli", "src", "index.ts"))).toBe(version);
  expect(
    readProgramVersion(
      path.join(
        fixtureRoot,
        "skills",
        "zlink-cloudtech",
        "node-cli-playbook",
        "assets",
        "templates",
        "cli-index.ts",
      ),
    ),
  ).toBe(version);
  expect(
    readSkillManifestVersion(
      path.join(
        fixtureRoot,
        "skills.local",
        "skillkit-update-protocol-guide",
        "SKILL.md",
      ),
    ),
  ).toBe(version);

  const chartVersions = readChartVersions(
    path.join(fixtureRoot, "charts", "skills-registry", "Chart.yaml"),
  );
  expect(chartVersions.version).toBe(version);
  expect(chartVersions.appVersion).toBe(version);
}

function writePackageVersion(filePath: string, version: string): void {
  const pkg = JSON.parse(fs.readFileSync(filePath, "utf8")) as { version: string };
  pkg.version = version;
  fs.writeFileSync(filePath, `${JSON.stringify(pkg, null, 2)}\n`);
}

function writeProgramVersion(filePath: string, version: string): void {
  const content = fs.readFileSync(filePath, "utf8");
  fs.writeFileSync(filePath, content.replace(/\.version\("([^"]+)"\)/, `.version("${version}")`));
}

function writeChartVersions(filePath: string, version: string): void {
  const content = fs.readFileSync(filePath, "utf8");
  fs.writeFileSync(
    filePath,
    content
      .replace(/^version: .*$/m, `version: ${version}`)
      .replace(/^appVersion: .*$/m, `appVersion: "${version}"`),
  );
}

function writeSkillManifestVersion(filePath: string, version: string): void {
  const content = fs.readFileSync(filePath, "utf8");
  fs.writeFileSync(filePath, content.replace(/^version:\s*.*$/m, `version: ${version}`));
}

function writeFixtureVersionState(fixtureRoot: string, version: string): void {
  fs.writeFileSync(path.join(fixtureRoot, "VERSION"), `${version}\n`);
  writePackageVersion(path.join(fixtureRoot, "backend", "package.json"), version);
  writePackageVersion(path.join(fixtureRoot, "cli", "package.json"), version);
  writeProgramVersion(path.join(fixtureRoot, "cli", "src", "index.ts"), version);
  writeProgramVersion(
    path.join(
      fixtureRoot,
      "skills",
      "zlink-cloudtech",
      "node-cli-playbook",
      "assets",
      "templates",
      "cli-index.ts",
    ),
    version,
  );
  writeSkillManifestVersion(
    path.join(fixtureRoot, "skills.local", "skillkit-update-protocol-guide", "SKILL.md"),
    version,
  );
  writeChartVersions(path.join(fixtureRoot, "charts", "skills-registry", "Chart.yaml"), version);
}

function copyVersionDevScriptToFixture(fixtureRoot: string): void {
  const relativePath = path.join("scripts", "version-dev.sh");
  const sourcePath = path.join(REPO_ROOT, relativePath);

  if (!fs.existsSync(sourcePath)) {
    throw new Error("Dev version workflow test requires scripts/version-dev.sh to exist");
  }

  copyFixtureFile(fixtureRoot, relativePath);
}

function copyBuildDevImageScriptToFixture(fixtureRoot: string): void {
  const relativePath = path.join("scripts", "build-dev-image.sh");
  const sourcePath = path.join(REPO_ROOT, relativePath);

  if (!fs.existsSync(sourcePath)) {
    throw new Error("Dev image workflow test requires scripts/build-dev-image.sh to exist");
  }

  copyFixtureFile(fixtureRoot, relativePath);
}

function installFakeDocker(fixtureRoot: string): void {
  const binDir = path.join(fixtureRoot, "bin");
  const dockerPath = path.join(binDir, "docker");
  const logPath = path.join(fixtureRoot, ".docker-log");

  fs.mkdirSync(binDir, { recursive: true });
  fs.writeFileSync(
    dockerPath,
    `#!/usr/bin/env bash
set -euo pipefail
printf '%s\n' "$*" >> ${JSON.stringify(logPath)}
`,
    { mode: 0o755 },
  );
}

function installFakePnpm(fixtureRoot: string): void {
  const binDir = path.join(fixtureRoot, "bin");
  const pnpmPath = path.join(binDir, "pnpm");
  const logPath = path.join(fixtureRoot, ".pnpm-log");

  fs.mkdirSync(binDir, { recursive: true });
  fs.writeFileSync(
    pnpmPath,
    `#!/usr/bin/env bash
set -euo pipefail
printf '%s\n' "$*" >> ${JSON.stringify(logPath)}
if [[ "\${1:-}" == "version:dev" ]]; then
  exec bash "$PWD/scripts/version-dev.sh"
fi
echo "unexpected pnpm invocation: $*" >&2
exit 1
`,
    { mode: 0o755 },
  );
}

function readFakeDockerLog(fixtureRoot: string): string {
  const logPath = path.join(fixtureRoot, ".docker-log");
  return fs.existsSync(logPath) ? fs.readFileSync(logPath, "utf8") : "";
}

function readFakePnpmLog(fixtureRoot: string): string {
  const logPath = path.join(fixtureRoot, ".pnpm-log");
  return fs.existsSync(logPath) ? fs.readFileSync(logPath, "utf8") : "";
}

function fixtureEnv(fixtureRoot: string): NodeJS.ProcessEnv {
  return {
    ...process.env,
    PATH: `${path.join(fixtureRoot, "bin")}${path.delimiter}${process.env.PATH ?? ""}`,
  };
}

function runFixtureGit(fixtureRoot: string, args: string[]): void {
  execFileSync(
    "git",
    ["-c", "commit.gpgsign=false", "-c", "core.hooksPath=/dev/null", ...args],
    {
      cwd: fixtureRoot,
      env: {
        ...process.env,
        GIT_CONFIG_NOSYSTEM: "1",
        HOME: fixtureRoot,
        HUSKY: "0",
        XDG_CONFIG_HOME: fixtureRoot,
      },
      stdio: "pipe",
    },
  );
}

function readFixtureGitStdout(fixtureRoot: string, args: string[]): string {
  return execFileSync("git", args, {
    cwd: fixtureRoot,
    env: {
      ...process.env,
      GIT_CONFIG_NOSYSTEM: "1",
      HOME: fixtureRoot,
      HUSKY: "0",
      XDG_CONFIG_HOME: fixtureRoot,
    },
    stdio: "pipe",
  })
    .toString()
    .trim();
}

function initializeFixtureGitRepo(fixtureRoot: string): void {
  runFixtureGit(fixtureRoot, ["init"]);
  runFixtureGit(fixtureRoot, ["config", "user.name", "Version Test"]);
  runFixtureGit(fixtureRoot, ["config", "user.email", "version-test@example.com"]);
  runFixtureGit(fixtureRoot, ["add", "."]);
  runFixtureGit(fixtureRoot, ["commit", "-m", "fixture baseline"]);
}

function makeVersionSyncFixture(): string {
  const fixtureRoot = fs.mkdtempSync(path.join(os.tmpdir(), "agent-skills-version-sync-"));

  for (const dir of [
    "scripts",
    "backend",
    path.join("cli", "src"),
    path.join("charts", "skills-registry"),
    path.join("skills", "zlink-cloudtech", "node-cli-playbook", "assets", "templates"),
    path.join("skills.local", "skillkit-update-protocol-guide"),
  ]) {
    fs.mkdirSync(path.join(fixtureRoot, dir), { recursive: true });
  }

  const filesToCopy = [
    "VERSION",
    path.join("scripts", "version-sync.sh"),
    path.join("scripts", "check-versions.sh"),
    path.join("scripts", "version-bump.sh"),
    path.join("backend", "package.json"),
    path.join("cli", "package.json"),
    path.join("cli", "src", "index.ts"),
    path.join("charts", "skills-registry", "Chart.yaml"),
    path.join(
      "skills",
      "zlink-cloudtech",
      "node-cli-playbook",
      "assets",
      "templates",
      "cli-index.ts",
    ),
    path.join("skills.local", "skillkit-update-protocol-guide", "SKILL.md"),
  ];

  for (const relativePath of filesToCopy) {
    copyFixtureFile(fixtureRoot, relativePath);
  }

  return fixtureRoot;
}

// ── VERSION file ──────────────────────────────────────────────────────────────

describe("VERSION file", () => {
  it("exists at repo root", () => {
    expect(fs.existsSync(VERSION_FILE)).toBe(true);
  });

  it("contains a valid release or dev version", () => {
    expect(readVersion()).toMatch(VERSION_RE);
  });
});

describe("root version commands", () => {
  it("exposes pnpm version:bump as a local auto-commit workflow", () => {
    expect(readRootScript("version:bump")).toBe("bash scripts/version-bump.sh --local-commit");
  });

  it("exposes pnpm version:preview as a dry-run workflow", () => {
    expect(readRootScript("version:preview")).toBe("bash scripts/version-bump.sh --preview");
  });
});

// ── Cross-manifest consistency ────────────────────────────────────────────────

describe("version consistency across manifests", () => {
  it("backend/package.json matches VERSION", () => {
    const version = readVersion();
    const { version: pkgVersion } = JSON.parse(
      fs.readFileSync(path.join(REPO_ROOT, "backend", "package.json"), "utf8"),
    ) as { version: string };
    expect(pkgVersion).toBe(version);
  });

  it("cli/package.json matches VERSION", () => {
    const version = readVersion();
    const { version: pkgVersion } = JSON.parse(
      fs.readFileSync(path.join(REPO_ROOT, "cli", "package.json"), "utf8"),
    ) as { version: string };
    expect(pkgVersion).toBe(version);
  });

  it("Chart.yaml appVersion matches VERSION", () => {
    const version = readVersion();
    const chart = yaml.load(fs.readFileSync(CHART_YAML, "utf8")) as Record<string, unknown>;
    expect(String(chart.appVersion)).toBe(version);
  });

  it("skills.local skill manifest version matches VERSION", () => {
    expect(readSkillManifestVersion(LOCAL_SKILL_MANIFEST)).toBe(readVersion());
  });

  it("Chart.yaml version is a valid release or dev version", () => {
    const chart = yaml.load(fs.readFileSync(CHART_YAML, "utf8")) as Record<string, unknown>;
    expect(String(chart.version)).toMatch(VERSION_RE);
  });

  it("version-sync.sh also updates the node-cli-playbook template CLI version", () => {
    const fixtureRoot = makeVersionSyncFixture();
    const fixtureVersion = "9.8.7";
    const fixtureTemplate = path.join(
      fixtureRoot,
      "skills",
      "zlink-cloudtech",
      "node-cli-playbook",
      "assets",
      "templates",
      "cli-index.ts",
    );

    fs.writeFileSync(path.join(fixtureRoot, "VERSION"), `${fixtureVersion}\n`);

    execFileSync("bash", [path.join(fixtureRoot, "scripts", "version-sync.sh")], {
      cwd: fixtureRoot,
      stdio: "pipe",
    });

    expect(readProgramVersion(fixtureTemplate)).toBe(fixtureVersion);
  });

  it("check-versions.sh fails when the node-cli-playbook template CLI version drifts", () => {
    const fixtureRoot = makeVersionSyncFixture();
    const fixtureVersion = "9.8.7";
    const fixtureTemplate = path.join(
      fixtureRoot,
      "skills",
      "zlink-cloudtech",
      "node-cli-playbook",
      "assets",
      "templates",
      "cli-index.ts",
    );

    fs.writeFileSync(path.join(fixtureRoot, "VERSION"), `${fixtureVersion}\n`);
    execFileSync("bash", [path.join(fixtureRoot, "scripts", "version-sync.sh")], {
      cwd: fixtureRoot,
      stdio: "pipe",
    });

    writeProgramVersion(fixtureTemplate, "0.0.1");

    expect(() =>
      execFileSync("bash", [path.join(fixtureRoot, "scripts", "check-versions.sh")], {
        cwd: fixtureRoot,
        stdio: "pipe",
      }),
    ).toThrow();
  });

  it("check-versions.sh fails when the local skill manifest version drifts", () => {
    const fixtureRoot = makeVersionSyncFixture();
    const fixtureVersion = "9.8.7";
    const fixtureManifest = path.join(
      fixtureRoot,
      "skills.local",
      "skillkit-update-protocol-guide",
      "SKILL.md",
    );

    fs.writeFileSync(path.join(fixtureRoot, "VERSION"), `${fixtureVersion}\n`);
    execFileSync("bash", [path.join(fixtureRoot, "scripts", "version-sync.sh")], {
      cwd: fixtureRoot,
      stdio: "pipe",
    });

    writeSkillManifestVersion(fixtureManifest, "0.0.1");

    expect(() =>
      execFileSync("bash", [path.join(fixtureRoot, "scripts", "check-versions.sh")], {
        cwd: fixtureRoot,
        stdio: "pipe",
      }),
    ).toThrow();
  });
});

// ── Patch bump arithmetic (mirrors version-bump.sh logic) ─────────────────────

describe("patch version bump", () => {
  it("creates a ci commit for local version bumps", () => {
    const fixtureRoot = makeVersionSyncFixture();
    const expectedVersion = bumpPatch(
      fs.readFileSync(path.join(fixtureRoot, "VERSION"), "utf8").trim(),
    );

    initializeFixtureGitRepo(fixtureRoot);

    const output = execFileSync(
      "bash",
      [path.join(fixtureRoot, "scripts", "version-bump.sh"), "--local-commit"],
      {
        cwd: fixtureRoot,
        env: {
          ...process.env,
          GIT_CONFIG_NOSYSTEM: "1",
          HOME: fixtureRoot,
          HUSKY: "0",
          XDG_CONFIG_HOME: fixtureRoot,
        },
        stdio: "pipe",
      },
    )
      .toString()
      .trim();

    expect(output).toContain("Committed:");
    expectVersionState(fixtureRoot, expectedVersion);
    expect(readFixtureGitStdout(fixtureRoot, ["log", "-1", "--pretty=%s"])).toBe(
      `ci: bump version to ${expectedVersion}`,
    );
    expect(readFixtureGitStdout(fixtureRoot, ["status", "--short"])).toBe("");
  });

  it("refuses local commit bumps when the worktree is dirty", () => {
    const fixtureRoot = makeVersionSyncFixture();
    const currentVersion = fs.readFileSync(path.join(fixtureRoot, "VERSION"), "utf8").trim();

    initializeFixtureGitRepo(fixtureRoot);
    fs.writeFileSync(path.join(fixtureRoot, "README.tmp"), "dirty\n");

    expect(() =>
      execFileSync(
        "bash",
        [path.join(fixtureRoot, "scripts", "version-bump.sh"), "--local-commit"],
        {
          cwd: fixtureRoot,
          env: {
            ...process.env,
            GIT_CONFIG_NOSYSTEM: "1",
            HOME: fixtureRoot,
            HUSKY: "0",
            XDG_CONFIG_HOME: fixtureRoot,
          },
          stdio: "pipe",
        },
      ),
    ).toThrow(/worktree|dirty|clean/i);

    expect(fs.readFileSync(path.join(fixtureRoot, "VERSION"), "utf8").trim()).toBe(currentVersion);
  });

  it("supports flag-style minor bumps without git operations when --no-commit is set", () => {
    const fixtureRoot = makeVersionSyncFixture();

    writeFixtureVersionState(fixtureRoot, "1.2.3-dev-deadbeef");

    const output = execFileSync(
      "bash",
      [path.join(fixtureRoot, "scripts", "version-bump.sh"), "--minor", "--no-commit"],
      {
        cwd: fixtureRoot,
        stdio: "pipe",
      },
    )
      .toString()
      .trim();

    expect(output).toBe("1.3.0");
    expectVersionState(fixtureRoot, "1.3.0");
  });

  it("prints the next release without mutating files when --preview is set", () => {
    const fixtureRoot = makeVersionSyncFixture();
    const devVersion = "1.2.3-dev-deadbeef";

    writeFixtureVersionState(fixtureRoot, devVersion);

    const output = execFileSync(
      "bash",
      [path.join(fixtureRoot, "scripts", "version-bump.sh"), "--preview"],
      {
        cwd: fixtureRoot,
        stdio: "pipe",
      },
    )
      .toString()
      .trim();

    expect(output).toBe("1.2.4");
    expectVersionState(fixtureRoot, devVersion);
  });

  it("stages the synced node-cli-playbook template during a release bump", () => {
    const fixtureRoot = makeVersionSyncFixture();
    const remoteRoot = fs.mkdtempSync(path.join(os.tmpdir(), "agent-skills-version-remote-"));

    initializeFixtureGitRepo(fixtureRoot);
    execFileSync("git", ["init", "--bare", remoteRoot], {
      cwd: fixtureRoot,
      stdio: "pipe",
    });
    runFixtureGit(fixtureRoot, ["remote", "add", "origin", remoteRoot]);

    execFileSync(
      "bash",
      [path.join(fixtureRoot, "scripts", "version-bump.sh"), "patch", "--push-ref", "main"],
      {
        cwd: fixtureRoot,
        env: {
          ...process.env,
          GIT_CONFIG_NOSYSTEM: "1",
          HOME: fixtureRoot,
          HUSKY: "0",
          XDG_CONFIG_HOME: fixtureRoot,
        },
        stdio: "pipe",
      },
    );

    const status = readFixtureGitStdout(fixtureRoot, ["status", "--short"]);

    expect(status).toBe("");
  });

  it("0.2.0 → 0.2.1", () => {
    expect(bumpPatch("0.2.0")).toBe("0.2.1");
  });

  it("1.9.9 → 1.9.10", () => {
    expect(bumpPatch("1.9.9")).toBe("1.9.10");
  });

  it("0.0.0 → 0.0.1", () => {
    expect(bumpPatch("0.0.0")).toBe("0.0.1");
  });

  it("current VERSION produces a valid semver after bump", () => {
    expect(bumpPatch(readVersion())).toMatch(/^\d+\.\d+\.\d+$/);
  });

  it("patch bump from a dev version produces the next release", () => {
    const fixtureRoot = makeVersionSyncFixture();
    const devVersion = "1.2.3-dev-deadbeef";
    const expectedRelease = "1.2.4";

    writeFixtureVersionState(fixtureRoot, devVersion);

    const output = execFileSync(
      "bash",
      [path.join(fixtureRoot, "scripts", "version-bump.sh"), "patch", "--no-commit"],
      {
        cwd: fixtureRoot,
        stdio: "pipe",
      },
    )
      .toString()
      .trim();

    expect(output).toBe(expectedRelease);
    expectVersionState(fixtureRoot, expectedRelease);
  });

  it("minor bump from a dev version produces the next minor release", () => {
    const fixtureRoot = makeVersionSyncFixture();
    const devVersion = "1.2.3-dev-deadbeef";
    const expectedRelease = "1.3.0";

    writeFixtureVersionState(fixtureRoot, devVersion);

    const output = execFileSync(
      "bash",
      [path.join(fixtureRoot, "scripts", "version-bump.sh"), "minor", "--no-commit"],
      {
        cwd: fixtureRoot,
        stdio: "pipe",
      },
    )
      .toString()
      .trim();

    expect(output).toBe(expectedRelease);
    expectVersionState(fixtureRoot, expectedRelease);
  });

  it("major bump from a dev version produces the next major release", () => {
    const fixtureRoot = makeVersionSyncFixture();
    const devVersion = "1.2.3-dev-deadbeef";
    const expectedRelease = "2.0.0";

    writeFixtureVersionState(fixtureRoot, devVersion);

    const output = execFileSync(
      "bash",
      [path.join(fixtureRoot, "scripts", "version-bump.sh"), "major", "--no-commit"],
      {
        cwd: fixtureRoot,
        stdio: "pipe",
      },
    )
      .toString()
      .trim();

    expect(output).toBe(expectedRelease);
    expectVersionState(fixtureRoot, expectedRelease);
  });

  it("explicit release target from a dev version remains supported", () => {
    const fixtureRoot = makeVersionSyncFixture();
    const devVersion = "1.2.3-dev-deadbeef";
    const expectedRelease = "2.5.0";

    writeFixtureVersionState(fixtureRoot, devVersion);

    const output = execFileSync(
      "bash",
      [path.join(fixtureRoot, "scripts", "version-bump.sh"), expectedRelease, "--no-commit"],
      {
        cwd: fixtureRoot,
        stdio: "pipe",
      },
    )
      .toString()
      .trim();

    expect(output).toBe(expectedRelease);
    expectVersionState(fixtureRoot, expectedRelease);
  });
});

describe("dev version workflow", () => {
  it("generates x.y.z-dev-hash8 from a release version via scripts/version-dev.sh", () => {
    const fixtureRoot = makeVersionSyncFixture();
    copyVersionDevScriptToFixture(fixtureRoot);

    writeFixtureVersionState(fixtureRoot, "1.2.3");
    initializeFixtureGitRepo(fixtureRoot);

    const expectedVersion = `1.2.3-dev-${readFixtureGitStdout(fixtureRoot, [
      "rev-parse",
      "--short=8",
      "HEAD",
    ])}`;

    const output = execFileSync("bash", [path.join(fixtureRoot, "scripts", "version-dev.sh")], {
      cwd: fixtureRoot,
      stdio: "pipe",
    })
      .toString()
      .trim();

    expect(output).toMatch(DEV_VERSION_RE);
    expect(output).toBe(expectedVersion);
    expectVersionState(fixtureRoot, expectedVersion);
  });

  it("check-versions.sh accepts a synced dev version", () => {
    const fixtureRoot = makeVersionSyncFixture();
    const devVersion = "1.2.3-dev-deadbeef";

    writeFixtureVersionState(fixtureRoot, devVersion);

    expect(() =>
      execFileSync("bash", [path.join(fixtureRoot, "scripts", "check-versions.sh")], {
        cwd: fixtureRoot,
        stdio: "pipe",
      }),
    ).not.toThrow();
  });

  it("requires a docker registry target when build-dev-image.sh is asked to push", () => {
    const fixtureRoot = makeVersionSyncFixture();

    copyVersionDevScriptToFixture(fixtureRoot);
    copyBuildDevImageScriptToFixture(fixtureRoot);
    initializeFixtureGitRepo(fixtureRoot);
    installFakeDocker(fixtureRoot);
    installFakePnpm(fixtureRoot);

    expect(() =>
      execFileSync(
        "bash",
        [path.join(fixtureRoot, "scripts", "build-dev-image.sh"), "--push"],
        {
          cwd: fixtureRoot,
          env: fixtureEnv(fixtureRoot),
          stdio: "pipe",
        },
      ),
    ).toThrow(/registry/i);
  });

  it("builds a local skills-registry image tag when no registry is provided", () => {
    const fixtureRoot = makeVersionSyncFixture();

    copyVersionDevScriptToFixture(fixtureRoot);
    copyBuildDevImageScriptToFixture(fixtureRoot);
    writeFixtureVersionState(fixtureRoot, "1.2.3");
    initializeFixtureGitRepo(fixtureRoot);
    installFakeDocker(fixtureRoot);
    installFakePnpm(fixtureRoot);

    execFileSync("bash", [path.join(fixtureRoot, "scripts", "build-dev-image.sh")], {
      cwd: fixtureRoot,
      env: fixtureEnv(fixtureRoot),
      stdio: "pipe",
    });

    const expectedVersion = `1.2.3-dev-${readFixtureGitStdout(fixtureRoot, [
      "rev-parse",
      "--short=8",
      "HEAD",
    ])}`;

    expectVersionState(fixtureRoot, expectedVersion);
    expect(readFakeDockerLog(fixtureRoot)).toContain(
      `build --file backend/Dockerfile --tag skills-registry:${expectedVersion}`,
    );
    expect(readFakeDockerLog(fixtureRoot)).not.toContain(`push skills-registry:${expectedVersion}`);
  });

  it("normalizes VERSION and builds an exact x.y.z-dev-hash8 image tag without pushing by default", () => {
    const fixtureRoot = makeVersionSyncFixture();

    copyVersionDevScriptToFixture(fixtureRoot);
    copyBuildDevImageScriptToFixture(fixtureRoot);
    writeFixtureVersionState(fixtureRoot, "1.2.3");
    initializeFixtureGitRepo(fixtureRoot);
    installFakeDocker(fixtureRoot);
    installFakePnpm(fixtureRoot);

    execFileSync(
      "bash",
      [
        path.join(fixtureRoot, "scripts", "build-dev-image.sh"),
        "repo.zlinkcloudtech.com/library/skills-registry",
      ],
      {
        cwd: fixtureRoot,
        env: fixtureEnv(fixtureRoot),
        stdio: "pipe",
      },
    );

    const expectedVersion = `1.2.3-dev-${readFixtureGitStdout(fixtureRoot, [
      "rev-parse",
      "--short=8",
      "HEAD",
    ])}`;

    expectVersionState(fixtureRoot, expectedVersion);
    expect(readFakePnpmLog(fixtureRoot)).toContain("version:dev");
    expect(readFakeDockerLog(fixtureRoot)).toContain(
      `build --file backend/Dockerfile --tag repo.zlinkcloudtech.com/library/skills-registry:${expectedVersion}`,
    );
    expect(readFakeDockerLog(fixtureRoot)).not.toContain(
      `push repo.zlinkcloudtech.com/library/skills-registry:${expectedVersion}`,
    );
  });

  it("pushes the exact x.y.z-dev-hash8 image tag only when --push is set", () => {
    const fixtureRoot = makeVersionSyncFixture();

    copyVersionDevScriptToFixture(fixtureRoot);
    copyBuildDevImageScriptToFixture(fixtureRoot);
    writeFixtureVersionState(fixtureRoot, "1.2.3");
    initializeFixtureGitRepo(fixtureRoot);
    installFakeDocker(fixtureRoot);
    installFakePnpm(fixtureRoot);

    execFileSync(
      "bash",
      [
        path.join(fixtureRoot, "scripts", "build-dev-image.sh"),
        "repo.zlinkcloudtech.com/library/skills-registry",
        "--push",
      ],
      {
        cwd: fixtureRoot,
        env: fixtureEnv(fixtureRoot),
        stdio: "pipe",
      },
    );

    const expectedVersion = `1.2.3-dev-${readFixtureGitStdout(fixtureRoot, [
      "rev-parse",
      "--short=8",
      "HEAD",
    ])}`;

    expect(readFakeDockerLog(fixtureRoot)).toContain(
      `push repo.zlinkcloudtech.com/library/skills-registry:${expectedVersion}`,
    );
  });
});

describe("template version source", () => {
  it("node-cli-playbook template currently matches VERSION", () => {
    expect(readProgramVersion(TEMPLATE_CLI_INDEX)).toBe(readVersion());
  });
});
