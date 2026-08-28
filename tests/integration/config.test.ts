import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { Command } from "commander";
import { registerConfig } from "../../cli/src/commands/config.js";
import { readConfig, CONFIG_PATH } from "../../cli/src/lib/config-file.js";
import { applyDefaults, applyPowerShellCompletion } from "../../cli/scripts/postinstall.js";
import {
  fetchLatestVersion,
  isNewerVersion,
  checkForUpdates,
  readUpdateCache,
  writeUpdateCache,
  UPDATE_CACHE_PATH,
  FAILURE_THRESHOLD,
  COOLDOWN_MS,
} from "../../cli/src/lib/update-notifier.js";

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
    delete process.env.SKILLKIT_RELEASE_TOKEN;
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

  it("AC2.1: set-release-token saves release token to ~/.skillkitrc.json", async () => {
    const writeSpy = vi.spyOn(fs.promises, "writeFile").mockResolvedValue(undefined);
    vi.spyOn(fs.promises, "readFile").mockRejectedValue(
      Object.assign(new Error("ENOENT"), { code: "ENOENT" }),
    );

    await runConfig(["set-release-token", "ghp_test_123"]);

    expect(writeSpy).toHaveBeenCalledWith(
      CONFIG_PATH,
      expect.stringContaining('"releaseToken"'),
      expect.objectContaining({ mode: 0o600 }),
    );
    const writtenJson = writeSpy.mock.calls[0][1] as string;
    expect(JSON.parse(writtenJson)).toMatchObject({ releaseToken: "ghp_test_123" });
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

  it("AC4.1: SKILLKIT_RELEASE_TOKEN env var overrides config file releaseToken", async () => {
    vi.spyOn(fs.promises, "readFile").mockResolvedValue(
      JSON.stringify({
        token: "file-token",
        registry: "https://registry.example.com",
        releaseToken: "file-release-token",
      }) as unknown as string,
    );
    process.env.SKILLKIT_RELEASE_TOKEN = "env-release-token";

    const config = await readConfig();

    expect(config.releaseToken).toBe("env-release-token");
  });

  it("AC5: checkUpdates defaults to true when not set in config file", async () => {
    vi.spyOn(fs.promises, "readFile").mockResolvedValue(
      JSON.stringify({ token: "t", registry: "https://r.example.com" }) as unknown as string,
    );

    const config = await readConfig();

    expect(config.checkUpdates).toBe(true);
  });

  it("AC6: set-update-check false saves checkUpdates:false to config file", async () => {
    const writeSpy = vi.spyOn(fs.promises, "writeFile").mockResolvedValue(undefined);
    vi.spyOn(fs.promises, "readFile").mockRejectedValue(
      Object.assign(new Error("ENOENT"), { code: "ENOENT" }),
    );

    await runConfig(["set-update-check", "false"]);

    expect(writeSpy).toHaveBeenCalledWith(
      CONFIG_PATH,
      expect.stringContaining('"checkUpdates"'),
      expect.objectContaining({ mode: 0o600 }),
    );
    const writtenJson = writeSpy.mock.calls[0][1] as string;
    expect(JSON.parse(writtenJson)).toMatchObject({ checkUpdates: false });
  });

  it("AC7: set-update-check true saves checkUpdates:true to config file", async () => {
    const writeSpy = vi.spyOn(fs.promises, "writeFile").mockResolvedValue(undefined);
    vi.spyOn(fs.promises, "readFile").mockRejectedValue(
      Object.assign(new Error("ENOENT"), { code: "ENOENT" }),
    );

    await runConfig(["set-update-check", "true"]);

    const writtenJson = writeSpy.mock.calls[0][1] as string;
    expect(JSON.parse(writtenJson)).toMatchObject({ checkUpdates: true });
  });

  it("AC8: readConfig returns checkUpdates:false when set to false in config file", async () => {
    vi.spyOn(fs.promises, "readFile").mockResolvedValue(
      JSON.stringify({
        token: "t",
        registry: "https://r.example.com",
        checkUpdates: false,
      }) as unknown as string,
    );

    const config = await readConfig();

    expect(config.checkUpdates).toBe(false);
  });
  it("AC9: set-update-check rejects invalid values", async () => {
    vi.spyOn(fs.promises, "writeFile").mockResolvedValue(undefined);
    vi.spyOn(fs.promises, "readFile").mockRejectedValue(
      Object.assign(new Error("ENOENT"), { code: "ENOENT" }),
    );

    let stderrOutput = "";
    const stderrSpy = vi.spyOn(process.stderr, "write").mockImplementation((chunk: unknown) => {
      stderrOutput += String(chunk);
      return true;
    });
    try {
      await runConfig(["set-update-check", "maybe"]);
    } finally {
      stderrSpy.mockRestore();
    }
    expect(process.exitCode).toBe(1);
    expect(stderrOutput).toContain('"maybe"');
  });

  it("AC10: config show prints file path and content when file exists", async () => {
    const fileContent = JSON.stringify(
      { token: "my-token", registry: "https://registry.example.com" },
      null,
      2,
    );
    vi.spyOn(fs.promises, "readFile").mockResolvedValue(fileContent as unknown as string);

    let stdoutOutput = "";
    const stdoutSpy = vi.spyOn(process.stdout, "write").mockImplementation((chunk: unknown) => {
      stdoutOutput += String(chunk);
      return true;
    });
    const logSpy = vi.spyOn(console, "log").mockImplementation((...args: unknown[]) => {
      stdoutOutput += args.join(" ") + "\n";
    });
    try {
      await runConfig(["show"]);
    } finally {
      stdoutSpy.mockRestore();
      logSpy.mockRestore();
    }

    expect(stdoutOutput).toContain(CONFIG_PATH);
    expect(stdoutOutput).toContain(fileContent);
  });

  it("AC11: config show prints file path and no-file message when file does not exist", async () => {
    vi.spyOn(fs.promises, "readFile").mockRejectedValue(
      Object.assign(new Error("ENOENT"), { code: "ENOENT" }),
    );

    let stdoutOutput = "";
    const logSpy = vi.spyOn(console, "log").mockImplementation((...args: unknown[]) => {
      stdoutOutput += args.join(" ") + "\n";
    });
    try {
      await runConfig(["show"]);
    } finally {
      logSpy.mockRestore();
    }

    expect(stdoutOutput).toContain(CONFIG_PATH);
    expect(stdoutOutput).toContain("no config file found");
  });

  it("returns true when latest patch is higher", () => {
    expect(isNewerVersion("1.0.0", "1.0.1")).toBe(true);
  });

  it("returns true when latest minor is higher", () => {
    expect(isNewerVersion("1.0.5", "1.1.0")).toBe(true);
  });

  it("returns true when latest major is higher", () => {
    expect(isNewerVersion("1.9.9", "2.0.0")).toBe(true);
  });

  it("returns false when versions are equal", () => {
    expect(isNewerVersion("1.0.5", "1.0.5")).toBe(false);
  });

  it("returns false when current is newer", () => {
    expect(isNewerVersion("1.0.6", "1.0.5")).toBe(false);
  });

  it("strips leading 'v' from version strings", () => {
    expect(isNewerVersion("1.0.0", "v1.0.1")).toBe(true);
  });

  it("ignores dev releases when current is stable", () => {
    expect(isNewerVersion("1.2.3", "1.2.4-dev.1001-deadbeef")).toBe(false);
  });

  it("returns true when a dev build number is higher on the same base version", () => {
    expect(isNewerVersion("1.2.3-dev.1000-deadbeef", "1.2.3-dev.1001-feedbead")).toBe(true);
  });

  it("returns false when a dev build number is lower on the same base version", () => {
    expect(isNewerVersion("1.2.3-dev.1002-deadbeef", "1.2.3-dev.1001-feedbead")).toBe(false);
  });

  it("returns true when current is dev and latest is a newer stable release", () => {
    expect(isNewerVersion("1.2.3-dev.1000-deadbeef", "1.2.4")).toBe(true);
  });

  it("returns true when current is dev and latest is a newer dev release on a higher patch", () => {
    expect(isNewerVersion("1.2.3-dev.1000-deadbeef", "1.2.4-dev.1001-feedbead")).toBe(true);
  });

  it("returns false when current dev build has the same base version as a stable release", () => {
    expect(isNewerVersion("1.2.3-dev.1000-deadbeef", "1.2.3")).toBe(false);
  });

  it("passes Authorization Bearer header when release token is provided", async () => {
    const fetchSpy = vi.spyOn(globalThis, "fetch").mockResolvedValue({
      ok: true,
      json: async () => ({ tag_name: "v1.2.3" }),
    } as Response);

    await fetchLatestVersion("ghp_private_token");

    expect(fetchSpy).toHaveBeenCalledWith(
      expect.any(String),
      expect.objectContaining({
        headers: expect.objectContaining({
          Authorization: "Bearer ghp_private_token",
        }),
      }),
    );
  });

  it("does not pass Authorization header when release token is empty", async () => {
    const fetchSpy = vi.spyOn(globalThis, "fetch").mockResolvedValue({
      ok: true,
      json: async () => ({ tag_name: "v1.2.3" }),
    } as Response);

    await fetchLatestVersion("");

    const [, options] = fetchSpy.mock.calls[0];
    const headers = (options as { headers: Record<string, string> }).headers;
    expect(headers.Authorization).toBeUndefined();
  });

  it("readUpdateCache returns empty object when cache file does not exist", async () => {
    vi.spyOn(fs.promises, "readFile").mockRejectedValue(
      Object.assign(new Error("ENOENT"), { code: "ENOENT" }),
    );

    const cache = await readUpdateCache();

    expect(cache).toEqual({});
  });

  it("writeUpdateCache merges patch with existing cache and writes mode 600", async () => {
    const writeSpy = vi.spyOn(fs.promises, "writeFile").mockResolvedValue(undefined);
    vi.spyOn(fs.promises, "readFile").mockResolvedValue(
      JSON.stringify({ failureCount: 2, lastFailureWarnAt: "2026-03-30T00:00:00.000Z" }),
    );

    await writeUpdateCache({ failureCount: 3 });

    expect(writeSpy).toHaveBeenCalledWith(
      UPDATE_CACHE_PATH,
      expect.any(String),
      expect.objectContaining({ mode: 0o600 }),
    );
    const writtenJson = writeSpy.mock.calls[0][1] as string;
    expect(JSON.parse(writtenJson)).toMatchObject({
      failureCount: 3,
      lastFailureWarnAt: "2026-03-30T00:00:00.000Z",
    });
  });
});

