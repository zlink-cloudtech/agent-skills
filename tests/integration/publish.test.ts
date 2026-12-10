import fs from "node:fs";
import path from "node:path";
import os from "node:os";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { describe, it, expect, beforeAll } from "vitest";
import yaml from "js-yaml";

/**
 * Tests for .github/workflows/publish.yml
 *
 * Verifies the three parallel publish jobs triggered by a semver tag push:
 *   docker — build & push multi-platform image to ghcr.io
 *   npm    — build CLI, check version consistency, publish to npmjs.com
 *   helm   — lint, package, push chart to OCI registry (ghcr.io)
 *
 * Also validates Chart.yaml structure and local helm packaging,
 * since these are direct inputs to the helm job.
 */

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(__dirname, "../..");
const ROOT_PACKAGE_JSON = path.join(REPO_ROOT, "package.json");
const CHART_DIR = path.join(REPO_ROOT, "charts", "skills-registry");
const CHART_YAML = path.join(CHART_DIR, "Chart.yaml");
const PUBLISH_WORKFLOW = path.join(REPO_ROOT, ".github", "workflows", "publish.yml");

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

// ── publish.yml structure ──────────────────────────────────────────────────────

describe("publish.yml", () => {
  let workflow: Record<string, unknown>;

  beforeAll(() => {
    workflow = readYaml(PUBLISH_WORKFLOW);
  });

  it("file exists", () => {
    expect(fs.existsSync(PUBLISH_WORKFLOW)).toBe(true);
  });

  it("YAML is parseable", () => {
    expect(workflow).toBeTruthy();
  });

  it("has a name", () => {
    expect(typeof workflow.name).toBe("string");
  });

  describe("triggers", () => {
    it("fires only on semver tag push (v*.*.*)", () => {
      const on = workflow.on as Record<string, unknown>;
      const push = on.push as Record<string, unknown>;
      const tags = push.tags as string[];
      expect(tags.some((t) => t.includes("v*.*.*"))).toBe(true);
    });

    it("does NOT trigger on branch push", () => {
      const on = workflow.on as Record<string, unknown>;
      const push = on.push as Record<string, unknown>;
      expect((push.branches as string[] | undefined) ?? []).toHaveLength(0);
    });

    it("does NOT have a pull_request trigger", () => {
      const on = workflow.on as Record<string, unknown>;
      expect(on.pull_request).toBeUndefined();
    });
  });

  describe("parallel jobs", () => {
    it("has docker, npm, and helm jobs", () => {
      const jobs = workflow.jobs as Record<string, unknown>;
      expect(jobs["docker"]).toBeDefined();
      expect(jobs["npm"]).toBeDefined();
      expect(jobs["helm"]).toBeDefined();
    });

    it("all three jobs run in parallel (no needs dependency)", () => {
      const jobs = workflow.jobs as Record<string, unknown>;
      for (const jobName of ["docker", "npm", "helm"]) {
        const job = jobs[jobName] as Record<string, unknown>;
        expect(job.needs).toBeUndefined();
      }
    });
  });

  describe("docker job", () => {
    let job: Record<string, unknown>;
    let steps: Array<Record<string, unknown>>;

    beforeAll(() => {
      const jobs = workflow.jobs as Record<string, unknown>;
      job = jobs["docker"] as Record<string, unknown>;
      steps = job.steps as Array<Record<string, unknown>>;
    });

    it("runs on ubuntu-latest", () => {
      expect(job["runs-on"]).toBe("ubuntu-latest");
    });

    it("has packages:write permission", () => {
      const perms = job.permissions as Record<string, string>;
      expect(perms.packages).toBe("write");
    });

    it("extracts version from git tag (PUBLISH_TAG)", () => {
      const versionStep = steps.find((s) => /version/i.test(String(s.name ?? "")));
      expect(versionStep).toBeDefined();
      expect(String(versionStep!.run ?? "")).toContain("PUBLISH_TAG");
    });

    it("builds multi-platform image (linux/amd64 + linux/arm64)", () => {
      const buildStep = steps.find((s) =>
        /build.*(push|image)|push.*image/i.test(String(s.name ?? "")),
      );
      expect(buildStep).toBeDefined();
      const withParams = JSON.stringify(buildStep!.with ?? "");
      expect(withParams).toContain("linux/amd64");
      expect(withParams).toContain("linux/arm64");
    });

    it("pushes versioned and latest tags to ghcr.io", () => {
      // DOCKER_IMAGE env var encodes the ghcr.io registry at workflow level
      const workflowEnv = (workflow.env ?? {}) as Record<string, string>;
      expect(workflowEnv["DOCKER_IMAGE"]).toMatch(/^ghcr\.io\//);

      const buildStep = steps.find((s) =>
        /build.*(push|image)|push.*image/i.test(String(s.name ?? "")),
      );
      const withParams = JSON.stringify(buildStep!.with ?? "");
      expect(withParams).toContain("DOCKER_IMAGE");
      expect(withParams).toContain("latest");
    });
  });

  describe("npm job", () => {
    let job: Record<string, unknown>;
    let steps: Array<Record<string, unknown>>;

    beforeAll(() => {
      const jobs = workflow.jobs as Record<string, unknown>;
      job = jobs["npm"] as Record<string, unknown>;
      steps = job.steps as Array<Record<string, unknown>>;
    });

    it("has contents:write permission for the GitHub Release", () => {
      const perms = job.permissions as Record<string, string>;
      expect(perms.contents).toBe("write");
    });

    it("verifies version consistency via version.sh check", () => {
      const checkStep = steps.find((s) =>
        /version.*(check|consist)|check.*(version|consist)/i.test(String(s.name ?? "")),
      );
      expect(checkStep).toBeDefined();
      expect(String(checkStep!.run ?? "")).toContain("version.sh check");
    });

    it("builds CLI before publishing", () => {
      const buildStep = steps.find((s) => /build.*cli|cli.*build/i.test(String(s.name ?? "")));
      expect(buildStep).toBeDefined();
      expect(String(buildStep!.run ?? "")).toContain("build");
    });

    it("configures setup-node for the public npm registry", () => {
      const setupStep = steps.find((s) => /setup.*node/i.test(String(s.name ?? "")));
      expect(setupStep).toBeDefined();
      const withParams = JSON.stringify(setupStep!.with ?? "");
      expect(withParams).toContain("registry.npmjs.org");
      expect(withParams).not.toContain("npm.pkg.github.com");
    });

    it("publishes to npmjs.com via npm publish with the NPM_TOKEN secret", () => {
      const publishStep = steps.find((s) => /publish/i.test(String(s.name ?? "")));
      expect(publishStep).toBeDefined();
      expect(String(publishStep!.run ?? "")).toContain("npm publish");
      const env = (publishStep!.env ?? {}) as Record<string, string>;
      expect(env.NODE_AUTH_TOKEN).toBe("${{ secrets.NPM_TOKEN }}");
    });

    it("creates a GitHub Release", () => {
      const releaseStep = steps.find((s) => /release/i.test(String(s.name ?? "")));
      expect(releaseStep).toBeDefined();
      expect(String(releaseStep!.run ?? "")).toContain("gh release create");
    });
  });

  describe("helm job", () => {
    let job: Record<string, unknown>;
    let steps: Array<Record<string, unknown>>;

    beforeAll(() => {
      const jobs = workflow.jobs as Record<string, unknown>;
      job = jobs["helm"] as Record<string, unknown>;
      steps = job.steps as Array<Record<string, unknown>>;
    });

    it("has packages:write permission", () => {
      const perms = job.permissions as Record<string, string>;
      expect(perms.packages).toBe("write");
    });

    it("installs Helm", () => {
      const helmInstall = steps.find((s) =>
        /install.*helm|helm.*install|setup.*helm/i.test(String(s.name ?? "")),
      );
      expect(helmInstall).toBeDefined();
      expect(String(helmInstall!.uses ?? "")).toContain("helm");
    });

    it("lints the chart with helm lint", () => {
      const lintStep = steps.find((s) => /lint/i.test(String(s.name ?? "")));
      expect(lintStep).toBeDefined();
      expect(String(lintStep!.run ?? "")).toContain("helm lint");
    });

    it("packages the chart with helm package", () => {
      const packageStep = steps.find((s) => /package/i.test(String(s.name ?? "")));
      expect(packageStep).toBeDefined();
      expect(String(packageStep!.run ?? "")).toContain("helm package");
    });

    it("pushes chart to OCI registry at oci://ghcr.io", () => {
      const pushStep = steps.find((s) => /push.*chart|chart.*push/i.test(String(s.name ?? "")));
      expect(pushStep).toBeDefined();
      expect(String(pushStep!.run ?? "")).toContain("helm push");
      expect(String(pushStep!.run ?? "")).toContain("HELM_OCI_REGISTRY");
    });

    it("logs out of the registry after push", () => {
      const logoutStep = steps.find((s) => /log.?out/i.test(String(s.name ?? "")));
      expect(logoutStep).toBeDefined();
    });
  });
});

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
