import fs from "node:fs";
import { describe, it, expect, vi, afterEach } from "vitest";
import { Command } from "commander";
import { registerConfig } from "../../cli/src/commands/config.js";
import { readConfig, CONFIG_PATH } from "../../cli/src/lib/config-file.js";

/**
 * User Story 5 — Configure the CLI
 * Acceptance Criteria: spec.md User Story 5 (AC 1–4)
 *
 * File I/O is intercepted via vi.spyOn to avoid touching the real
 * ~/.skillkitrc.json and to allow env-var precedence assertions in-process.
 */
describe("skillkit config", () => {
  afterEach(() => {
    vi.restoreAllMocks();
    process.exitCode = undefined;
    delete process.env.SKILLKIT_TOKEN;
    delete process.env.SKILLKIT_REGISTRY;
  });

  async function runConfig(args: string[]): Promise<void> {
    const program = new Command().exitOverride();
    registerConfig(program);
    await program.parseAsync(["node", "skillkit", "config", ...args]);
  }

  it("AC1: set-token saves token to ~/.skillkitrc.json with mode 600", async () => {
    const writeSpy = vi.spyOn(fs.promises, "writeFile").mockResolvedValue(undefined);
    vi.spyOn(fs.promises, "readFile").mockRejectedValue(
      Object.assign(new Error("ENOENT"), { code: "ENOENT" }),
    );

    await runConfig(["set-token", "abc123"]);

    expect(writeSpy).toHaveBeenCalledWith(
      CONFIG_PATH,
      expect.stringContaining('"token"'),
      expect.objectContaining({ mode: 0o600 }),
    );
    const writtenJson = writeSpy.mock.calls[0][1] as string;
    expect(JSON.parse(writtenJson)).toMatchObject({ token: "abc123" });
  });

  it("AC2: set-registry saves custom registry URL to ~/.skillkitrc.json", async () => {
    const writeSpy = vi.spyOn(fs.promises, "writeFile").mockResolvedValue(undefined);
    vi.spyOn(fs.promises, "readFile").mockRejectedValue(
      Object.assign(new Error("ENOENT"), { code: "ENOENT" }),
    );

    await runConfig(["set-registry", "https://my-registry.example.com"]);

    expect(writeSpy).toHaveBeenCalledWith(
      CONFIG_PATH,
      expect.stringContaining('"registry"'),
      expect.objectContaining({ mode: 0o600 }),
    );
    const writtenJson = writeSpy.mock.calls[0][1] as string;
    expect(JSON.parse(writtenJson)).toMatchObject({ registry: "https://my-registry.example.com" });
  });

  it("AC3: SKILLKIT_TOKEN env var takes precedence over config file token", async () => {
    vi.spyOn(fs.promises, "readFile").mockResolvedValue(
      JSON.stringify({
        token: "file-token",
        registry: "https://registry.example.com",
      }) as unknown as string,
    );
    process.env.SKILLKIT_TOKEN = "env-token";

    const config = await readConfig();

    expect(config.token).toBe("env-token");
  });

  it("AC4: SKILLKIT_REGISTRY env var overrides config file registry", async () => {
    vi.spyOn(fs.promises, "readFile").mockResolvedValue(
      JSON.stringify({
        token: "file-token",
        registry: "https://registry.example.com",
      }) as unknown as string,
    );
    process.env.SKILLKIT_REGISTRY = "https://env-registry.example.com";

    const config = await readConfig();

    expect(config.registry).toBe("https://env-registry.example.com");
  });
});
