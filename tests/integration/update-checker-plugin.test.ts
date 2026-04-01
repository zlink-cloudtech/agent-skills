import fs from "node:fs";
import { describe, it, expect, vi, afterEach, beforeEach } from "vitest";
import { Command } from "commander";
import { registerConfig } from "../../cli/src/commands/config.js";
import { CONFIG_PATH, readConfig } from "../../cli/src/lib/config-file.js";
import {
  registerUpdateChecker,
  getUpdateChecker,
  listUpdateCheckerProtocols,
  DEFAULT_UPDATE_PROTOCOL,
  type UpdateCheckerPlugin,
  type UpdateCheckerContext,
} from "../../cli/src/lib/update-checker-plugin.js";
// Ensure npm-registry plugin is registered.
import "../../cli/src/lib/update-checker-npm-registry.js";
import { fetchLatestVersion, checkForUpdates } from "../../cli/src/lib/update-notifier.js";

/**
 * Update-checker plugin framework tests.
 *
 * Verifies:
 * - Built-in github-release protocol is registered
 * - Custom plugins can be registered and retrieved
 * - Plugin dispatch in fetchLatestVersion and checkForUpdates
 * - config set-update-protocol command
 * - readConfig returns updateProtocol default
 */
describe("update-checker plugin framework", () => {
  afterEach(() => {
    vi.restoreAllMocks();
    process.exitCode = undefined;
  });

  it("built-in github-release protocol is registered by default", () => {
    const plugin = getUpdateChecker("github-release");
    expect(plugin).toBeDefined();
    expect(plugin!.name).toBe("github-release");
  });

  it("DEFAULT_UPDATE_PROTOCOL is github-release", () => {
    expect(DEFAULT_UPDATE_PROTOCOL).toBe("github-release");
  });

  it("listUpdateCheckerProtocols includes github-release", () => {
    const protocols = listUpdateCheckerProtocols();
    expect(protocols).toContain("github-release");
  });

  it("getUpdateChecker returns undefined for unregistered protocol", () => {
    expect(getUpdateChecker("nonexistent-protocol")).toBeUndefined();
  });

  it("registerUpdateChecker registers a custom plugin", () => {
    const customPlugin: UpdateCheckerPlugin = {
      name: "custom-test",
      async fetchLatestVersion() {
        return "99.0.0";
      },
    };
    registerUpdateChecker("custom-test", customPlugin);
    expect(getUpdateChecker("custom-test")).toBe(customPlugin);
    expect(listUpdateCheckerProtocols()).toContain("custom-test");
  });

  it("protocol keys are case-insensitive", () => {
    const plugin: UpdateCheckerPlugin = {
      name: "case-test",
      async fetchLatestVersion() {
        return "1.0.0";
      },
    };
    registerUpdateChecker("Case-Test", plugin);
    expect(getUpdateChecker("case-test")).toBe(plugin);
    expect(getUpdateChecker("CASE-TEST")).toBe(plugin);
  });

  it("fetchLatestVersion uses github-release by default (via fetch mock)", async () => {
    const fetchSpy = vi.spyOn(globalThis, "fetch").mockResolvedValue({
      ok: true,
      json: async () => ({ tag_name: "v3.2.1" }),
    } as Response);

    const result = await fetchLatestVersion("token123");

    expect(fetchSpy).toHaveBeenCalled();
    expect(result).toBe("3.2.1");
  });

  it("fetchLatestVersion dispatches to custom protocol when specified", async () => {
    const customPlugin: UpdateCheckerPlugin = {
      name: "dispatch-test",
      async fetchLatestVersion(_ctx: UpdateCheckerContext) {
        return "42.0.0";
      },
    };
    registerUpdateChecker("dispatch-test", customPlugin);

    const result = await fetchLatestVersion("", "dispatch-test");
    expect(result).toBe("42.0.0");
  });

  it("fetchLatestVersion returns null for unknown protocol", async () => {
    const result = await fetchLatestVersion("", "unknown-protocol-xyz");
    expect(result).toBeNull();
  });

  it("fetchLatestVersion passes context to plugin", async () => {
    let receivedCtx: UpdateCheckerContext | undefined;
    const spyPlugin: UpdateCheckerPlugin = {
      name: "ctx-spy",
      async fetchLatestVersion(ctx: UpdateCheckerContext) {
        receivedCtx = ctx;
        return "1.0.0";
      },
    };
    registerUpdateChecker("ctx-spy", spyPlugin);

    await fetchLatestVersion("my-token", "ctx-spy");

    expect(receivedCtx).toBeDefined();
    expect(receivedCtx!.releaseToken).toBe("my-token");
    expect(receivedCtx!.timeoutMs).toBeGreaterThan(0);
    expect(receivedCtx!.currentVersion).toBeDefined();
  });
});

