/**
 * Parses a skill reference string into its components.
 * Format: "<author>/<name>[@version]"
 */
export interface SkillRef {
  author: string;
  name: string;
  version?: string;
}

export function parseRef(raw: string): SkillRef {
  const atIndex = raw.indexOf("@");
  const refPart = atIndex === -1 ? raw : raw.slice(0, atIndex);
  const version = atIndex === -1 ? undefined : raw.slice(atIndex + 1);

  const parts = refPart.split("/");
  if (parts.length !== 2 || !parts[0] || !parts[1]) {
    throw new Error(`Invalid skill ref: "${raw}". Expected format: <author>/<name>[@version]`);
  }

  return { author: parts[0], name: parts[1], version };
}

/** CLI configuration persisted to ~/.skillkitrc.json */
export interface CliConfig {
  token?: string;
  registry?: string;
  /** Whether to automatically check for CLI updates on each run (default: true) */
  checkUpdates?: boolean;
  /** Bearer token for authenticated GitHub Release API access (private repo support) */
  releaseToken?: string;
  /** Update-checker protocol plugin key (default: "github-release") */
  updateProtocol?: string;
  /** Whether the failure cooldown is active before showing repeated warnings (default: true) */
  cooldownEnabled?: boolean;
  /** Number of consecutive failures required before the cooldown warning gate activates (default: 3) */
  cooldownFailureThreshold?: number;
  /** Cooldown duration in milliseconds before warning again after a threshold breach (default: 86400000) */
  cooldownDurationMs?: number;
  /** Environment variables to inject into process.env on startup (lower priority than shell env) */
  env?: Record<string, string>;
}
