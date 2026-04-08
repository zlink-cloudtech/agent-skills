import { execSync } from "node:child_process";
import { describe, it, expect, vi, afterEach } from "vitest";
import { Command } from "commander";
import { registerUpdate, detectPackageManager, buildInstallCommand } from "../../cli/src/commands/update.js";
// Ensure built-in update-checker plugins are registered.
import "../../cli/src/lib/update-checker-plugin.js";
import "../../cli/src/lib/update-checker-npm-registry.js";
import {
  getCurrentVersion,
} from "../../cli/src/lib/update-notifier.js";

// Mock child_process so that execSync never actually calls npm/pnpm during tests.
vi.mock("node:child_process", () => ({
  execSync: vi.fn(),
}));

/**
 * skillkit update — upgrade CLI to the latest version
 */
describe("skillkit update", () => {
  async function runUpdate(args: string[] = []): Promise<{ stdout: string; stderr: string }> {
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
    const program = new Command().exitOverride();
    registerUpdate(program);
    try {
      await program.parseAsync(["node", "skillkit", "update", ...args]);
    } finally {
      stdoutSpy.mockRestore();
      stderrSpy.mockRestore();
    }
    return { stdout, stderr };
  }

  afterEach(() => {
    vi.restoreAllMocks();
    process.exitCode = undefined;
  });

  it("AC1: reports already up to date when no newer version is available", async () => {
    const current = getCurrentVersion();
    // Mock fetchLatestVersion to return the same version as current
    vi.spyOn(globalThis, "fetch").mockResolvedValue({
      ok: true,
      json: async () => ({ tag_name: `v${current}` }),
    } as Response);

    const { stdout } = await runUpdate();

    expect(stdout).toContain("Already up to date");
    expect(stdout).toContain(current);
  });

  it("AC2: uses pnpm when pnpm is available (pnpm takes priority over npm)", async () => {
    vi.spyOn(globalThis, "fetch").mockResolvedValue({
      ok: true,
      json: async () => ({ tag_name: "v99.99.99" }),
    } as Response);
    // Make pnpm --version succeed (first execSync call), then the actual install
    (execSync as ReturnType<typeof vi.fn>)
      .mockImplementationOnce(() => Buffer.from("9.0.0")) // pnpm --version
      .mockImplementationOnce(() => Buffer.from("")); // pnpm add -g …

    const { stdout } = await runUpdate();

    expect(stdout).toContain("Update available");
    expect(stdout).toContain("99.99.99");
    expect(stdout).toContain("pnpm");
    expect(execSync).toHaveBeenCalledWith(
      "pnpm add -g @zlink-cloudtech/skillkit@99.99.99",
      expect.objectContaining({ stdio: "inherit" }),
    );
    expect(stdout).toContain("Successfully updated to");
  });

  it("AC2b: falls back to npm when pnpm is not available", async () => {
    vi.spyOn(globalThis, "fetch").mockResolvedValue({
      ok: true,
      json: async () => ({ tag_name: "v99.99.99" }),
    } as Response);
    // Make pnpm --version throw (not found), then npm install succeeds
    (execSync as ReturnType<typeof vi.fn>)
      .mockImplementationOnce(() => { throw new Error("pnpm: not found"); }) // pnpm --version
      .mockImplementationOnce(() => Buffer.from("")); // npm install -g …

    const { stdout } = await runUpdate();

    expect(stdout).toContain("Update available");
    expect(stdout).toContain("99.99.99");
    expect(stdout).toContain("npm");
    expect(execSync).toHaveBeenCalledWith(
      "npm install -g @zlink-cloudtech/skillkit@99.99.99",
      expect.objectContaining({ stdio: "inherit" }),
    );
    expect(stdout).toContain("Successfully updated to");
  });

  it("AC3: sets non-zero exit code when latest version cannot be determined", async () => {
    vi.spyOn(globalThis, "fetch").mockRejectedValue(new Error("network error"));

    const { stderr } = await runUpdate();

    expect(stderr).toContain("could not determine the latest version");
    expect(process.exitCode).toBe(1);
  });

  it("AC4: displays current version before checking", async () => {
    const current = getCurrentVersion();
    vi.spyOn(globalThis, "fetch").mockResolvedValue({
      ok: true,
      json: async () => ({ tag_name: `v${current}` }),
    } as Response);

    const { stdout } = await runUpdate();

    expect(stdout).toContain("Current version");
    expect(stdout).toContain(current);
  });

  it("AC5: update command is registered with correct description", () => {
    const program = new Command().exitOverride();
    registerUpdate(program);

    const updateCmd = program.commands.find((c) => c.name() === "update");
    expect(updateCmd).toBeDefined();
    expect(updateCmd!.description()).toContain("latest version");
  });
});

describe("detectPackageManager", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("returns 'pnpm' when pnpm --version succeeds", () => {
    (execSync as ReturnType<typeof vi.fn>).mockImplementationOnce(() => Buffer.from("9.0.0"));
    expect(detectPackageManager()).toBe("pnpm");
    expect(execSync).toHaveBeenCalledWith("pnpm --version", { stdio: "pipe" });
  });

  it("returns 'npm' when pnpm --version throws", () => {
    (execSync as ReturnType<typeof vi.fn>).mockImplementationOnce(() => {
      throw new Error("pnpm: not found");
    });
    expect(detectPackageManager()).toBe("npm");
  });
});

describe("buildInstallCommand", () => {
  it("builds pnpm add -g command", () => {
    expect(buildInstallCommand("pnpm", "1.2.3")).toBe(
      "pnpm add -g @zlink-cloudtech/skillkit@1.2.3",
    );
  });

  it("builds npm install -g command", () => {
    expect(buildInstallCommand("npm", "1.2.3")).toBe(
      "npm install -g @zlink-cloudtech/skillkit@1.2.3",
    );
  });
});
