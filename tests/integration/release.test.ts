import fs from "node:fs";
import path from "node:path";
import os from "node:os";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { describe, it, expect, beforeAll } from "vitest";
import yaml from "js-yaml";

/**
 * Tests for .github/workflows/release.yml — the single human-driven release pipeline.
 *
 * Releases are never versioned or tagged by CI. A developer runs
 * `pnpm release <major|minor|patch>` (scripts/release.sh: it bumps VERSION and
 * every manifest through `pnpm version`, updates CHANGELOG.md, commits and tags)
 * and pushes with `git push --follow-tags`. This workflow then
 * verifies the tag against the tagged tree and publishes Docker, npm and Helm.
 *
 * A manual `workflow_dispatch` with an existing `vX.Y.Z` tag re-runs the publish;
 * it must never create a tag.
 */

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(__dirname, "../..");
const WORKFLOW_DIR = path.join(REPO_ROOT, ".github", "workflows");
const RELEASE_WORKFLOW = path.join(WORKFLOW_DIR, "release.yml");
const ROOT_PACKAGE_JSON = path.join(REPO_ROOT, "package.json");
const ROOT_NPMRC = path.join(REPO_ROOT, ".npmrc");
const VERSION_SCRIPT = path.join(REPO_ROOT, "scripts", "version.sh");

function readYaml(filePath: string): Record<string, unknown> {
  return yaml.load(fs.readFileSync(filePath, "utf8")) as Record<string, unknown>;
}

function readRootPackageJson(): Record<string, unknown> {
  return JSON.parse(fs.readFileSync(ROOT_PACKAGE_JSON, "utf8")) as Record<string, unknown>;
}

function jobOf(workflow: Record<string, unknown>, name: string): Record<string, unknown> {
  const jobs = workflow.jobs as Record<string, unknown>;
  return jobs[name] as Record<string, unknown>;
}

function stepsOf(job: Record<string, unknown>): Array<Record<string, unknown>> {
  return job.steps as Array<Record<string, unknown>>;
}

function findStep(
  steps: Array<Record<string, unknown>>,
  pattern: RegExp,
): Record<string, unknown> | undefined {
  return steps.find((s) => pattern.test(String(s.name ?? "")));
}

/**
 * Every `git` command a file would actually run, as a list of invocations.
 *
 * Both release.yml and version.sh describe the human `git push --follow-tags`
 * step in prose (a comment, a usage message). Neither may execute it, so the
 * assertion has to read invocations rather than raw text.
 */