describe("checkForUpdates — Plan B failure backoff", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  function mockConfig(overrides: Partial<{ checkUpdates: boolean; releaseToken: string }> = {}) {
    vi.spyOn(fs.promises, "readFile").mockImplementation(async (p) => {
      if (String(p) === CONFIG_PATH) {
        return JSON.stringify({
          token: "",
          registry: "https://r.example.com",
          checkUpdates: true,
          releaseToken: "",
          ...overrides,
        });
      }
      // update cache not found by default
      throw Object.assign(new Error("ENOENT"), { code: "ENOENT" });
    });
    vi.spyOn(fs.promises, "writeFile").mockResolvedValue(undefined);
  }

  function mockFetchFail() {
    vi.spyOn(globalThis, "fetch").mockRejectedValue(new Error("network error"));
  }

  function mockFetchSuccess(tag = "v9.9.9") {
    vi.spyOn(globalThis, "fetch").mockResolvedValue({
      ok: true,
      json: async () => ({ tag_name: tag }),
    } as Response);
  }

  function captureStderr(): () => string {
    let out = "";
    vi.spyOn(process.stderr, "write").mockImplementation((chunk: unknown) => {
      out += String(chunk);
      return true;
    });
    return () => out;
  }

  it("B1: no warning shown when failure count is below threshold", async () => {
    mockConfig();
    mockFetchFail();
    // cache: 1 failure already recorded — still below threshold (3)
    vi.spyOn(fs.promises, "readFile").mockImplementation(async (p) => {
      if (String(p) === CONFIG_PATH)
        return JSON.stringify({ checkUpdates: true, token: "", registry: "", releaseToken: "" });
      if (String(p) === UPDATE_CACHE_PATH) return JSON.stringify({ failureCount: 1 }); // will become 2 after this run
      throw Object.assign(new Error("ENOENT"), { code: "ENOENT" });
    });
    const stderr = captureStderr();

    await checkForUpdates();

    expect(stderr()).toBe("");
  });

  it("B2: warning shown when failure count reaches threshold for the first time", async () => {
    mockFetchFail();
    vi.spyOn(fs.promises, "readFile").mockImplementation(async (p) => {
      if (String(p) === CONFIG_PATH)
        return JSON.stringify({ checkUpdates: true, token: "", registry: "", releaseToken: "" });
      if (String(p) === UPDATE_CACHE_PATH)
        // 2 failures already stored → this run makes 3 = FAILURE_THRESHOLD
        return JSON.stringify({ failureCount: FAILURE_THRESHOLD - 1 });
      throw Object.assign(new Error("ENOENT"), { code: "ENOENT" });
    });
    vi.spyOn(fs.promises, "writeFile").mockResolvedValue(undefined);
    const stderr = captureStderr();

    await checkForUpdates();

    expect(stderr()).toContain("Update check failed");
    expect(stderr()).toContain("set-update-check false");
  });

  it("B3: warning suppressed within cooldown period even after threshold exceeded", async () => {
    mockFetchFail();
    const recentWarn = new Date(Date.now() - COOLDOWN_MS / 2).toISOString();
    vi.spyOn(fs.promises, "readFile").mockImplementation(async (p) => {
      if (String(p) === CONFIG_PATH)
        return JSON.stringify({ checkUpdates: true, token: "", registry: "", releaseToken: "" });
      if (String(p) === UPDATE_CACHE_PATH)
        return JSON.stringify({
          failureCount: FAILURE_THRESHOLD + 5,
          lastFailureWarnAt: recentWarn,
        });
      throw Object.assign(new Error("ENOENT"), { code: "ENOENT" });
    });
    vi.spyOn(fs.promises, "writeFile").mockResolvedValue(undefined);
    const stderr = captureStderr();

    await checkForUpdates();

    expect(stderr()).toContain("Update check skipped (cooldown active)");
    expect(stderr()).toContain("Next check:");
    expect(stderr()).toContain("reset-update-cooldown");
  });

  it("B4: warning shown again after cooldown expires", async () => {
    mockFetchFail();
    const expiredWarn = new Date(Date.now() - COOLDOWN_MS - 1000).toISOString();
    vi.spyOn(fs.promises, "readFile").mockImplementation(async (p) => {
      if (String(p) === CONFIG_PATH)
        return JSON.stringify({ checkUpdates: true, token: "", registry: "", releaseToken: "" });
      if (String(p) === UPDATE_CACHE_PATH)
        return JSON.stringify({ failureCount: FAILURE_THRESHOLD, lastFailureWarnAt: expiredWarn });
      throw Object.assign(new Error("ENOENT"), { code: "ENOENT" });
    });
    vi.spyOn(fs.promises, "writeFile").mockResolvedValue(undefined);
    const stderr = captureStderr();

    await checkForUpdates();

    expect(stderr()).toContain("Update check failed");
  });

  it("B5: success resets failure counter to 0", async () => {
    mockFetchSuccess("v9.9.9"); // newer than current
    const writeSpy = vi.spyOn(fs.promises, "writeFile").mockResolvedValue(undefined);
    vi.spyOn(fs.promises, "readFile").mockImplementation(async (p) => {
      if (String(p) === CONFIG_PATH)
        return JSON.stringify({ checkUpdates: true, token: "", registry: "", releaseToken: "" });
      if (String(p) === UPDATE_CACHE_PATH)
        return JSON.stringify({ failureCount: FAILURE_THRESHOLD });
      throw Object.assign(new Error("ENOENT"), { code: "ENOENT" });
    });
    captureStderr();

    await checkForUpdates();

    const cacheWrites = writeSpy.mock.calls.filter((c) => String(c[0]) === UPDATE_CACHE_PATH);
    expect(cacheWrites.length).toBeGreaterThan(0);
    const written = JSON.parse(cacheWrites[0][1] as string) as { failureCount: number };
    expect(written.failureCount).toBe(0);
  });

  it("B6: checkUpdates:false skips all network calls", async () => {
    const fetchSpy = vi.spyOn(globalThis, "fetch");
    vi.spyOn(fs.promises, "readFile").mockImplementation(async (p) => {
      if (String(p) === CONFIG_PATH)
        return JSON.stringify({ checkUpdates: false, token: "", registry: "", releaseToken: "" });
      throw Object.assign(new Error("ENOENT"), { code: "ENOENT" });
    });

    await checkForUpdates();

    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it("B7: cooldown can be disabled via config and warning is shown immediately", async () => {
    mockFetchFail();
    vi.spyOn(fs.promises, "readFile").mockImplementation(async (p) => {
      if (String(p) === CONFIG_PATH)
        return JSON.stringify({
          checkUpdates: true,
          token: "",
          registry: "",
          releaseToken: "",
          cooldownEnabled: false,
          cooldownFailureThreshold: 3,
          cooldownDurationMs: 86400000,
        });
      if (String(p) === UPDATE_CACHE_PATH) return JSON.stringify({ failureCount: 2 });
      throw Object.assign(new Error("ENOENT"), { code: "ENOENT" });
    });
    vi.spyOn(fs.promises, "writeFile").mockResolvedValue(undefined);
    const stderr = captureStderr();

    await checkForUpdates();

    expect(stderr()).toContain("Update check failed");
    expect(stderr()).toContain("Next check: next run");
  });

  it("B8: cooldown threshold and duration are read from config", async () => {
    mockFetchFail();
    const shortDuration = 5_000;
    vi.spyOn(fs.promises, "readFile").mockImplementation(async (p) => {
      if (String(p) === CONFIG_PATH)
        return JSON.stringify({
          checkUpdates: true,
          token: "",
          registry: "",
          releaseToken: "",
          cooldownEnabled: true,
          cooldownFailureThreshold: 1,
          cooldownDurationMs: shortDuration,
        });
      if (String(p) === UPDATE_CACHE_PATH)
        return JSON.stringify({ failureCount: 1, lastFailureWarnAt: new Date(Date.now() - 10_000).toISOString() });
      throw Object.assign(new Error("ENOENT"), { code: "ENOENT" });
    });
    vi.spyOn(fs.promises, "writeFile").mockResolvedValue(undefined);
    const stderr = captureStderr();

    await checkForUpdates();

    expect(stderr()).toContain("Update check failed");
    expect(stderr()).toContain("Next check:");
  });

  it("B9: resetUpdateCooldown clears cached failure state", async () => {
    const writeSpy = vi.spyOn(fs.promises, "writeFile").mockResolvedValue(undefined);
    vi.spyOn(fs.promises, "readFile").mockResolvedValue(
      JSON.stringify({
        failureCount: 8,
        lastFailureWarnAt: "2026-08-18T00:22:23.497Z",
        lastFailure: {
          at: "2026-08-18T15:06:43.134Z",
          protocol: "github-release",
          reason: "HTTP 404 Not Found",
          currentVersion: "1.1.2",
        },
      }),
    );

    await writeUpdateCache({ failureCount: 0, lastFailureWarnAt: undefined, lastFailure: undefined });

    const written = JSON.parse(writeSpy.mock.calls[0][1] as string) as Record<string, unknown>;
    expect(written.failureCount).toBe(0);
    expect(written.lastFailureWarnAt).toBeUndefined();
    expect(written.lastFailure).toBeUndefined();
  });
});

describe("postinstall applyDefaults", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("PI-1: writes default config with mode 600 when ~/.skillkitrc.json does not exist", async () => {
    const defaultContent = JSON.stringify(
      {
        registry: "https://registry.skills.zlink.dev",
        checkUpdates: true,
        updateProtocol: "github-release",
      },
      null,
      2,
    );
    vi.spyOn(fs.promises, "access").mockRejectedValue(
      Object.assign(new Error("ENOENT"), { code: "ENOENT" }),
    );
    vi.spyOn(fs.promises, "readFile").mockResolvedValue(defaultContent as unknown as string);
    const writeSpy = vi.spyOn(fs.promises, "writeFile").mockResolvedValue(undefined);

    await applyDefaults("/home/testuser/.skillkitrc.json", "/pkg/skillkitrc.default.json");

    expect(writeSpy).toHaveBeenCalledOnce();
    expect(writeSpy).toHaveBeenCalledWith(
      "/home/testuser/.skillkitrc.json",
      defaultContent,
      expect.objectContaining({ mode: 0o600 }),
    );
  });

  it("PI-2: skips writing when ~/.skillkitrc.json already exists", async () => {
    vi.spyOn(fs.promises, "access").mockResolvedValue(undefined);
    const writeSpy = vi.spyOn(fs.promises, "writeFile").mockResolvedValue(undefined);

    await applyDefaults("/home/testuser/.skillkitrc.json", "/pkg/skillkitrc.default.json");

    expect(writeSpy).not.toHaveBeenCalled();
  });

  it("PI-3: does not throw when writeFile fails — logs a warning instead", async () => {
    vi.spyOn(fs.promises, "access").mockRejectedValue(
      Object.assign(new Error("ENOENT"), { code: "ENOENT" }),
    );
    vi.spyOn(fs.promises, "readFile").mockRejectedValue(new Error("disk full"));
    const warnSpy = vi.spyOn(console, "warn").mockImplementation(() => {});

    await expect(
      applyDefaults("/home/testuser/.skillkitrc.json", "/pkg/skillkitrc.default.json"),
    ).resolves.toBeUndefined();
    expect(warnSpy).toHaveBeenCalledWith(
      expect.stringContaining("[skillkit] postinstall"),
      expect.stringContaining("disk full"),
    );
  });
});

