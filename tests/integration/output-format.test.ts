import fs from "node:fs";
import path from "node:path";
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { Command } from "commander";
import type { Command as CommandType } from "commander";
import { addOutputFormatOption } from "../../cli/src/lib/output.js";
import { registerList } from "../../cli/src/commands/list.js";
import { registerShow } from "../../cli/src/commands/show.js";
import { registerInstalled } from "../../cli/src/commands/installed.js";
import { registerDownload } from "../../cli/src/commands/download.js";
import { registerSync } from "../../cli/src/commands/sync.js";
import { registerPack } from "../../cli/src/commands/pack.js";
import { registerConfig } from "../../cli/src/commands/config.js";
import { registerCompletion } from "../../cli/src/commands/completion.js";
import { registerInit } from "../../cli/src/commands/init.js";
import { registerPublish } from "../../cli/src/commands/publish.js";
import { registerUnpublish } from "../../cli/src/commands/unpublish.js";
import { writeMeta } from "../../cli/src/lib/meta-store.js";
import { CONFIG_PATH } from "../../cli/src/lib/config-file.js";
import { startMockServer } from "../helpers/mock-server.js";
import { useTempDir, MOCK_SKILL_DIR } from "../helpers/fixtures.js";
import { createLocalSkillsDir } from "../helpers/localSkillFixture.js";
import { StorageService } from "../../backend/src/services/storage.js";
import { packSkill } from "../../cli/src/lib/packager.js";
import { readSkillManifest } from "../../cli/src/lib/skill-frontmatter.js";
import type { SkillManifest } from "../../backend/src/types/skill.js";

interface RunResult {
  stdout: string;
  stderr: string;
}

/** Run a registered command and capture everything written to stdout/stderr. */
async function runCommand(
  register: (program: CommandType) => void,
  argv: string[],
  options: { rootOption?: boolean } = {},
): Promise<RunResult> {
  let stdout = "";
  let stderr = "";
  const stdoutSpy = vi.spyOn(process.stdout, "write").mockImplementation((chunk: unknown) => {
    stdout += String(chunk);
    return true;
  });
  const stderrSpy = vi.spyOn(process.stderr, "write").mockImplementation((chunk: unknown) => {
    stderr += String(chunk);
    return true;
  });
  const logSpy = vi.spyOn(console, "log").mockImplementation((...args: unknown[]) => {
    stdout += args.join(" ") + "\n";
  });
  try {
    const program = new Command().exitOverride();
    if (options.rootOption) addOutputFormatOption(program);
    register(program);
    await program.parseAsync(["node", "skillkit", ...argv]);
  } finally {
    stdoutSpy.mockRestore();
    stderrSpy.mockRestore();
    logSpy.mockRestore();
  }
  return { stdout, stderr };
}

function parseJson(stdout: string): {
  success: boolean;
  command: string;
  data?: Record<string, unknown>;
  error?: { message: string; code?: string };
} {
  // A JSON-mode stdout must be exactly one parseable JSON document.
  return JSON.parse(stdout) as ReturnType<typeof parseJson>;
}

