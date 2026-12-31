import path from "node:path";
import fs from "node:fs";
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { Command } from "commander";
import { registerPublish } from "../../cli/src/commands/publish.js";
import { registerUnpublish } from "../../cli/src/commands/unpublish.js";
import { startMockServer } from "../helpers/mock-server.js";
import { useTempDir, MOCK_SKILL_DIR } from "../helpers/fixtures.js";
import * as configLib from "../../cli/src/lib/config-file.js";

/**
 * User Story: Unpublish a published skill version from the registry
 * CLI: skillkit unpublish <author>/<name>@<version> --force
 */
describe("skillkit unpublish", () => {
  const { getPath } = useTempDir();

  let server: { baseUrl: string; close: () => Promise<void> };
  let envBackup: NodeJS.ProcessEnv;
  let storageDir: string;

  beforeEach(async () => {
    envBackup = { ...process.env };
    const tmpDir = getPath();
    storageDir = path.join(tmpDir, "storage");
    process.env.SKILLREG_STORAGE_DIR = storageDir;
    process.env.SKILLREG_TOKEN = "***";
    server = await startMockServer();
    process.env.SKILLKIT_REGISTRY = server.baseUrl;
    process.env.SKILLKIT_TOKEN = "***";
  });

  afterEach(async () => {
    await server?.close();
    for (const key of Object.keys(process.env)) {
      if (!(key in envBackup)) delete process.env[key];
    }
    Object.assign(process.env, envBackup);
    process.exitCode = undefined;
    vi.restoreAllMocks();
  });

  async function runPublish(): Promise<void> {
    const program = new Command().exitOverride();
    registerPublish(program);
    await program.parseAsync(["node", "skillkit", "publish", MOCK_SKILL_DIR]);
  }

  async function runUnpublish(args: string[]): Promise<{ stdout: string; stderr: string }> {
    const stdoutChunks: string[] = [];
    const stderrChunks: string[] = [];
    const origOut = process.stdout.write.bind(process.stdout);
    const origErr = process.stderr.write.bind(process.stderr);
    process.stdout.write = (chunk: unknown) => {
      stdoutChunks.push(String(chunk));
      return true;
    };
    process.stderr.write = (chunk: unknown) => {
      stderrChunks.push(String(chunk));
      return true;
    };
    try {
      const program = new Command().exitOverride();
      registerUnpublish(program);
      await program.parseAsync(["node", "skillkit", ...args]);
    } finally {
      process.stdout.write = origOut;
      process.stderr.write = origErr;
    }
    return { stdout: stdoutChunks.join(""), stderr: stderrChunks.join("") };
  }

  it("AC1: deletes a specific version when --force is provided", async () => {
    await runPublish();
    const skillJson = path.join(storageDir, "anthropics", "mock-skill", "0.1.0", "SKILL.md");
    await expect(fs.promises.access(skillJson)).resolves.toBeUndefined();

    const { stdout } = await runUnpublish(["unpublish", "anthropics/mock-skill@0.1.0", "--force"]);
    expect(process.exitCode).toBeUndefined();
    expect(stdout).toContain("Unpublished anthropics/mock-skill@0.1.0");
    await expect(fs.promises.access(skillJson)).rejects.toThrow();
  });

  it("AC2: exits with error and no deletion when --force is omitted", async () => {
    await runPublish();
    const skillJson = path.join(storageDir, "anthropics", "mock-skill", "0.1.0", "SKILL.md");

    const { stderr } = await runUnpublish(["unpublish", "anthropics/mock-skill@0.1.0"]);

    expect(process.exitCode).toBe(1);
    expect(stderr).toContain("--force");
    await expect(fs.promises.access(skillJson)).resolves.toBeUndefined();
  });

  it("AC3: exits with error when ref has no version", async () => {
    const { stderr } = await runUnpublish(["unpublish", "anthropics/mock-skill", "--force"]);

    expect(process.exitCode).toBe(1);
    expect(stderr).toContain("@version");
  });

  it("AC4: exits with error when version does not exist in registry", async () => {
    const { stderr } = await runUnpublish(["unpublish", "anthropics/mock-skill@9.9.9", "--force"]);

    expect(process.exitCode).toBe(1);
    expect(stderr).toContain("404");
  });

  it("AC5: exits with error when no token is configured", async () => {
    vi.spyOn(configLib, "readConfig").mockResolvedValue({
      registry: server.baseUrl,
      token: "",
      checkUpdates: true,
      releaseToken: "",
      updateProtocol: "github-release",
      cooldownEnabled: true,
      cooldownFailureThreshold: 3,
      cooldownDurationMs: 24 * 60 * 60 * 1000,
      env: {},
    });

    const { stderr } = await runUnpublish(["unpublish", "anthropics/mock-skill@0.1.0", "--force"]);

    expect(process.exitCode).toBe(1);
    expect(stderr).toContain("token");
  });

  it("AC6: exits with 401 error when token is wrong", async () => {
    await runPublish();
    // Set a wrong token that doesn't match SKILLREG_TOKEN ("***")
    process.env.SKILLKIT_TOKEN = "wrong_token";

    const { stderr } = await runUnpublish(["unpublish", "anthropics/mock-skill@0.1.0", "--force"]);

    expect(process.exitCode).toBe(1);
    expect(stderr).toContain("401");
  });

  it("AC7: cleans up empty skill directory after last version is deleted", async () => {
    await runPublish();
    await runUnpublish(["unpublish", "anthropics/mock-skill@0.1.0", "--force"]);

    const skillDir = path.join(storageDir, "anthropics", "mock-skill");
    await expect(fs.promises.access(skillDir)).rejects.toThrow();
  });
});