function gitInvocations(filePath: string): string[] {
  return fs
    .readFileSync(filePath, "utf8")
    .split("\n")
    .map((line) => line.trim())
    .filter((line) => /^git\s/.test(line));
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

  it("replaces the former publish workflow", () => {
    expect(fs.existsSync(path.join(WORKFLOW_DIR, "publish.yml"))).toBe(false);
  });

  describe("triggers", () => {
    it("fires on semver tag push (v*.*.*)", () => {
      const on = workflow.on as Record<string, unknown>;
      const push = on.push as Record<string, unknown>;
      expect((push.tags as string[]).some((t) => t.includes("v*.*.*"))).toBe(true);
    });

    it("does NOT trigger on branch push, so commits never release", () => {
      const on = workflow.on as Record<string, unknown>;
      const push = on.push as Record<string, unknown>;
      expect((push.branches as string[] | undefined) ?? []).toHaveLength(0);
    });

    it("does NOT chain off CI via workflow_run", () => {
      const on = workflow.on as Record<string, unknown>;
      expect(on.workflow_run).toBeUndefined();
    });

    it("does NOT have a pull_request trigger", () => {
      const on = workflow.on as Record<string, unknown>;
      expect(on.pull_request).toBeUndefined();
    });

    it("accepts a manual version input for an existing tag", () => {
      const on = workflow.on as Record<string, unknown>;
      const dispatch = on.workflow_dispatch as Record<string, unknown>;
      const inputs = dispatch.inputs as Record<string, Record<string, unknown>>;
      expect(inputs.version).toBeDefined();
      expect(inputs.version.required).toBe(true);
      expect(inputs.version.type).toBe("string");
    });

    it("no longer exposes a bump_type input", () => {
      const on = workflow.on as Record<string, unknown>;
      const dispatch = on.workflow_dispatch as Record<string, unknown>;
      const inputs = (dispatch.inputs ?? {}) as Record<string, unknown>;
      expect(inputs.bump_type).toBeUndefined();
    });
  });

  it("has a concurrency group so one tag publishes once at a time", () => {
    const concurrency = workflow.concurrency as Record<string, unknown>;
    expect(concurrency).toBeDefined();
    expect(typeof concurrency.group).toBe("string");
  });

  it("never bumps a version or creates a tag anywhere in the workflow", () => {
    const source = fs.readFileSync(RELEASE_WORKFLOW, "utf8");
    expect(source).not.toMatch(/version\.sh\s+bump/);

    for (const invocation of gitInvocations(RELEASE_WORKFLOW)) {
      expect(invocation).not.toMatch(/^git\s+(tag|push)\b/);
    }
  });

  describe("verify job", () => {
    let job: Record<string, unknown>;
    let steps: Array<Record<string, unknown>>;

    beforeAll(() => {
      job = jobOf(workflow, "verify");
      steps = stepsOf(job);
    });

    it("exists and gates the pipeline", () => {
      expect(job).toBeDefined();
      expect(job["runs-on"]).toBe("ubuntu-latest");
    });

    it("needs only read access to contents", () => {
      const perms = job.permissions as Record<string, string>;
      expect(perms.contents).toBe("read");
    });

    it("exposes the resolved tag and version as outputs", () => {
      const outputs = job.outputs as Record<string, string>;
      expect(outputs.tag).toBeDefined();
      expect(outputs.version).toBeDefined();
    });

    it("checks out the tag ref itself, failing when the tag does not exist", () => {
      const checkout = findStep(steps, /checkout/i);
      expect(checkout).toBeDefined();
      const withParams = (checkout!.with ?? {}) as Record<string, string>;
      expect(String(withParams.ref)).toContain("refs/tags/");
    });

    it("verifies the tag against VERSION via version.sh verify-tag", () => {
      const verifyStep = findStep(steps, /verify tag/i);
      expect(verifyStep).toBeDefined();
      expect(String(verifyStep!.run ?? "")).toContain("version.sh verify-tag");
    });
  });

  describe("publish jobs", () => {
    const PUBLISH_JOBS = ["docker", "npm", "helm", "skills"];

    it("has docker, npm, helm and skills jobs", () => {
      for (const name of PUBLISH_JOBS) {
        expect(jobOf(workflow, name)).toBeDefined();
      }
    });

    it("all of them run only after verify passes", () => {
      for (const name of PUBLISH_JOBS) {
        const needs = jobOf(workflow, name).needs;
        const needsList = Array.isArray(needs) ? needs : [needs];
        expect(needsList).toContain("verify");
      }
    });

    it("all of them build from the verified tag ref", () => {
      for (const name of PUBLISH_JOBS) {
        const checkout = findStep(stepsOf(jobOf(workflow, name)), /checkout/i);
        expect(checkout).toBeDefined();
        const withParams = (checkout!.with ?? {}) as Record<string, string>;
        expect(String(withParams.ref)).toContain("needs.verify.outputs.tag");
      }
    });

    it("docker, npm and helm publish the version resolved by verify", () => {
      const source = fs.readFileSync(RELEASE_WORKFLOW, "utf8");
      expect(source).toContain("needs.verify.outputs.version");
    });

    it("skills publishes every skill under skills/ with the registry credentials", () => {
      const skillsJob = jobOf(workflow, "skills");
      const publishStep = findStep(stepsOf(skillsJob), /publish every skill/i);
      expect(publishStep).toBeDefined();
      expect(String(publishStep!.run ?? "")).toContain("scripts/publish-skills.sh");
      const env = (publishStep!.env ?? {}) as Record<string, string>;
      expect(Object.keys(env)).toEqual(
        expect.arrayContaining(["SKILLKIT_REGISTRY", "SKILLKIT_TOKEN"]),
      );
      const buildStep = findStep(stepsOf(skillsJob), /build cli/i);
      expect(buildStep).toBeDefined();
      const checkStep = findStep(stepsOf(skillsJob), /version/i);
      expect(String(checkStep!.run ?? "")).toContain("version.sh check");
    });
  });

  describe("docker job", () => {
    let steps: Array<Record<string, unknown>>;

    beforeAll(() => {
      steps = stepsOf(jobOf(workflow, "docker"));
    });

    it("has packages:write permission", () => {
      const perms = jobOf(workflow, "docker").permissions as Record<string, string>;
      expect(perms.packages).toBe("write");
    });

    it("builds multi-platform image (linux/amd64 + linux/arm64)", () => {
      const buildStep = findStep(steps, /build.*(push|image)|push.*image/i);
      expect(buildStep).toBeDefined();
      const withParams = JSON.stringify(buildStep!.with ?? "");
      expect(withParams).toContain("linux/amd64");
      expect(withParams).toContain("linux/arm64");
    });

    it("pushes versioned and latest tags to ghcr.io", () => {
      const workflowEnv = (workflow.env ?? {}) as Record<string, string>;
      expect(workflowEnv["DOCKER_IMAGE"]).toMatch(/^ghcr\.io\//);

      const buildStep = findStep(steps, /build.*(push|image)|push.*image/i);
      const withParams = JSON.stringify(buildStep!.with ?? "");
      expect(withParams).toContain("DOCKER_IMAGE");
      expect(withParams).toContain("latest");
    });
  });

  describe("npm job", () => {
    let steps: Array<Record<string, unknown>>;

    beforeAll(() => {
      steps = stepsOf(jobOf(workflow, "npm"));
    });

    it("has contents:write permission for the GitHub Release", () => {
      const perms = jobOf(workflow, "npm").permissions as Record<string, string>;
      expect(perms.contents).toBe("write");
    });

    it("verifies version consistency via version.sh check", () => {
      const checkStep = findStep(steps, /version.*(check|consist)|check.*(version|consist)/i);
      expect(checkStep).toBeDefined();
      expect(String(checkStep!.run ?? "")).toContain("version.sh check");
    });

    it("builds CLI before publishing", () => {
      const buildStep = findStep(steps, /build.*cli|cli.*build/i);
      expect(buildStep).toBeDefined();
      expect(String(buildStep!.run ?? "")).toContain("build");
    });

    it("configures setup-node for the public npm registry", () => {
      const setupStep = findStep(steps, /setup.*node/i);
      expect(setupStep).toBeDefined();
      const withParams = JSON.stringify(setupStep!.with ?? "");
      expect(withParams).toContain("registry.npmjs.org");
      expect(withParams).not.toContain("npm.pkg.github.com");
    });

    it("publishes to npmjs.com via npm publish with the NPM_TOKEN secret", () => {
      const publishStep = findStep(steps, /publish/i);
      expect(publishStep).toBeDefined();
      expect(String(publishStep!.run ?? "")).toContain("npm publish");
      const env = (publishStep!.env ?? {}) as Record<string, string>;
      expect(env.NODE_AUTH_TOKEN).toBe("${{ secrets.NPM_TOKEN }}");
    });

    it("verifies the published version is resolvable before advertising it", () => {
      const index = steps.findIndex((s) => /publish/i.test(String(s.name ?? "")));
      const verifyStep = findStep(steps, /resolvable/i);
      expect(verifyStep).toBeDefined();
      expect(String(verifyStep!.run ?? "")).toContain("npm view");
      // The check has to run after the publish and before the GitHub Release.
      expect(steps.indexOf(verifyStep!)).toBeGreaterThan(index);
      const releaseIndex = steps.findIndex((s) =>
        /create github release/i.test(String(s.name ?? "")),
      );
      expect(steps.indexOf(verifyStep!)).toBeLessThan(releaseIndex);
    });

    it("creates a GitHub Release and tolerates a re-run", () => {
      const releaseStep = findStep(steps, /github release/i);
      expect(releaseStep).toBeDefined();
      const run = String(releaseStep!.run ?? "");
      expect(run).toContain("gh release create");
      expect(run).toContain("gh release edit");
    });
  });

  describe("helm job", () => {
    let steps: Array<Record<string, unknown>>;

    beforeAll(() => {
      steps = stepsOf(jobOf(workflow, "helm"));
    });

    it("has packages:write permission", () => {
      const perms = jobOf(workflow, "helm").permissions as Record<string, string>;
      expect(perms.packages).toBe("write");
    });

    it("installs Helm", () => {
      const helmInstall = findStep(steps, /install.*helm|helm.*install|setup.*helm/i);
      expect(helmInstall).toBeDefined();
      expect(String(helmInstall!.uses ?? "")).toContain("helm");
    });

    it("lints the chart with helm lint", () => {
      const lintStep = findStep(steps, /lint/i);
      expect(lintStep).toBeDefined();
      expect(String(lintStep!.run ?? "")).toContain("helm lint");
    });

    it("packages the chart with helm package", () => {
      const packageStep = findStep(steps, /package/i);
      expect(packageStep).toBeDefined();
      expect(String(packageStep!.run ?? "")).toContain("helm package");
    });

    it("pushes chart to OCI registry at oci://ghcr.io", () => {
      const pushStep = findStep(steps, /push.*chart|chart.*push/i);
      expect(pushStep).toBeDefined();
      expect(String(pushStep!.run ?? "")).toContain("helm push");
      expect(String(pushStep!.run ?? "")).toContain("HELM_OCI_REGISTRY");
    });

    it("logs out of the registry after push", () => {
      expect(findStep(steps, /log.?out/i)).toBeDefined();
    });
  });
});