describe("checkForUpdates with custom protocol", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  function mockConfigWithProtocol(protocol: string) {
    vi.spyOn(fs.promises, "readFile").mockImplementation(async (p) => {
      if (String(p) === CONFIG_PATH)
        return JSON.stringify({
          checkUpdates: true,
          token: "",
          registry: "",
          releaseToken: "",
          updateProtocol: protocol,
        });
      // update cache not found
      throw Object.assign(new Error("ENOENT"), { code: "ENOENT" });
    });
    vi.spyOn(fs.promises, "writeFile").mockResolvedValue(undefined);
  }

  it("uses custom protocol from config in checkForUpdates", async () => {
    let pluginCalled = false;
    const testPlugin: UpdateCheckerPlugin = {
      name: "check-test",
      async fetchLatestVersion() {
        pluginCalled = true;
        return "99.0.0";
      },
    };
    registerUpdateChecker("check-test", testPlugin);
    mockConfigWithProtocol("check-test");

    // Suppress stderr
    vi.spyOn(process.stderr, "write").mockImplementation(() => true);

    await checkForUpdates();
    expect(pluginCalled).toBe(true);
  });

  it("checkForUpdates handles unknown protocol gracefully", async () => {
    mockConfigWithProtocol("totally-unknown");
    vi.spyOn(process.stderr, "write").mockImplementation(() => true);

    // Should not throw
    await checkForUpdates();
  });
});

describe("config set-update-protocol", () => {
  afterEach(() => {
    vi.restoreAllMocks();
    process.exitCode = undefined;
  });

  async function runConfig(args: string[]): Promise<void> {
    const program = new Command().exitOverride();
    registerConfig(program);
    await program.parseAsync(["node", "skillkit", "config", ...args]);
  }

  it("saves updateProtocol to config file", async () => {
    const writeSpy = vi.spyOn(fs.promises, "writeFile").mockResolvedValue(undefined);
    vi.spyOn(fs.promises, "readFile").mockRejectedValue(
      Object.assign(new Error("ENOENT"), { code: "ENOENT" }),
    );

    await runConfig(["set-update-protocol", "github-release"]);

    expect(writeSpy).toHaveBeenCalledWith(
      CONFIG_PATH,
      expect.stringContaining('"updateProtocol"'),
      expect.objectContaining({ mode: 0o600 }),
    );
    const writtenJson = writeSpy.mock.calls[0][1] as string;
    expect(JSON.parse(writtenJson)).toMatchObject({ updateProtocol: "github-release" });
  });

  it("normalizes protocol to lowercase", async () => {
    const writeSpy = vi.spyOn(fs.promises, "writeFile").mockResolvedValue(undefined);
    vi.spyOn(fs.promises, "readFile").mockRejectedValue(
      Object.assign(new Error("ENOENT"), { code: "ENOENT" }),
    );

    await runConfig(["set-update-protocol", "GitHub-Release"]);

    const writtenJson = writeSpy.mock.calls[0][1] as string;
    expect(JSON.parse(writtenJson)).toMatchObject({ updateProtocol: "github-release" });
  });

  it("warns but still saves unknown protocol", async () => {
    const writeSpy = vi.spyOn(fs.promises, "writeFile").mockResolvedValue(undefined);
    vi.spyOn(fs.promises, "readFile").mockRejectedValue(
      Object.assign(new Error("ENOENT"), { code: "ENOENT" }),
    );
    let stderrOutput = "";
    const stderrSpy = vi.spyOn(process.stderr, "write").mockImplementation((chunk: unknown) => {
      stderrOutput += String(chunk);
      return true;
    });

    await runConfig(["set-update-protocol", "my-custom-proto"]);

    stderrSpy.mockRestore();
    expect(stderrOutput).toContain("Warning");
    expect(stderrOutput).toContain("my-custom-proto");
    // Still written to config
    const writtenJson = writeSpy.mock.calls[0][1] as string;
    expect(JSON.parse(writtenJson)).toMatchObject({ updateProtocol: "my-custom-proto" });
  });
});

describe("readConfig updateProtocol", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("defaults updateProtocol to github-release when not in config file", async () => {
    vi.spyOn(fs.promises, "readFile").mockResolvedValue(
      JSON.stringify({ token: "t", registry: "https://r.example.com" }) as unknown as string,
    );

    const config = await readConfig();
    expect(config.updateProtocol).toBe("github-release");
  });

  it("reads updateProtocol from config file when set", async () => {
    vi.spyOn(fs.promises, "readFile").mockResolvedValue(
      JSON.stringify({
        token: "t",
        registry: "https://r.example.com",
        updateProtocol: "custom-proto",
      }) as unknown as string,
    );

    const config = await readConfig();
    expect(config.updateProtocol).toBe("custom-proto");
  });
});

