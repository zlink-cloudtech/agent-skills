import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { describe, it, expect, beforeAll } from "vitest";
import yaml from "js-yaml";

/**
 * Tests for .github/workflows/ci.yml
 *
 * Verifies the code quality gate: lint + integration tests run on every
 * push to main and every pull request targeting main.
 */

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(__dirname, "../..");
const CI_WORKFLOW = path.join(REPO_ROOT, ".github", "workflows", "ci.yml");

function readYaml(filePath: string): Record<string, unknown> {
  return yaml.load(fs.readFileSync(filePath, "utf8")) as Record<string, unknown>;
}

describe("ci.yml", () => {
  let workflow: Record<string, unknown>;

  beforeAll(() => {
    workflow = readYaml(CI_WORKFLOW);
  });

  it("file exists", () => {
    expect(fs.existsSync(CI_WORKFLOW)).toBe(true);
  });

  it("YAML is parseable", () => {
    expect(workflow).toBeTruthy();
    expect(typeof workflow).toBe("object");
  });

  it("has a name", () => {
    expect(typeof workflow.name).toBe("string");
  });

  describe("triggers", () => {
    it("fires on push to main", () => {
      const on = workflow.on as Record<string, unknown>;
      const push = on.push as Record<string, unknown>;
      expect(push.branches as string[]).toContain("main");
    });

    it("push is scoped to backend/**, cli/**, charts/**, tests/**", () => {
      const on = workflow.on as Record<string, unknown>;
      const push = on.push as Record<string, unknown>;
      const paths = push.paths as string[];
      expect(paths.some((p) => p.startsWith("backend/"))).toBe(true);
      expect(paths.some((p) => p.startsWith("cli/"))).toBe(true);
      expect(paths.some((p) => p.startsWith("charts/"))).toBe(true);
      expect(paths).toContain("tests/**");
    });

    it("fires on pull_request to main", () => {
      const on = workflow.on as Record<string, unknown>;
      const pr = on.pull_request as Record<string, unknown>;
      expect(pr).toBeDefined();
      expect(pr.branches as string[]).toContain("main");
    });

    it("pull_request has the same path filters as push, including tests/**", () => {
      const on = workflow.on as Record<string, unknown>;
      const pr = on.pull_request as Record<string, unknown>;
      const paths = pr.paths as string[];
      expect(paths.some((p) => p.startsWith("backend/"))).toBe(true);
      expect(paths.some((p) => p.startsWith("cli/"))).toBe(true);
      expect(paths.some((p) => p.startsWith("charts/"))).toBe(true);
      expect(paths).toContain("tests/**");
    });
  });

  describe("validate job", () => {
    let job: Record<string, unknown>;
    let steps: Array<Record<string, unknown>>;

    beforeAll(() => {
      const jobs = workflow.jobs as Record<string, unknown>;
      job = jobs["validate"] as Record<string, unknown>;
      steps = job.steps as Array<Record<string, unknown>>;
    });

    it("exists", () => {
      const jobs = workflow.jobs as Record<string, unknown>;
      expect(jobs["validate"]).toBeDefined();
    });

    it("runs on ubuntu-latest", () => {
      expect(job["runs-on"]).toBe("ubuntu-latest");
    });

    it("has Checkout step", () => {
      expect(steps.some((s) => /checkout/i.test(String(s.name ?? "")))).toBe(true);
    });

    it("has setup-pnpm step", () => {
      const usesSetupPnpm = steps.some((s) => /setup.?pnpm/i.test(String(s.name ?? s.uses ?? "")));
      expect(usesSetupPnpm).toBe(true);
    });

    it("runs pnpm lint for type-checking", () => {
      const lintStep = steps.find((s) => /type.?check|lint/i.test(String(s.name ?? "")));
      expect(lintStep).toBeDefined();
      expect(String(lintStep!.run ?? "")).toContain("pnpm lint");
    });

    it("runs pnpm test for integration tests", () => {
      const testStep = steps.find((s) => /test/i.test(String(s.name ?? "")));
      expect(testStep).toBeDefined();
      expect(String(testStep!.run ?? "")).toContain("pnpm test");
    });
  });
});