// ── Human-driven tagging contract ─────────────────────────────────────────────

describe("pnpm version release entry point", () => {
  it("root package.json carries a version so `pnpm version` can bump it", () => {
    expect(String(readRootPackageJson().version)).toMatch(/^\d+\.\d+\.\d+$/);
  });

  it("the version lifecycle hook adopts the bump into every manifest", () => {
    const scripts = readRootPackageJson().scripts as Record<string, string>;
    expect(scripts.version).toBe("bash scripts/version.sh adopt");
  });

  it("drops the old auto-commit version:bump script", () => {
    const scripts = readRootPackageJson().scripts as Record<string, string>;
    expect(scripts["version:bump"]).toBeUndefined();
  });

  it("tags the release commit with the v prefix the workflow matches", () => {
    const npmrc = fs.readFileSync(ROOT_NPMRC, "utf8");
    expect(npmrc).toMatch(/^tag-version-prefix=v$/m);
  });

  it("uses a repo-convention commit message for the release commit", () => {
    const npmrc = fs.readFileSync(ROOT_NPMRC, "utf8");
    expect(npmrc).toMatch(/^message=chore: release v%s$/m);
  });

  // GitHub applies skip instructions to every push event, including the tag push
  // that triggers Release. A [skip ci] release commit would silently publish nothing.
  it("keeps skip-ci markers out of the release commit message", () => {
    const npmrc = fs.readFileSync(ROOT_NPMRC, "utf8");
    const message = npmrc.match(/^message=(.*)$/m)?.[1] ?? "";
    expect(message).not.toMatch(/\[(skip ci|ci skip|no ci|skip actions|actions skip)\]/i);
  });
});