describe("global --output-format json", () => {
  const { getPath } = useTempDir();

  let server: { baseUrl: string; close: () => Promise<void> };
  let envBackup: NodeJS.ProcessEnv;
  let originalCwd: string;

  beforeEach(async () => {
    envBackup = { ...process.env };
    originalCwd = process.cwd();

    const tmpDir = getPath();
    const storageDir = path.join(tmpDir, "storage");

    const tarball = await packSkill(MOCK_SKILL_DIR);
    const storage = new StorageService(storageDir);
    const rawManifest: SkillManifest = await readSkillManifest(MOCK_SKILL_DIR);
    await storage.saveSkill({ ...rawManifest, version: "1.0.0" }, tarball);
    await storage.saveSkill({ ...rawManifest, version: "2.0.0" }, tarball);
    await fs.promises.unlink(tarball);

    process.env.SKILLREG_STORAGE_DIR = storageDir;
    process.env.SKILLREG_TOKEN = "test-token";
    server = await startMockServer();
    process.env.SKILLKIT_REGISTRY = server.baseUrl;
    process.env.SKILLKIT_TOKEN = "test-token";
  });

  afterEach(async () => {
    process.chdir(originalCwd);
    await server?.close();
    for (const key of Object.keys(process.env)) {
      if (!(key in envBackup)) delete process.env[key];
    }
    Object.assign(process.env, envBackup);
    vi.restoreAllMocks();
    process.exitCode = undefined;
  });

  describe("list", () => {
    it("emits a JSON document with local and registry skills", async () => {
      const tmpDir = getPath();
      await createLocalSkillsDir(tmpDir, ["my-tool"]);
      process.chdir(tmpDir);

      const { stdout } = await runCommand(registerList, ["list", "--output-format", "json"]);
      const doc = parseJson(stdout);

      expect(doc.success).toBe(true);
      expect(doc.command).toBe("list");
      const skills = doc.data?.skills as Array<Record<string, unknown>>;
      expect(doc.data?.registryError).toBe(false);

      const local = skills.find((row) => row.name === "my-tool");
      expect(local).toMatchObject({ source: "local", version: "1.0.0", downloads: null });
      expect(local?.localPath).toBe(path.join("skills.local", "my-tool"));

      const registry = skills.find((row) => row.name === "anthropics/mock-skill");
      expect(registry).toMatchObject({ source: "registry", version: "2.0.0" });
    });

    it("reports registryError while keeping local skills when the registry is unreachable", async () => {
      const tmpDir = getPath();
      await createLocalSkillsDir(tmpDir, ["my-tool"]);
      process.chdir(tmpDir);
      process.env.SKILLKIT_REGISTRY = "http://localhost:1";

      const { stdout, stderr } = await runCommand(registerList, [
        "list",
        "--output-format",
        "json",
      ]);
      const doc = parseJson(stdout);

      expect(doc.success).toBe(true);
      expect(doc.data?.registryError).toBe(true);
      expect((doc.data?.skills as unknown[]).length).toBe(1);
      expect(stderr).toMatch(/registry unreachable/i);
      expect(process.exitCode).toBeUndefined();
    });

    it("accepts the global option before the subcommand", async () => {
      const tmpDir = getPath();
      process.chdir(tmpDir);

      const { stdout } = await runCommand(registerList, ["--output-format", "json", "list"], {
        rootOption: true,
      });
      const doc = parseJson(stdout);

      expect(doc.success).toBe(true);
      expect(doc.command).toBe("list");
    });
  });

  describe("installed", () => {
    it("emits installed entries and missing local sources", async () => {
      const tmpDir = getPath();
      const skillsBase = path.join(tmpDir, ".github", "skills");
      await writeMeta(skillsBase, {
        version: 1,
        skills: {
          "mcp-builder": {
            ref: "anthropics/mcp-builder",
            version: "1.2.0",
            installedAt: "2026-03-24T12:00:00.000Z",
          },
          "my-tool": {
            ref: "my-tool",
            version: "1.0.0",
            installedAt: "2026-03-24T13:00:00.000Z",
            source: "local",
            localPath: "skills.local/my-tool",
          },
        },
      });
      process.chdir(tmpDir);

      const { stdout, stderr } = await runCommand(registerInstalled, [
        "installed",
        "--output",
        skillsBase,
        "--output-format",
        "json",
      ]);
      const doc = parseJson(stdout);
      const skills = doc.data?.skills as Array<Record<string, unknown>>;

      expect(doc.success).toBe(true);
      expect(doc.data?.skillsBase).toBe(path.resolve(skillsBase));
      expect(skills.find((row) => row.name === "mcp-builder")).toMatchObject({
        source: "registry",
        version: "1.2.0",
        missing: false,
      });
      expect(skills.find((row) => row.name === "my-tool")).toMatchObject({
        source: "local",
        localPath: "skills.local/my-tool",
        missing: true,
      });
      expect(doc.data?.missingLocal).toEqual(["my-tool"]);
      expect(stderr).toMatch(/missing source directories/i);
    });
  });

  describe("show", () => {
    it("emits the registry version list", async () => {
      const tmpDir = getPath();
      process.chdir(tmpDir);

      const { stdout } = await runCommand(registerShow, [
        "show",
        "anthropics/mock-skill",
        "--output-format",
        "json",
      ]);
      const doc = parseJson(stdout);
      const registry = doc.data?.registry as Record<string, unknown>;

      expect(doc.success).toBe(true);
      expect(registry.ref).toBe("anthropics/mock-skill");
      expect((registry.versions as Array<{ version: string }>).map((v) => v.version)).toEqual([
        "2.0.0",
        "1.0.0",
      ]);
      expect(registry.skillMdPreview).toBeNull();
    });

    it("emits version metadata and the SKILL.md preview", async () => {
      const tmpDir = getPath();
      process.chdir(tmpDir);

      const { stdout } = await runCommand(registerShow, [
        "show",
        "anthropics/mock-skill@1.0.0",
        "--output-format",
        "json",
      ]);
      const doc = parseJson(stdout);
      const registry = doc.data?.registry as Record<string, unknown>;

      expect(registry.versions).toEqual([
        { version: "1.0.0", publishedAt: expect.any(String), downloads: expect.any(Number) },
      ]);
      expect(String(registry.skillMdPreview)).toContain("# Mock Skill");
    });

    it("emits local metadata for a local: ref", async () => {
      const tmpDir = getPath();
      await createLocalSkillsDir(tmpDir, ["my-tool"]);
      process.chdir(tmpDir);

      const { stdout } = await runCommand(registerShow, [
        "show",
        "local:my-tool",
        "--output-format",
        "json",
      ]);
      const doc = parseJson(stdout);
      const local = doc.data?.local as Record<string, unknown>;

      expect(doc.data?.registry).toBeNull();
      expect(local).toMatchObject({
        name: "my-tool",
        version: "1.0.0",
        location: path.join("skills.local", "my-tool"),
      });
    });

    it("reports a not-found error as JSON", async () => {
      const tmpDir = getPath();
      process.chdir(tmpDir);

      const { stdout } = await runCommand(registerShow, [
        "show",
        "local:missing-skill",
        "--output-format",
        "json",
      ]);
      const doc = parseJson(stdout);

      expect(doc.success).toBe(false);
      expect(doc.command).toBe("show");
      expect(doc.error?.code).toBe("not_found");
      expect(process.exitCode).toBe(1);
    });
  });

  describe("download", () => {
    it("emits the install result and installs the skill", async () => {
      const tmpDir = getPath();
      const outputPath = path.join(tmpDir, "skills");
      process.chdir(tmpDir);

      const { stdout } = await runCommand(registerDownload, [
        "download",
        "anthropics/mock-skill",
        "--agent",
        "copilot",
        "--output",
        outputPath,
        "--output-format",
        "json",
      ]);
      const doc = parseJson(stdout);
      const data = doc.data as Record<string, unknown>;

      expect(doc.success).toBe(true);
      expect(data).toMatchObject({
        ref: "anthropics/mock-skill",
        name: "mock-skill",
        version: "2.0.0",
        source: "registry",
        agent: "copilot",
        installed: true,
        alreadyInstalled: false,
      });
      expect(data.path).toBe(path.join(outputPath, "mock-skill"));
      await expect(
        fs.promises.access(path.join(outputPath, "mock-skill", "SKILL.md")),
      ).resolves.toBeUndefined();

      // A second run skips the install and reports it in the JSON document.
      const second = await runCommand(registerDownload, [
        "download",
        "anthropics/mock-skill",
        "--agent",
        "copilot",
        "--output",
        outputPath,
        "--output-format",
        "json",
      ]);
      const secondDoc = parseJson(second.stdout);
      expect(secondDoc.data).toMatchObject({ installed: false, alreadyInstalled: true });
    });

    it("rejects interactive mode when no ref is provided", async () => {
      const tmpDir = getPath();
      process.chdir(tmpDir);

      const { stdout } = await runCommand(registerDownload, [
        "download",
        "--output-format",
        "json",
      ]);
      const doc = parseJson(stdout);

      expect(doc.success).toBe(false);
      expect(doc.error?.code).toBe("interactive_not_supported");
      expect(process.exitCode).toBe(1);
    });

    it("reports an unknown local skill as JSON", async () => {
      const tmpDir = getPath();
      process.chdir(tmpDir);

      const { stdout } = await runCommand(registerDownload, [
        "download",
        "does-not-exist",
        "--agent",
        "copilot",
        "--output-format",
        "json",
      ]);
      const doc = parseJson(stdout);

      expect(doc.success).toBe(false);
      expect(doc.error?.code).toBe("not_found");
      expect(process.exitCode).toBe(1);
    });

    it("reports a missing version with available versions and a non-zero exit code", async () => {
      const tmpDir = getPath();
      process.chdir(tmpDir);

      const { stdout } = await runCommand(registerDownload, [
        "download",
        "anthropics/mock-skill@99.0.0",
        "--agent",
        "copilot",
        "--output",
        path.join(tmpDir, "skills"),
        "--output-format",
        "json",
      ]);
      const doc = parseJson(stdout);

      expect(doc.success).toBe(false);
      expect(doc.error?.message).toMatch(/99\.0\.0/);
      expect(doc.error?.message).toMatch(/1\.0\.0/);
      expect(process.exitCode).toBe(1);
    });
  });

  describe("sync", () => {
    it("emits installed and failed entries with a summary", async () => {
      const tmpDir = getPath();
      await createLocalSkillsDir(tmpDir, ["my-tool"]);
      await fs.promises.writeFile(
        path.join(tmpDir, ".skillkit.yaml"),
        "agent: copilot\nskills:\n  - local:my-tool\n  - local:missing-tool\n",
      );
      process.chdir(tmpDir);

      const { stdout, stderr } = await runCommand(registerSync, [
        "sync",
        "--output-format",
        "json",
      ]);
      const doc = parseJson(stdout);
      const data = doc.data as Record<string, unknown>;

      expect(doc.success).toBe(false);
      expect(doc.error?.code).toBe("sync_failed");
      expect(data.summary).toEqual({ installed: 1, failed: 1 });
      expect((data.installed as Array<Record<string, unknown>>)[0]).toMatchObject({
        ref: "local:my-tool",
        version: "1.0.0",
        source: "local",
      });
      expect((data.failed as Array<Record<string, unknown>>)[0]).toMatchObject({
        ref: "local:missing-tool",
      });
      // Progress lines move to stderr in JSON mode.
      expect(stderr).toContain("✓ local:my-tool@1.0.0");
      expect(stderr).toContain("✗ local:missing-tool");
      expect(process.exitCode).toBe(1);
    });

    it("sync init emits the created file path", async () => {
      const tmpDir = getPath();
      process.chdir(tmpDir);

      const { stdout } = await runCommand(registerSync, [
        "sync",
        "init",
        "--output-format",
        "json",
      ]);
      const doc = parseJson(stdout);

      expect(doc.success).toBe(true);
      expect(doc.data).toMatchObject({
        path: path.join(fs.realpathSync(tmpDir), ".skillkit.yaml"),
        created: true,
        overwritten: false,
      });
    });

    it("sync init refuses to overwrite without --force", async () => {
      const tmpDir = getPath();
      await fs.promises.writeFile(path.join(tmpDir, ".skillkit.yaml"), "agent: copilot\n");
      process.chdir(tmpDir);

      const { stdout } = await runCommand(registerSync, [
        "sync",
        "init",
        "--output-format",
        "json",
      ]);
      const doc = parseJson(stdout);

      expect(doc.success).toBe(false);
      expect(doc.error?.code).toBe("config_exists");
      expect(process.exitCode).toBe(1);
    });
  });

  describe("pack", () => {
    it("emits the package path and manifest metadata", async () => {
      const tmpDir = getPath();
      const skillDir = path.join(tmpDir, "pack-fixture");
      await fs.promises.cp(MOCK_SKILL_DIR, skillDir, { recursive: true });
      process.chdir(tmpDir);

      const { stdout } = await runCommand(registerPack, [
        "pack",
        skillDir,
        "--output-format",
        "json",
      ]);
      const doc = parseJson(stdout);
      const data = doc.data as Record<string, unknown>;

      expect(doc.success).toBe(true);
      expect(data).toMatchObject({ name: "mock-skill", namespace: "anthropics", version: "0.1.0" });
      expect(String(data.path)).toMatch(/\.skill$/);
      expect(Number(data.sizeBytes)).toBeGreaterThan(0);
      await expect(fs.promises.access(String(data.path))).resolves.toBeUndefined();
    });
  });

  describe("publish and unpublish", () => {
    it("publish emits the uploaded name, version and checksum", async () => {
      const { stdout } = await runCommand(registerPublish, [
        "publish",
        MOCK_SKILL_DIR,
        "--output-format",
        "json",
      ]);
      const doc = parseJson(stdout);
      const data = doc.data as Record<string, unknown>;

      expect(doc.success).toBe(true);
      expect(data).toMatchObject({
        name: "anthropics/mock-skill",
        version: "0.1.0",
        packageCreated: true,
        draftPromoted: false,
        package: null,
      });
      expect(String(data.sha256)).toHaveLength(64);
    });

    it("unpublish emits the removed ref", async () => {
      await runCommand(registerPublish, ["publish", MOCK_SKILL_DIR]);

      const { stdout } = await runCommand(registerUnpublish, [
        "unpublish",
        "anthropics/mock-skill@0.1.0",
        "--force",
        "--output-format",
        "json",
      ]);
      const doc = parseJson(stdout);

      expect(doc.success).toBe(true);
      expect(doc.data).toMatchObject({
        ref: "anthropics/mock-skill@0.1.0",
        author: "anthropics",
        name: "mock-skill",
        version: "0.1.0",
        unpublished: true,
      });
    });
  });

  describe("config", () => {
    it("config show redacts secrets", async () => {
      vi.spyOn(fs.promises, "readFile").mockResolvedValue(
        JSON.stringify(
          {
            token: "secret-token",
            releaseToken: "secret-release-token",
            registry: "https://registry.example.com",
            env: { SKILLKIT_TOKEN: "env-secret" },
          },
          null,
          2,
        ),
      );

      const { stdout } = await runCommand(registerConfig, [
        "config",
        "show",
        "--output-format",
        "json",
      ]);
      const doc = parseJson(stdout);
      const config = doc.data?.config as Record<string, unknown>;

      expect(doc.success).toBe(true);
      expect(doc.data?.configPath).toBe(CONFIG_PATH);
      expect(config.token).toBe("<redacted>");
      expect(config.releaseToken).toBe("<redacted>");
      expect(config.registry).toBe("https://registry.example.com");
      expect((config.env as Record<string, unknown>).SKILLKIT_TOKEN).toBe("<redacted>");
      expect(stdout).not.toContain("secret-token");
      expect(stdout).not.toContain("secret-release-token");
    });

    it("set-registry emits the saved value", async () => {
      vi.spyOn(fs.promises, "writeFile").mockResolvedValue(undefined);
      vi.spyOn(fs.promises, "readFile").mockRejectedValue(
        Object.assign(new Error("ENOENT"), { code: "ENOENT" }),
      );

      const { stdout } = await runCommand(registerConfig, [
        "config",
        "set-registry",
        "https://my-registry.example.com",
        "--output-format",
        "json",
      ]);
      const doc = parseJson(stdout);

      expect(doc.success).toBe(true);
      expect(doc.data).toMatchObject({
        key: "registry",
        value: "https://my-registry.example.com",
      });
    });
  });

  describe("completion", () => {
    it("emits the completion script as JSON", async () => {
      const { stdout } = await runCommand(registerCompletion, [
        "completion",
        "bash",
        "--output-format",
        "json",
      ]);
      const doc = parseJson(stdout);
      const data = doc.data as Record<string, unknown>;

      expect(doc.success).toBe(true);
      expect(data.shell).toBe("bash");
      expect(String(data.script)).toContain("_skillkit_completion");
      expect(String(data.script)).toContain("--output-format");
    });
  });

  describe("init", () => {
    it("emits the created paths and refuses to overwrite without --force", async () => {
      const tmpDir = getPath();
      const target = path.join(tmpDir, "new-skill");

      const first = parseJson(
        (await runCommand(registerInit, ["init", target, "--output-format", "json"])).stdout,
      );
      expect(first.success).toBe(true);
      expect(first.data).toMatchObject({
        path: target,
        skillMd: path.join(target, "SKILL.md"),
        created: true,
        overwritten: false,
      });

      const second = parseJson(
        (await runCommand(registerInit, ["init", target, "--output-format", "json"])).stdout,
      );
      expect(second.success).toBe(false);
      expect(second.error?.code).toBe("file_exists");
      expect(process.exitCode).toBe(1);
    });
  });
});
