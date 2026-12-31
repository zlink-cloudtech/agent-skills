import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { loadConfig } from "../../backend/src/config.js";

const PREFIXED = [
  "SKILLREG_PORT",
  "SKILLREG_TOKEN",
  "SKILLREG_PUBLIC_READ",
  "SKILLREG_STORAGE_DIR",
  "SKILLREG_UPSTREAMS_CONFIG",
  "SKILLREG_UPSTREAM_SYNC_INTERVAL_SECONDS",
  "SKILLREG_UPSTREAM_TIMEOUT_MS",
];
const LEGACY = [
  "PORT",
  "REGISTRY_TOKEN",
  "REGISTRY_PUBLIC_READ",
  "STORAGE_DIR",
  "UPSTREAMS_CONFIG",
  "UPSTREAM_SYNC_INTERVAL_SECONDS",
  "UPSTREAM_TIMEOUT_MS",
];

describe("backend environment variable prefix", () => {
  const saved: Record<string, string | undefined> = {};

  beforeEach(() => {
    for (const key of [...PREFIXED, ...LEGACY]) {
      saved[key] = process.env[key];
      delete process.env[key];
    }
  });

  afterEach(() => {
    for (const key of [...PREFIXED, ...LEGACY]) {
      if (saved[key] === undefined) delete process.env[key];
      else process.env[key] = saved[key];
    }
  });

  it("loads every server setting from SKILLREG_ prefixed variables", () => {
    process.env.SKILLREG_PORT = "4321";
    process.env.SKILLREG_TOKEN = "secret";
    process.env.SKILLREG_PUBLIC_READ = "false";
    process.env.SKILLREG_STORAGE_DIR = "./custom-storage";
    process.env.SKILLREG_UPSTREAMS_CONFIG = "/tmp/upstreams.yaml";
    process.env.SKILLREG_UPSTREAM_SYNC_INTERVAL_SECONDS = "0";
    process.env.SKILLREG_UPSTREAM_TIMEOUT_MS = "1234";

    const config = loadConfig();
    expect(config.port).toBe(4321);
    expect(config.registryToken).toBe("secret");
    expect(config.publicRead).toBe(false);
    expect(config.storageDir).toBe(path.resolve("./custom-storage"));
    expect(config.upstreamsConfig).toBe("/tmp/upstreams.yaml");
    expect(config.upstreamSyncIntervalMs).toBe(0);
    expect(config.upstreamTimeoutMs).toBe(1234);
  });

  it("ignores the old unprefixed names", () => {
    process.env.PORT = "4321";
    process.env.REGISTRY_TOKEN = "legacy";
    process.env.REGISTRY_PUBLIC_READ = "false";
    process.env.STORAGE_DIR = "/tmp/legacy";
    process.env.UPSTREAMS_CONFIG = "/tmp/legacy.yaml";
    process.env.UPSTREAM_SYNC_INTERVAL_SECONDS = "1";
    process.env.UPSTREAM_TIMEOUT_MS = "1";

    const config = loadConfig();
    expect(config.port).toBe(3000);
    expect(config.registryToken).toBe("");
    expect(config.publicRead).toBe(true);
    expect(config.storageDir).toBe(path.resolve("./storage/skills"));
    expect(config.upstreamsConfig).toBeUndefined();
    expect(config.upstreamSyncIntervalMs).toBe(3_600_000);
    expect(config.upstreamTimeoutMs).toBe(30000);
  });

  it("names the prefixed variable in invalid-number errors", () => {
    process.env.SKILLREG_UPSTREAM_TIMEOUT_MS = "abc";
    expect(() => loadConfig()).toThrow(/SKILLREG_UPSTREAM_TIMEOUT_MS/);
  });
});