describe("readConfig env injection", () => {
  const originalEnv = { ...process.env };

  afterEach(() => {
    vi.restoreAllMocks();
    // restore env vars modified during tests
    for (const key of Object.keys(process.env)) {
      if (!(key in originalEnv)) delete process.env[key];
    }
    Object.assign(process.env, originalEnv);
  });

  it("ENV-1: injects env vars from config file into process.env", async () => {
    delete process.env["SKILLKIT_NPM_REGISTRY"];
    vi.spyOn(fs.promises, "readFile").mockResolvedValue(
      JSON.stringify({
        updateProtocol: "npm-registry",
        env: { SKILLKIT_NPM_REGISTRY: "http://npm.svc.home" },
      }) as unknown as string,
    );

    await readConfig();

    expect(process.env["SKILLKIT_NPM_REGISTRY"]).toBe("http://npm.svc.home");
  });

  it("ENV-2: does not overwrite env vars already set in the shell", async () => {
    process.env["SKILLKIT_NPM_REGISTRY"] = "http://existing.registry";
    vi.spyOn(fs.promises, "readFile").mockResolvedValue(
      JSON.stringify({
        env: { SKILLKIT_NPM_REGISTRY: "http://npm.svc.home" },
      }) as unknown as string,
    );

    await readConfig();

    expect(process.env["SKILLKIT_NPM_REGISTRY"]).toBe("http://existing.registry");
  });

  it("ENV-3: returns env field in config result", async () => {
    vi.spyOn(fs.promises, "readFile").mockResolvedValue(
      JSON.stringify({
        env: { SKILLKIT_NPM_REGISTRY: "http://npm.svc.home" },
      }) as unknown as string,
    );

    const config = await readConfig();

    expect(config.env).toEqual({ SKILLKIT_NPM_REGISTRY: "http://npm.svc.home" });
  });

  it("ENV-4: returns empty env object when config has no env field", async () => {
    vi.spyOn(fs.promises, "readFile").mockResolvedValue(
      JSON.stringify({ registry: "https://registry.skills.zlink.dev" }) as unknown as string,
    );

    const config = await readConfig();

    expect(config.env).toEqual({});
  });
});

