import fs from "node:fs";
import path from "node:path";
import os from "node:os";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { describe, it, expect, beforeAll } from "vitest";
import yaml from "js-yaml";

/**
 * Tests for the release artifacts themselves: the Helm chart and the workspace
 * package manager pin.
 *
 * The publish workflow was merged into .github/workflows/release.yml; its job
 * structure is covered by release.test.ts. What remains here are the direct
 * inputs to that pipeline, which are validated independently of the workflow.
 */

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(__dirname, "../..");
const ROOT_PACKAGE_JSON = path.join(REPO_ROOT, "package.json");
const CHART_DIR = path.join(REPO_ROOT, "charts", "skills-registry");
const CHART_YAML = path.join(CHART_DIR, "Chart.yaml");

function readYaml(filePath: string): Record<string, unknown> {
  return yaml.load(fs.readFileSync(filePath, "utf8")) as Record<string, unknown>;
}

function readRootPackageJson(): Record<string, unknown> {
  return JSON.parse(fs.readFileSync(ROOT_PACKAGE_JSON, "utf8")) as Record<string, unknown>;
}

function isHelmAvailable(): boolean {
  try {
    execFileSync("helm", ["version", "--short"], { stdio: "ignore" });
    return true;
  } catch {
    return false;
  }
}

describe("cli package publish config", () => {
  const CLI_PACKAGE_JSON = path.join(REPO_ROOT, "cli", "package.json");

  it("targets the public npm registry with public access", () => {
    const pkg = JSON.parse(fs.readFileSync(CLI_PACKAGE_JSON, "utf8")) as Record<string, unknown>;
    const publishConfig = (pkg.publishConfig ?? {}) as Record<string, string>;
    expect(publishConfig.registry).toBe("https://registry.npmjs.org");
    expect(publishConfig.access).toBe("public");
  });
});

describe("workspace package manager", () => {
  it("pins a pnpm 9.x packageManager so Corepack stays compatible with Node 20 Docker builds", () => {
    const rootPackageJson = readRootPackageJson();
    expect(typeof rootPackageJson.packageManager).toBe("string");
    expect(String(rootPackageJson.packageManager)).toMatch(/^pnpm@9\./);
  });
});

// ── Chart.yaml — static validation ────────────────────────────────────────────

describe("Chart.yaml", () => {
  let chart: Record<string, unknown>;

  beforeAll(() => {
    chart = readYaml(CHART_YAML);
  });

  it("apiVersion is v2", () => {
    expect(chart.apiVersion).toBe("v2");
  });

  it("name matches chart directory (skills-registry)", () => {
    expect(chart.name).toBe("skills-registry");
  });

  it("version is valid semver", () => {
    expect(String(chart.version)).toMatch(/^\d+\.\d+\.\d+$/);
  });

  it("appVersion is valid semver", () => {
    expect(String(chart.appVersion)).toMatch(/^\d+\.\d+\.\d+$/);
  });

  it("has a non-empty description", () => {
    expect(typeof chart.description).toBe("string");
    expect((chart.description as string).length).toBeGreaterThan(0);
  });

  it("type is application", () => {
    expect(chart.type).toBe("application");
  });
});

// ── helm local packaging (requires helm in PATH) ───────────────────────────────

describe("helm local packaging", () => {
  it.skipIf(!isHelmAvailable())("helm lint passes for charts/skills-registry", () => {
    expect(() => {
      execFileSync("helm", ["lint", CHART_DIR], { stdio: "pipe" });
    }).not.toThrow();
  });

  it.skipIf(!isHelmAvailable())("helm package produces a .tgz in a temp directory", () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "chart-pkg-"));
    try {
      execFileSync("helm", ["package", CHART_DIR, "--destination", tmpDir], { stdio: "pipe" });
      const files = fs.readdirSync(tmpDir);
      expect(
        files.find((f) => f.startsWith("skills-registry-") && f.endsWith(".tgz")),
      ).toBeDefined();
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  // The release workflow pushes skills-registry-<version>.tgz, where <version>
  // comes from the verified tag. That path only exists if helm names the archive
  // after Chart.yaml, which version.sh keeps equal to VERSION.
  it.skipIf(!isHelmAvailable())(".tgz filename matches Chart.yaml version", () => {
    const chart = readYaml(CHART_YAML);
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "chart-pkg-"));
    try {
      execFileSync("helm", ["package", CHART_DIR, "--destination", tmpDir], { stdio: "pipe" });
      const files = fs.readdirSync(tmpDir);
      expect(files).toContain(`skills-registry-${chart.version}.tgz`);
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });
});
