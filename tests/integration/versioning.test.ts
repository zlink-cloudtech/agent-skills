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
 *   skills/skillkit-guide/SKILL.md → frontmatter version
 *
 * Also unit-tests the patch bump arithmetic mirrored in version.sh.
 */

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(__dirname, "../..");
const ROOT_PACKAGE_JSON = path.join(REPO_ROOT, "package.json");
const VERSION_FILE = path.join(REPO_ROOT, "VERSION");
const CHART_YAML = path.join(REPO_ROOT, "charts", "skills-registry", "Chart.yaml");
const GUIDE_SKILL_MANIFEST = path.join(REPO_ROOT, "skills", "skillkit-guide", "SKILL.md");
const LOCAL_SKILL_MANIFEST = path.join(
  REPO_ROOT,
  "skills.local",
  "skillkit-update-protocol-guide",
  "SKILL.md",
);
const VERSION_RE = /^\d+\.\d+\.\d+(?:-dev\.\d+-[0-9a-f]{8})?$/;
const DEV_VERSION_RE = /^\d+\.\d+\.\d+-dev\.\d+-[0-9a-f]{8}$/;

function copyFixtureFile(fixtureRoot: string, relativePath: string): void {
  fs.copyFileSync(path.join(REPO_ROOT, relativePath), path.join(fixtureRoot, relativePath));
}

function readVersionFile(filePath: string): { version: string; buildNum: number } {
  const raw = fs.readFileSync(filePath, "utf8").trim();
  const versionMatch = raw.match(/^VERSION=(.+)$/m);
  const buildNumMatch = raw.match(/^BUILD_NUM=(\d+)$/m);

  if (!versionMatch || !buildNumMatch) {
    throw new Error(`Invalid VERSION file format in ${filePath}`);
  }

  return {
    version: versionMatch[1].trim(),
    buildNum: Number(buildNumMatch[1]),
  };
}

function readVersion(): string {
  return readVersionFile(VERSION_FILE).version;
}

function readBuildNum(filePath = VERSION_FILE): number {
  return readVersionFile(filePath).buildNum;
}