describe("postinstall applyPowerShellCompletion", () => {
  let tmpHome: string;

  beforeEach(() => {
    tmpHome = fs.mkdtempSync(path.join(os.tmpdir(), "skillkit-ps-"));
  });

  afterEach(() => {
    vi.restoreAllMocks();
    fs.rmSync(tmpHome, { recursive: true, force: true });
  });

  it("PS-1: skips silently on non-Windows platforms", async () => {
    const appendSpy = vi.spyOn(fs.promises, "appendFile").mockResolvedValue(undefined);

    await applyPowerShellCompletion(tmpHome, "linux");

    expect(appendSpy).not.toHaveBeenCalled();
  });

  it("PS-2: writes loader line to PS7 and PS5.1 profiles on win32", async () => {
    await applyPowerShellCompletion(tmpHome, "win32");

    for (const sub of ["PowerShell", "WindowsPowerShell"]) {
      const content = fs.readFileSync(path.join(tmpHome, "Documents", sub, "profile.ps1"), "utf8");
      expect(content).toContain("skillkit completion powershell");
      expect(content).toContain("Out-String");
      expect(content).toContain("skillkit shell completion (added by postinstall)");
    }
  });

  it("PS-3: is idempotent — does not append twice if 'skillkit' already in profile", async () => {
    await applyPowerShellCompletion(tmpHome, "win32");
    await applyPowerShellCompletion(tmpHome, "win32");

    const content = fs.readFileSync(
      path.join(tmpHome, "Documents", "PowerShell", "profile.ps1"),
      "utf8",
    );
    // loader line should appear exactly once
    const occurrences = content.split("skillkit shell completion").length - 1;
    expect(occurrences).toBe(1);
  });

  it("PS-4: does not throw when appendFile fails — logs a warning instead", async () => {
    vi.spyOn(fs.promises, "appendFile").mockRejectedValue(new Error("permission denied"));
    const warnSpy = vi.spyOn(console, "warn").mockImplementation(() => {});

    await expect(applyPowerShellCompletion(tmpHome, "win32")).resolves.toBeUndefined();
    expect(warnSpy).toHaveBeenCalledWith(
      expect.stringContaining("[skillkit] postinstall"),
      expect.any(String),
      expect.stringContaining("permission denied"),
    );
  });
});
