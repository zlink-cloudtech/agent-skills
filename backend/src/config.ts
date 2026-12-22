/**
 * Runtime configuration loaded from environment variables.
 * Env vars always take precedence over defaults.
 *
 * FR-017: REGISTRY_TOKEN
 * FR-018: REGISTRY_PUBLIC_READ
 */
import path from "node:path";

export interface ServerConfig {
  port: number;
  registryToken: string;
  publicRead: boolean;
  storageDir: string;
  upstreamsConfig?: string;
  upstreamSyncIntervalMs: number;
  upstreamTimeoutMs: number;
}

export function loadConfig(): ServerConfig {
  const port = parseInt(process.env.PORT ?? "3000", 10);
  const registryToken = process.env.REGISTRY_TOKEN ?? "";
  const publicRead = (process.env.REGISTRY_PUBLIC_READ ?? "true") !== "false";
  // Always resolve to absolute path so it is immune to process.chdir() in tests
  const storageDir = path.resolve(process.env.STORAGE_DIR ?? "./storage/skills");

  const upstreamsConfig = process.env.UPSTREAMS_CONFIG || undefined;
  const upstreamSyncIntervalMs =
    readIntegerEnv("UPSTREAM_SYNC_INTERVAL_SECONDS", 3600, 0, 2_147_483) * 1000;
  const upstreamTimeoutMs = readIntegerEnv("UPSTREAM_TIMEOUT_MS", 30000, 1);

  return {
    port,
    registryToken,
    publicRead,
    storageDir,
    upstreamsConfig,
    upstreamSyncIntervalMs,
    upstreamTimeoutMs,
  };
}

/** Read a non-negative integer setting, giving a field-specific error on invalid values. */
function readIntegerEnv(name: string, fallback: number, min: number, max = 2_147_483_647): number {
  const value = process.env[name];
  if (value === undefined) return fallback;
  const parsed = Number(value);
  if (value.trim() === "" || !Number.isSafeInteger(parsed) || parsed < min || parsed > max) {
    throw new Error(`${name} must be an integer between ${min} and ${max}`);
  }
  return parsed;
}

/**
 * Mask sensitive token: shows first 3 chars, rest as asterisks
 */
export function maskToken(token: string): string {
  if (!token) return "(not set)";
  if (token.length <= 3) return token;
  return token.slice(0, 3) + "*".repeat(token.length - 3);
}
