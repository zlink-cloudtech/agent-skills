import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import type { CliConfig } from "../types/index.js";

export const CONFIG_PATH = path.join(os.homedir(), ".skillkitrc.json");
const DEFAULT_REGISTRY = "https://registry.skills.zlink.dev";

/**
 * Reads config with env var priority (FR-010):
 *   SKILLKIT_TOKEN > ~/.skillkitrc.json token
 *   SKILLKIT_REGISTRY > ~/.skillkitrc.json registry > default
 *   SKILLKIT_RELEASE_TOKEN > ~/.skillkitrc.json releaseToken
 */
export async function readConfig(): Promise<Required<CliConfig>> {
  let fileConfig: Partial<CliConfig> = {};
  try {
    const content = await fs.promises.readFile(CONFIG_PATH, "utf8");
    fileConfig = JSON.parse(content) as Partial<CliConfig>;
  } catch {
    // file doesn't exist or is not valid JSON — use defaults
  }

  // Inject env vars from config file — shell/system env takes priority (FR-010)
  if (fileConfig.env) {
    for (const [key, value] of Object.entries(fileConfig.env)) {
      if (!process.env[key]) {
        process.env[key] = value;
      }
    }
  }

  const token = process.env.SKILLKIT_TOKEN ?? fileConfig.token ?? "";
  const registry = process.env.SKILLKIT_REGISTRY ?? fileConfig.registry ?? DEFAULT_REGISTRY;
  const checkUpdates = fileConfig.checkUpdates ?? true;
  const releaseToken = process.env.SKILLKIT_RELEASE_TOKEN ?? fileConfig.releaseToken ?? "";
  const updateProtocol = fileConfig.updateProtocol ?? "github-release";
  const cooldownEnabled = fileConfig.cooldownEnabled ?? true;
  const cooldownFailureThreshold = Number(fileConfig.cooldownFailureThreshold ?? 3);
  const cooldownDurationMs = Number(fileConfig.cooldownDurationMs ?? 24 * 60 * 60 * 1000);
  const env = fileConfig.env ?? {};

  return {
    token,
    registry,
    checkUpdates,
    releaseToken,
    updateProtocol,
    cooldownEnabled,
    cooldownFailureThreshold,
    cooldownDurationMs,
    env,
  };
}

/** Merges `patch` into the persisted config file and writes it with mode 600. FR-008/FR-009 */
export async function writeConfig(patch: Partial<CliConfig>): Promise<void> {
  let existing: Partial<CliConfig> = {};
  try {
    const content = await fs.promises.readFile(CONFIG_PATH, "utf8");
    existing = JSON.parse(content) as Partial<CliConfig>;
  } catch {
    // file doesn't exist yet
  }

  const merged = { ...existing, ...patch };
  await fs.promises.writeFile(CONFIG_PATH, JSON.stringify(merged, null, 2), {
    mode: 0o600,
  });
}

export { DEFAULT_REGISTRY };
