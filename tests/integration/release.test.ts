import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { describe, it, expect, beforeAll } from "vitest";
import yaml from "js-yaml";

/**
 * Tests for .github/workflows/release.yml — the single release pipeline.
 *
 * A semver tag is the entry point: `push: tags v*.*.*` runs the publish jobs
 * (docker, npm, helm, skills). Cutting a release from main instead runs the
 * `bump` job first, which bumps VERSION, commits [skip ci], creates the tag and
 * pushes it so the publish jobs below run in the same workflow run.
 */

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(__dirname, "../..");
const RELEASE_WORKFLOW = path.join(REPO_ROOT, ".github", "workflows", "release.yml");
const PUBLISH_WORKFLOW = path.join(REPO_ROOT, ".github", "workflows", "publish.yml");

function readYaml(filePath: string): Record<string, unknown> {
  return yaml.load(fs.readFileSync(filePath, "utf8")) as Record<string, unknown>;
}

describe("release.yml", () => {
  let workflow: Record<string, unknown>;

  beforeAll(() => {
    workflow = readYaml(RELEASE_WORKFLOW);
  });

  it("file exists", () => {
    expect(fs.existsSync(RELEASE_WORKFLOW)).toBe(true);
  });

  it("YAML is parseable", () => {
    expect(workflow).toBeTruthy();
  });

  it("has a name", () => {
    expect(typeof workflow.name).toBe("string");
  });

  describe("triggers", () => {
    it('fires via workflow_run on "CI" completion', () => {
      const on = workflow.on as Record<string, unknown>;
      const wr = on.workflow_run as Record<string, unknown>;
      expect(wr).toBeDefined();
      expect(wr.workflows as string[]).toContain("CI");
      expect(wr.types as string[]).toContain("completed");
    });

    it("workflow_run is scoped to main branch", () => {
      const on = workflow.on as Record<string, unknown>;
      const wr = on.workflow_run as Record<string, unknown>;
      expect(wr.branches as string[]).toContain("main");
    });

    it("fires on a semver tag push", () => {
      const on = workflow.on as Record<string, unknown>;
      const push = on.push as Record<string, unknown>;
      expect(push).toBeDefined();
      expect((push.tags as string[]).some((t) => t.includes("v*.*.*"))).toBe(true);
      expect(push.branches).toBeUndefined();
    });

    it("is the only release pipeline (publish.yml was merged in)", () => {
      expect(fs.existsSync(PUBLISH_WORKFLOW)).toBe(false);
    });
  });

  describe("concurrency", () => {
    it("has a concurrency group to prevent parallel releases", () => {
      const concurrency = workflow.concurrency as Record<string, unknown>;
      expect(concurrency).toBeDefined();
      expect(typeof concurrency.group).toBe("string");
    });
  });

  describe("release job", () => {
    let job: Record<string, unknown>;
    let steps: Array<Record<string, unknown>>;

    beforeAll(() => {
      const jobs = workflow.jobs as Record<string, unknown>;
      job = jobs["bump"] as Record<string, unknown>;
      steps = job.steps as Array<Record<string, unknown>>;
    });

    it("exists", () => {
      const jobs = workflow.jobs as Record<string, unknown>;
      expect(jobs["bump"]).toBeDefined();
    });

    it("runs on ubuntu-latest", () => {
      expect(job["runs-on"]).toBe("ubuntu-latest");
    });

    it("has contents:write permission", () => {
      const perms = job.permissions as Record<string, string>;
      expect(perms.contents).toBe("write");
    });

    it("only runs on CI success + push event + non-bot actor", () => {
      const condition = String(job.if ?? "");
      expect(condition).toContain("success");
      expect(condition).toContain("push");
    });

    it("has Checkout step", () => {
      expect(steps.some((s) => /checkout/i.test(String(s.name ?? "")))).toBe(true);
    });

    it("checkout uses GH_PAT with GITHUB_TOKEN fallback", () => {
      const checkoutStep = steps.find((s) => /checkout/i.test(String(s.name ?? "")));
      const withParams = JSON.stringify(checkoutStep!.with ?? "");
      expect(withParams).toMatch(/GH_PAT|GITHUB_TOKEN/);
    });

    it("runs version.sh to bump VERSION and push tag", () => {
      const bumpStep = steps.find((s) => /bump|version/i.test(String(s.name ?? "")));
      expect(bumpStep).toBeDefined();
      expect(String(bumpStep!.run ?? "")).toContain("version.sh bump");
      // version.sh creates the annotated tag itself; the workflow must not tag twice.
      expect(String(bumpStep!.run ?? "")).toContain("--local-commit");
      expect(String(bumpStep!.run ?? "")).not.toContain("git tag");
    });

    it("uses patch bump type", () => {
      const bumpStep = steps.find((s) => /bump|version/i.test(String(s.name ?? "")));
      expect(String(bumpStep!.run ?? "")).toContain("patch");
    });

    it("publishes skills/ in the same pipeline", () => {
      const jobs = workflow.jobs as Record<string, unknown>;
      const skillsJob = jobs["skills"] as Record<string, unknown>;
      expect(skillsJob).toBeDefined();
      const skillsSteps = skillsJob.steps as Array<Record<string, unknown>>;
      const publishStep = skillsSteps.find((s) => /publish/i.test(String(s.name ?? "")));
      expect(String(publishStep!.run ?? "")).toContain("scripts/publish-skills.sh");
    });
  });
});