describe("npm-registry update-checker plugin", () => {
  const npmPlugin = getUpdateChecker("npm-registry")!;

  beforeEach(() => {
    delete process.env.SKILLKIT_NPM_REGISTRY;
  });

  afterEach(() => {
    vi.restoreAllMocks();
    delete process.env.SKILLKIT_NPM_REGISTRY;
  });

  it("npm-registry protocol is registered at startup", () => {
    expect(npmPlugin).toBeDefined();
    expect(npmPlugin.name).toBe("npm-registry");
    expect(listUpdateCheckerProtocols()).toContain("npm-registry");
  });

  it("returns version from dist-tags.latest", async () => {
    vi.spyOn(globalThis, "fetch").mockResolvedValue({
      ok: true,
      json: async () => ({ "dist-tags": { latest: "2.3.4" } }),
    } as Response);

    const result = await npmPlugin.fetchLatestVersion({
      currentVersion: "1.0.0",
      timeoutMs: 3000,
    });

    expect(result).toBe("2.3.4");
  });

  it("returns null when dist-tags.latest is absent", async () => {
    vi.spyOn(globalThis, "fetch").mockResolvedValue({
      ok: true,
      json: async () => ({ "dist-tags": {} }),
    } as Response);

    const result = await npmPlugin.fetchLatestVersion({
      currentVersion: "1.0.0",
      timeoutMs: 3000,
    });

    expect(result).toBeNull();
  });

  it("returns null on non-OK HTTP response", async () => {
    vi.spyOn(globalThis, "fetch").mockResolvedValue({
      ok: false,
    } as Response);

    const result = await npmPlugin.fetchLatestVersion({
      currentVersion: "1.0.0",
      timeoutMs: 3000,
    });

    expect(result).toBeNull();
  });

  it("returns null on network error", async () => {
    vi.spyOn(globalThis, "fetch").mockRejectedValue(new Error("ECONNREFUSED"));

    const result = await npmPlugin.fetchLatestVersion({
      currentVersion: "1.0.0",
      timeoutMs: 100,
    });

    expect(result).toBeNull();
  });

  it("sends Authorization header when releaseToken is provided", async () => {
    const fetchSpy = vi.spyOn(globalThis, "fetch").mockResolvedValue({
      ok: true,
      json: async () => ({ "dist-tags": { latest: "1.5.0" } }),
    } as Response);

    await npmPlugin.fetchLatestVersion({
      currentVersion: "1.0.0",
      releaseToken: "secret-token",
      timeoutMs: 3000,
    });

    const [, init] = fetchSpy.mock.calls[0] as [string, RequestInit];
    const headers = init.headers as Record<string, string>;
    expect(headers["Authorization"]).toBe("Bearer secret-token");
  });

  it("omits Authorization header when releaseToken is absent", async () => {
    const fetchSpy = vi.spyOn(globalThis, "fetch").mockResolvedValue({
      ok: true,
      json: async () => ({ "dist-tags": { latest: "1.0.0" } }),
    } as Response);

    await npmPlugin.fetchLatestVersion({
      currentVersion: "1.0.0",
      timeoutMs: 3000,
    });

    const [, init] = fetchSpy.mock.calls[0] as [string, RequestInit];
    const headers = init.headers as Record<string, string>;
    expect(headers["Authorization"]).toBeUndefined();
  });

  it("uses SKILLKIT_NPM_REGISTRY env var as registry base URL", async () => {
    process.env.SKILLKIT_NPM_REGISTRY = "https://verdaccio.example.com";

    const fetchSpy = vi.spyOn(globalThis, "fetch").mockResolvedValue({
      ok: true,
      json: async () => ({ "dist-tags": { latest: "3.0.0" } }),
    } as Response);

    await npmPlugin.fetchLatestVersion({ currentVersion: "1.0.0", timeoutMs: 3000 });

    const [url] = fetchSpy.mock.calls[0] as [string];
    expect(url).toContain("verdaccio.example.com");
    expect(url).toContain("%40zlink-cloudtech%2Fskillkit");
  });

  it("strips trailing slash from SKILLKIT_NPM_REGISTRY", async () => {
    process.env.SKILLKIT_NPM_REGISTRY = "https://verdaccio.example.com/";

    const fetchSpy = vi.spyOn(globalThis, "fetch").mockResolvedValue({
      ok: true,
      json: async () => ({ "dist-tags": { latest: "3.0.0" } }),
    } as Response);

    await npmPlugin.fetchLatestVersion({ currentVersion: "1.0.0", timeoutMs: 3000 });

    const [url] = fetchSpy.mock.calls[0] as [string];
    // Ensure no double-slash after the host (i.e. trailing slash was stripped).
    expect(url).toMatch(/^https:\/\/verdaccio\.example\.com\//);
    expect(url.replace("https://", "")).not.toContain("//");
  });

  it("fetchLatestVersion dispatches to npm-registry protocol", async () => {
    vi.spyOn(globalThis, "fetch").mockResolvedValue({
      ok: true,
      json: async () => ({ "dist-tags": { latest: "5.0.0" } }),
    } as Response);

    const result = await fetchLatestVersion("", "npm-registry");
    expect(result).toBe("5.0.0");
  });
});
