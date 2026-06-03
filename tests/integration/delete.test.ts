import path from "node:path";
import fs from "node:fs";
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { Command } from "commander";
import { registerDelete } from "../../cli/src/commands/delete.js";
import { registerUpload } from "../../cli/src/commands/upload.js";
import { startMockServer } from "../helpers/mock-server.js";
import { useTempDir, MOCK_SKILL_DIR } from "../helpers/fixtures.js";
import * as configLib from "../../cli/src/lib/config-file.js";

/**
 * User Story: Delete a published skill version from the registry
 * CLI: skillkit delete <author>/<name>@<version> --force
 */
describe("skillkit delete", () => {
  const { getPath } = useTempDir();

  let server: { baseUrl: string; close: () => Promise<void> };
  let envBackup: NodeJS.ProcessEnv;
  let storageDir: string;

  beforeEach(async () => {
    envBackup = { ...process.env };
    const tmpDir = getPath();
    storageDir = path.join(tmpDir, "storage");
    process.env.STORAGE_DIR = storageDir;
    process.env.REGISTRY_TOKEN="***";
    server = await startMockServer();
    process.env.SKILLKIT_REGISTRY = server.baseUrl;
    process.env.SKILLKIT_TOKEN="***";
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

  async function runUpload(): Promise<void> {
    const program = new Command().exitOverride();
    registerUpload(program);
    await program.parseAsync(["node", "skillkit", "upload", MOCK_SKILL_DIR]);
  }

  async function runDelete(args: string[]): Promise<{ stdout: string; stderr: string }> {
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
      registerDelete(program);
      await program.parseAsync(["node", "skillkit", ...args]);
    } finally {
      process.stdout.write = origOut;
      process.stderr.write = origErr;
    }
    return { stdout: stdoutChunks.join(""), stderr: stderrChunks.join("") };
  }

  it("AC1: deletes a specific version when --force is provided", async () => {
    await runUpload();
    const skillJson = path.join(storageDir, "anthropics", "mock-skill", "0.1.0", "SKILL.md");
    await expect(fs.promises.access(skillJson)).resolves.toBeUndefined();

    const { stdout } = await runDelete(["delete", "anthropics/mock-skill@0.1.0", "--force"]);
    expect(process.exitCode).toBeUndefined();
    expect(stdout).toContain("Deleted anthropics/mock-skill@0.1.0");
    await expect(fs.promises.access(skillJson)).rejects.toThrow();
  });

  it("AC2: exits with error and no deletion when --force is omitted", async () => {
    await runUpload();
    const skillJson = path.join(storageDir, "anthropics", "mock-skill", "0.1.0", "SKILL.md");

    const { stderr } = await runDelete(["delete", "anthropics/mock-skill@0.1.0"]);

    expect(process.exitCode).toBe(1);
    expect(stderr).toContain("--force");
    await expect(fs.promises.access(skillJson)).resolves.toBeUndefined();
  });

  it("AC3: exits with error when ref has no version", async () => {
    const { stderr } = await runDelete(["delete", "anthropics/mock-skill", "--force"]);

    expect(process.exitCode).toBe(1);
    expect(stderr).toContain("@version");
  });

  it("AC4: exits with error when version does not exist in registry", async () => {
    const { stderr } = await runDelete(["delete", "anthropics/mock-skill@9.9.9", "--force"]);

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
      env: {},
    });

    const { stderr } = await runDelete(["delete", "anthropics/mock-skill@0.1.0", "--force"]);

    expect(process.exitCode).toBe(1);
    expect(stderr).toContain("token");
  });

  it("AC6: exits with 401 error when token is wrong", async () => {
    await runUpload();
    // Set a wrong token that doesn't match REGISTRY_TOKEN ("***")
    process.env.SKILLKIT_TOKEN = "wrong_token";

    const { stderr } = await runDelete(["delete", "anthropics/mock-skill@0.1.0", "--force"]);

    expect(process.exitCode).toBe(1);
    expect(stderr).toContain("401");
  });

  it("AC7: cleans up empty skill directory after last version is deleted", async () => {
    await runUpload();
    await runDelete(["delete", "anthropics/mock-skill@0.1.0", "--force"]);

    const skillDir = path.join(storageDir, "anthropics", "mock-skill");
    await expect(fs.promises.access(skillDir)).rejects.toThrow();
  });
});