function bumpPatch(version: string): string {
  const releaseVersion = version.replace(/-dev\.\d+-[0-9a-f]{8}$/, "");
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
  const match = fs.readFileSync(filePath, "utf8").match(/^[ \t]*version:\s*(.+)$/m);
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

function writeVersionFile(filePath: string, version: string, buildNum: number): void {
  fs.writeFileSync(filePath, `VERSION=${version}\nBUILD_NUM=${buildNum}\n`);
}

function expectVersionState(fixtureRoot: string, version: string, buildNum: number): void {
  expect(readVersionFile(path.join(fixtureRoot, "VERSION"))).toEqual({ version, buildNum });
  expect(readPackageVersion(path.join(fixtureRoot, "package.json"))).toBe(version);
  expect(readPackageVersion(path.join(fixtureRoot, "backend", "package.json"))).toBe(version);
  expect(readPackageVersion(path.join(fixtureRoot, "cli", "package.json"))).toBe(version);
  expect(readProgramVersion(path.join(fixtureRoot, "cli", "src", "index.ts"))).toBe(version);
  expect(
    readSkillManifestVersion(
      path.join(fixtureRoot, "skills.local", "skillkit-update-protocol-guide", "SKILL.md"),
    ),
  ).toBe(version);
  expect(
    readSkillManifestVersion(path.join(fixtureRoot, "skills", "skillkit-guide", "SKILL.md")),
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
  fs.writeFileSync(
    filePath,
    content.replace(
      /^([ \t]+)version:\s*.*$/m,
      (_match, indent: string) => `${indent}version: ${version}`,
    ),
  );
}

function writeFixtureVersionState(fixtureRoot: string, version: string, buildNum = 1000): void {
  writeVersionFile(path.join(fixtureRoot, "VERSION"), version, buildNum);
  writePackageVersion(path.join(fixtureRoot, "package.json"), version);
  writePackageVersion(path.join(fixtureRoot, "backend", "package.json"), version);
  writePackageVersion(path.join(fixtureRoot, "cli", "package.json"), version);
  writeProgramVersion(path.join(fixtureRoot, "cli", "src", "index.ts"), version);
  writeSkillManifestVersion(
    path.join(fixtureRoot, "skills.local", "skillkit-update-protocol-guide", "SKILL.md"),
    version,
  );
  writeSkillManifestVersion(
    path.join(fixtureRoot, "skills", "skillkit-guide", "SKILL.md"),
    version,
  );
  writeChartVersions(path.join(fixtureRoot, "charts", "skills-registry", "Chart.yaml"), version);
}

function copyVersionScriptToFixture(fixtureRoot: string): void {
  const relativePath = path.join("scripts", "version.sh");
  const sourcePath = path.join(REPO_ROOT, relativePath);

  if (!fs.existsSync(sourcePath)) {
    throw new Error("Unified version workflow test requires scripts/version.sh to exist");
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
  exec bash "$PWD/scripts/version.sh" dev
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

function fixtureGitEnv(fixtureRoot: string): NodeJS.ProcessEnv {
  return {
    ...process.env,
    GIT_CONFIG_NOSYSTEM: "1",
    HOME: fixtureRoot,
    HUSKY: "0",
    XDG_CONFIG_HOME: fixtureRoot,
  };
}

function runFixtureGit(fixtureRoot: string, args: string[]): void {
  execFileSync("git", ["-c", "commit.gpgsign=false", "-c", "core.hooksPath=/dev/null", ...args], {
    cwd: fixtureRoot,
    env: {
      ...process.env,
      GIT_CONFIG_NOSYSTEM: "1",
      HOME: fixtureRoot,
      HUSKY: "0",
      XDG_CONFIG_HOME: fixtureRoot,
    },
    stdio: "pipe",
  });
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
    path.join("skills.local", "skillkit-update-protocol-guide"),
    path.join("skills", "skillkit-guide"),
  ]) {
    fs.mkdirSync(path.join(fixtureRoot, dir), { recursive: true });
  }

  const filesToCopy = [
    "VERSION",
    "package.json",
    path.join("scripts", "version.sh"),
    path.join("backend", "package.json"),
    path.join("cli", "package.json"),
    path.join("cli", "src", "index.ts"),
    path.join("charts", "skills-registry", "Chart.yaml"),
    path.join("skills.local", "skillkit-update-protocol-guide", "SKILL.md"),
    path.join("skills", "skillkit-guide", "SKILL.md"),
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

  it("contains VERSION and BUILD_NUM entries", () => {
    const parsed = readVersionFile(VERSION_FILE);
    expect(parsed.version).toMatch(VERSION_RE);
    expect(parsed.buildNum).toBeGreaterThanOrEqual(0);
  });
});

describe("root version commands", () => {
  // Tagging is human-driven: `pnpm version <bump>` owns the commit and the tag,
  // and the `version` lifecycle hook propagates the number into every manifest.
  it("wires the pnpm version lifecycle hook to the adopt workflow", () => {
    expect(readRootScript("version")).toBe("bash scripts/version.sh adopt");
  });

  it("no longer exposes a git-mutating version:bump script", () => {
    expect(readRootScript("version:bump")).toBeUndefined();
  });

  it("exposes pnpm version:dry-run as a dry-run workflow", () => {
    expect(readRootScript("version:dry-run")).toBe("bash scripts/version.sh bump --dry-run");
  });

  it("exposes pnpm version:dev via the unified workflow", () => {
    expect(readRootScript("version:dev")).toBe("bash scripts/version.sh dev");
  });

  it("exposes pnpm version:check via the unified workflow", () => {
    expect(readRootScript("version:check")).toBe("bash scripts/version.sh check");
  });

  it("exposes pnpm version:verify-tag for release verification", () => {
    expect(readRootScript("version:verify-tag")).toBe("bash scripts/version.sh verify-tag");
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

  it("skills/skillkit-guide skill manifest version matches VERSION", () => {
    expect(readSkillManifestVersion(GUIDE_SKILL_MANIFEST)).toBe(readVersion());
  });

  it("Chart.yaml version is a valid release or dev version", () => {
    const chart = yaml.load(fs.readFileSync(CHART_YAML, "utf8")) as Record<string, unknown>;
    expect(String(chart.version)).toMatch(VERSION_RE);
  });

  it("version.sh check fails when the local skill manifest version drifts", () => {
    const fixtureRoot = makeVersionSyncFixture();
    const fixtureVersion = "9.8.7";
    const fixtureManifest = path.join(
      fixtureRoot,
      "skills.local",
      "skillkit-update-protocol-guide",
      "SKILL.md",
    );

    writeVersionFile(path.join(fixtureRoot, "VERSION"), fixtureVersion, 1000);
    execFileSync("bash", [path.join(fixtureRoot, "scripts", "version.sh"), "sync"], {
      cwd: fixtureRoot,
      stdio: "pipe",
    });

    writeSkillManifestVersion(fixtureManifest, "0.0.1");

    expect(() =>
      execFileSync("bash", [path.join(fixtureRoot, "scripts", "version.sh"), "check"], {
        cwd: fixtureRoot,
        stdio: "pipe",
      }),
    ).toThrow();
  });
});

// ── `pnpm version` adopt hook ────────────────────────────────────────────────

describe("version.sh adopt", () => {
  // `pnpm version <bump>` writes the new number into the root package.json and
  // then runs this hook, which must propagate it everywhere and stage the result
  // so pnpm captures it all in the single release commit it is about to create.
  it("adopts the root package.json version into VERSION and every manifest", () => {
    const fixtureRoot = makeVersionSyncFixture();
    const expectedBuildNum = readBuildNum(path.join(fixtureRoot, "VERSION")) + 1;

    initializeFixtureGitRepo(fixtureRoot);
    writePackageVersion(path.join(fixtureRoot, "package.json"), "4.5.6");

    execFileSync("bash", [path.join(fixtureRoot, "scripts", "version.sh"), "adopt"], {
      cwd: fixtureRoot,
      env: fixtureGitEnv(fixtureRoot),
      stdio: "pipe",
    });

    expectVersionState(fixtureRoot, "4.5.6", expectedBuildNum);
  });

  it("stages the synced files so they land in the release commit", () => {
    const fixtureRoot = makeVersionSyncFixture();

    initializeFixtureGitRepo(fixtureRoot);
    writePackageVersion(path.join(fixtureRoot, "package.json"), "4.5.6");

    execFileSync("bash", [path.join(fixtureRoot, "scripts", "version.sh"), "adopt"], {
      cwd: fixtureRoot,
      env: fixtureGitEnv(fixtureRoot),
      stdio: "pipe",
    });

    const staged = readFixtureGitStdout(fixtureRoot, ["diff", "--cached", "--name-only"])
      .split("\n")
      .filter(Boolean);

    expect(staged).toEqual(
      expect.arrayContaining([
        "VERSION",
        "package.json",
        "backend/package.json",
        "cli/package.json",
        "cli/src/index.ts",
        "charts/skills-registry/Chart.yaml",
        "skills.local/skillkit-update-protocol-guide/SKILL.md",
      ]),
    );
  });

  it("creates no commit and no tag of its own", () => {
    const fixtureRoot = makeVersionSyncFixture();

    initializeFixtureGitRepo(fixtureRoot);
    const headBefore = readFixtureGitStdout(fixtureRoot, ["rev-parse", "HEAD"]);
    writePackageVersion(path.join(fixtureRoot, "package.json"), "4.5.6");

    execFileSync("bash", [path.join(fixtureRoot, "scripts", "version.sh"), "adopt"], {
      cwd: fixtureRoot,
      env: fixtureGitEnv(fixtureRoot),
      stdio: "pipe",
    });

    expect(readFixtureGitStdout(fixtureRoot, ["rev-parse", "HEAD"])).toBe(headBefore);
    expect(readFixtureGitStdout(fixtureRoot, ["tag", "-l"])).toBe("");
  });

  it("rejects a prerelease version in the root package.json", () => {
    const fixtureRoot = makeVersionSyncFixture();

    initializeFixtureGitRepo(fixtureRoot);
    writePackageVersion(path.join(fixtureRoot, "package.json"), "4.5.6-rc.1");

    expect(() =>
      execFileSync("bash", [path.join(fixtureRoot, "scripts", "version.sh"), "adopt"], {
        cwd: fixtureRoot,
        env: fixtureGitEnv(fixtureRoot),
        stdio: "pipe",
      }),
    ).toThrow();
  });
});

// ── Patch bump arithmetic (mirrors version.sh logic) ─────────────────────────

describe("patch version bump", () => {
  it("supports flag-style minor bumps without git operations when --no-commit is set", () => {
    const fixtureRoot = makeVersionSyncFixture();

    writeFixtureVersionState(fixtureRoot, "1.2.3-dev.1000-deadbeef", 1000);

    const output = execFileSync(
      "bash",
      [path.join(fixtureRoot, "scripts", "version.sh"), "bump", "--minor", "--no-commit"],
      {
        cwd: fixtureRoot,
        stdio: "pipe",
      },
    )
      .toString()
      .trim();

    expect(output).toBe("1.3.0");
    expectVersionState(fixtureRoot, "1.3.0", 1000);
  });

  it("prints the next release without mutating files when --dry-run is set", () => {
    const fixtureRoot = makeVersionSyncFixture();
    const devVersion = "1.2.3-dev.1000-deadbeef";

    writeFixtureVersionState(fixtureRoot, devVersion, 1000);

    const output = execFileSync(
      "bash",
      [path.join(fixtureRoot, "scripts", "version.sh"), "bump", "--dry-run"],
      {
        cwd: fixtureRoot,
        stdio: "pipe",
      },
    )
      .toString()
      .trim();

    expect(output).toBe("1.2.4");
    expectVersionState(fixtureRoot, devVersion, 1000);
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
    const devVersion = "1.2.3-dev.1000-deadbeef";
    const expectedRelease = "1.2.4";

    writeFixtureVersionState(fixtureRoot, devVersion, 1000);

    const output = execFileSync(
      "bash",
      [path.join(fixtureRoot, "scripts", "version.sh"), "bump", "patch", "--no-commit"],
      {
        cwd: fixtureRoot,
        stdio: "pipe",
      },
    )
      .toString()
      .trim();

    expect(output).toBe(expectedRelease);
    expectVersionState(fixtureRoot, expectedRelease, 1000);
  });

  it("minor bump from a dev version produces the next minor release", () => {
    const fixtureRoot = makeVersionSyncFixture();
    const devVersion = "1.2.3-dev.1000-deadbeef";
    const expectedRelease = "1.3.0";

    writeFixtureVersionState(fixtureRoot, devVersion, 1000);

    const output = execFileSync(
      "bash",
      [path.join(fixtureRoot, "scripts", "version.sh"), "bump", "minor", "--no-commit"],
      {
        cwd: fixtureRoot,
        stdio: "pipe",
      },
    )
      .toString()
      .trim();

    expect(output).toBe(expectedRelease);
    expectVersionState(fixtureRoot, expectedRelease, 1000);
  });

  it("major bump from a dev version produces the next major release", () => {
    const fixtureRoot = makeVersionSyncFixture();
    const devVersion = "1.2.3-dev.1000-deadbeef";
    const expectedRelease = "2.0.0";

    writeFixtureVersionState(fixtureRoot, devVersion, 1000);

    const output = execFileSync(
      "bash",
      [path.join(fixtureRoot, "scripts", "version.sh"), "bump", "major", "--no-commit"],
      {
        cwd: fixtureRoot,
        stdio: "pipe",
      },
    )
      .toString()
      .trim();

    expect(output).toBe(expectedRelease);
    expectVersionState(fixtureRoot, expectedRelease, 1000);
  });

  it("explicit release target from a dev version remains supported", () => {
    const fixtureRoot = makeVersionSyncFixture();
    const devVersion = "1.2.3-dev.1000-deadbeef";
    const expectedRelease = "2.5.0";

    writeFixtureVersionState(fixtureRoot, devVersion, 1000);

    const output = execFileSync(
      "bash",
      [path.join(fixtureRoot, "scripts", "version.sh"), "bump", expectedRelease, "--no-commit"],
      {
        cwd: fixtureRoot,
        stdio: "pipe",
      },
    )
      .toString()
      .trim();

    expect(output).toBe(expectedRelease);
    expectVersionState(fixtureRoot, expectedRelease, 1000);
  });
});

describe("dev version workflow", () => {
  it("generates x.y.z-dev.build-hash8 from a release version via unified version.sh", () => {
    const fixtureRoot = makeVersionSyncFixture();
    copyVersionScriptToFixture(fixtureRoot);

    writeFixtureVersionState(fixtureRoot, "1.2.3", 1000);
    initializeFixtureGitRepo(fixtureRoot);

    const expectedVersion = `1.2.3-dev.1000-${readFixtureGitStdout(fixtureRoot, [
      "rev-parse",
      "--short=8",
      "HEAD",
    ])}`;

    const output = execFileSync("bash", [path.join(fixtureRoot, "scripts", "version.sh"), "dev"], {
      cwd: fixtureRoot,
      stdio: "pipe",
    })
      .toString()
      .trim();

    expect(output).toMatch(DEV_VERSION_RE);
    expect(output).toBe(expectedVersion);
    expectVersionState(fixtureRoot, expectedVersion, 1000);
  });

  it("version.sh check accepts a synced dev version", () => {
    const fixtureRoot = makeVersionSyncFixture();
    const devVersion = "1.2.3-dev.1000-deadbeef";

    writeFixtureVersionState(fixtureRoot, devVersion, 1000);

    expect(() =>
      execFileSync("bash", [path.join(fixtureRoot, "scripts", "version.sh"), "check"], {
        cwd: fixtureRoot,
        stdio: "pipe",
      }),
    ).not.toThrow();
  });

  it("requires a docker registry target when build-dev-image.sh is asked to push", () => {
    const fixtureRoot = makeVersionSyncFixture();

    copyVersionScriptToFixture(fixtureRoot);
    copyBuildDevImageScriptToFixture(fixtureRoot);
    initializeFixtureGitRepo(fixtureRoot);
    installFakeDocker(fixtureRoot);
    installFakePnpm(fixtureRoot);

    expect(() =>
      execFileSync("bash", [path.join(fixtureRoot, "scripts", "build-dev-image.sh"), "--push"], {
        cwd: fixtureRoot,
        env: fixtureEnv(fixtureRoot),
        stdio: "pipe",
      }),
    ).toThrow(/registry/i);
  });

  it("builds a local skills-registry image tag when no registry is provided", () => {
    const fixtureRoot = makeVersionSyncFixture();

    copyVersionScriptToFixture(fixtureRoot);
    copyBuildDevImageScriptToFixture(fixtureRoot);
    writeFixtureVersionState(fixtureRoot, "1.2.3", 1000);
    initializeFixtureGitRepo(fixtureRoot);
    installFakeDocker(fixtureRoot);
    installFakePnpm(fixtureRoot);

    execFileSync("bash", [path.join(fixtureRoot, "scripts", "build-dev-image.sh")], {
      cwd: fixtureRoot,
      env: fixtureEnv(fixtureRoot),
      stdio: "pipe",
    });

    const expectedVersion = `1.2.3-dev.1000-${readFixtureGitStdout(fixtureRoot, [
      "rev-parse",
      "--short=8",
      "HEAD",
    ])}`;

    expectVersionState(fixtureRoot, expectedVersion, 1000);
    expect(readFakeDockerLog(fixtureRoot)).toContain(
      `build --file backend/Dockerfile --tag skills-registry:${expectedVersion}`,
    );
    expect(readFakeDockerLog(fixtureRoot)).not.toContain(`push skills-registry:${expectedVersion}`);
  });

  it("normalizes VERSION and builds an exact x.y.z-dev-hash8 image tag without pushing by default", () => {
    const fixtureRoot = makeVersionSyncFixture();

    copyVersionScriptToFixture(fixtureRoot);
    copyBuildDevImageScriptToFixture(fixtureRoot);
    writeFixtureVersionState(fixtureRoot, "1.2.3", 1000);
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

    const expectedVersion = `1.2.3-dev.1000-${readFixtureGitStdout(fixtureRoot, [
      "rev-parse",
      "--short=8",
      "HEAD",
    ])}`;

    expectVersionState(fixtureRoot, expectedVersion, 1000);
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

    copyVersionScriptToFixture(fixtureRoot);
    copyBuildDevImageScriptToFixture(fixtureRoot);
    writeFixtureVersionState(fixtureRoot, "1.2.3", 1000);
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

    const expectedVersion = `1.2.3-dev.1000-${readFixtureGitStdout(fixtureRoot, [
      "rev-parse",
      "--short=8",
      "HEAD",
    ])}`;

    expect(readFakeDockerLog(fixtureRoot)).toContain(
      `push repo.zlinkcloudtech.com/library/skills-registry:${expectedVersion}`,
    );
  });
});
