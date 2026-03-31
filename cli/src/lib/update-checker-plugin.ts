/**
 * Update-checker plugin framework.
 *
 * Protocols are identified by a short string key (e.g. "github-release").
 * Each protocol implementation must satisfy the `UpdateCheckerPlugin` interface.
 *
 * The framework ships with a built-in `github-release` protocol and allows
 * external plugins to be registered at runtime.
 */

/** Context passed to every update-checker plugin at invocation time. */
export interface UpdateCheckerContext {
  /** Current CLI version (plain semver, e.g. "1.2.3"). */
  currentVersion: string;
  /** Optional bearer token (e.g. for private GitHub repos). */
  releaseToken?: string;
  /** Timeout in milliseconds for the network request. */
  timeoutMs: number;
}

/**
 * A single update-checker plugin.
 *
 * Implementations fetch the latest available version from an upstream
 * release source and return it as a plain semver string, or `null` on failure.
 */
export interface UpdateCheckerPlugin {
  /** Short human-readable name shown in diagnostic messages. */
  readonly name: string;

  /**
   * Fetch the latest version string from the upstream source.
   * Must return `null` (not throw) on any failure.
   */
  fetchLatestVersion(ctx: UpdateCheckerContext): Promise<string | null>;
}

/* ── Plugin registry ─────────────────────────────────────────────────── */

const registry = new Map<string, UpdateCheckerPlugin>();

/** Register a plugin under the given protocol key (case-insensitive). */
export function registerUpdateChecker(protocol: string, plugin: UpdateCheckerPlugin): void {
  registry.set(protocol.toLowerCase(), plugin);
}

/** Retrieve a registered plugin by protocol key (case-insensitive). */
export function getUpdateChecker(protocol: string): UpdateCheckerPlugin | undefined {
  return registry.get(protocol.toLowerCase());
}

/** Return all registered protocol keys (sorted). */
export function listUpdateCheckerProtocols(): string[] {
  return [...registry.keys()].sort();
}

/* ── Built-in: github-release ────────────────────────────────────────── */

/** Brand-managed: updated by `pnpm brand:apply` via brand-inventory.yaml (repo_url field). */
const GITHUB_REPO_URL = "https://github.com/zlink-cloudtech/agent-skills";
const GITHUB_RELEASES_API =
  GITHUB_REPO_URL.replace("https://github.com/", "https://api.github.com/repos/") +
  "/releases/latest";

const githubReleasePlugin: UpdateCheckerPlugin = {
  name: "github-release",

  async fetchLatestVersion(ctx: UpdateCheckerContext): Promise<string | null> {
    try {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), ctx.timeoutMs);
      try {
        const headers: Record<string, string> = {
          "User-Agent": "skillkit-cli",
          Accept: "application/vnd.github.v3+json",
        };
        if (ctx.releaseToken) {
          headers.Authorization = `Bearer ${ctx.releaseToken}`;
        }
        const res = await fetch(GITHUB_RELEASES_API, {
          headers,
          signal: controller.signal,
        });
        if (!res.ok) return null;
        const data = (await res.json()) as { tag_name?: string };
        return data.tag_name ? data.tag_name.replace(/^v/, "") : null;
      } finally {
        clearTimeout(timer);
      }
    } catch {
      return null;
    }
  },
};

// Self-register built-in protocol.
registerUpdateChecker("github-release", githubReleasePlugin);

/** Default protocol used when none is configured. */
export const DEFAULT_UPDATE_PROTOCOL = "github-release";