describe("version.sh verify-tag", () => {
  function makeTree(version: string, buildNum = 1000): string {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), "verify-tag-"));
    for (const dir of [
      "scripts",
      "backend",
      path.join("cli", "src"),
      path.join("charts", "skills-registry"),
      path.join("skills.local", "skillkit-update-protocol-guide"),
      path.join("skills", "skillkit-guide"),
    ]) {
      fs.mkdirSync(path.join(root, dir), { recursive: true });
    }

    for (const rel of [
      path.join("scripts", "version.sh"),
      "package.json",
      path.join("backend", "package.json"),
      path.join("cli", "package.json"),
      path.join("cli", "src", "index.ts"),
      path.join("charts", "skills-registry", "Chart.yaml"),
      path.join("skills.local", "skillkit-update-protocol-guide", "SKILL.md"),
      path.join("skills", "skillkit-guide", "SKILL.md"),
    ]) {
      fs.copyFileSync(path.join(REPO_ROOT, rel), path.join(root, rel));
    }

    fs.writeFileSync(path.join(root, "VERSION"), `VERSION=${version}\nBUILD_NUM=${buildNum}\n`);
    execFileSync("bash", [path.join(root, "scripts", "version.sh"), "sync"], {
      cwd: root,
      stdio: "pipe",
    });
    return root;
  }

  function verifyTag(root: string, tag: string): void {
    execFileSync("bash", [path.join(root, "scripts", "version.sh"), "verify-tag", tag], {
      cwd: root,
      stdio: "pipe",
    });
  }

  it("accepts a tag that matches VERSION", () => {
    const root = makeTree("3.4.5");
    expect(() => verifyTag(root, "v3.4.5")).not.toThrow();
  });

  it("accepts the bare x.y.z form of the tag", () => {
    const root = makeTree("3.4.5");
    expect(() => verifyTag(root, "3.4.5")).not.toThrow();
  });

  it("rejects a tag that does not match VERSION", () => {
    const root = makeTree("3.4.5");
    expect(() => verifyTag(root, "v3.4.6")).toThrow();
  });

  it("rejects a non-release tag", () => {
    const root = makeTree("3.4.5");
    expect(() => verifyTag(root, "v3.4.5-rc.1")).toThrow();
  });

  it("rejects publishing a dev version", () => {
    const root = makeTree("3.4.5-dev.1000-deadbeef");
    expect(() => verifyTag(root, "v3.4.5")).toThrow();
  });

  it("rejects a tree whose manifests drifted from VERSION", () => {
    const root = makeTree("3.4.5");
    const cliPkg = path.join(root, "cli", "package.json");
    const pkg = JSON.parse(fs.readFileSync(cliPkg, "utf8")) as { version: string };
    pkg.version = "3.4.4";
    fs.writeFileSync(cliPkg, `${JSON.stringify(pkg, null, 2)}\n`);

    expect(() => verifyTag(root, "v3.4.5")).toThrow();
  });

  it("requires a tag argument", () => {
    const root = makeTree("3.4.5");
    expect(() =>
      execFileSync("bash", [path.join(root, "scripts", "version.sh"), "verify-tag"], {
        cwd: root,
        stdio: "pipe",
      }),
    ).toThrow();
  });
});

describe("version.sh tagging boundaries", () => {
  it("never creates a commit, tag, or push of its own", () => {
    for (const invocation of gitInvocations(VERSION_SCRIPT)) {
      expect(invocation).not.toMatch(/\b(commit|tag|push)\b/);
    }
  });

  it("drops the --local-commit and --push-ref bump options", () => {
    const source = fs.readFileSync(VERSION_SCRIPT, "utf8");
    expect(source).not.toContain("--local-commit");
    expect(source).not.toContain("--push-ref");
  });
});
