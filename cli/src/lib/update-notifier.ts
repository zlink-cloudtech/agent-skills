import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import chalk from "chalk";
import { readConfig } from "./config-file.js";

/** Brand-managed: updated by `pnpm brand:apply` via brand-inventory.yaml (repo_url field). */
const GITHUB_REPO_URL = "https://github.com/zlink-cloudtech/agent-skills";
const GITHUB_RELEASES_API =
  GITHUB_REPO_URL.replace("https://github.com/", "https://api.github.com/repos/") +
  "/releases/latest";
const UPDATE_CHECK_TIMEOUT_MS = 3000;

/** Path to the local update-check state cache. */
export const UPDATE_CACHE_PATH = path.join(os.homedir(), ".skillkit-update-cache.json");

/**
 * Number of consecutive failures before showing the timeout warning.
 * Keeps noise low on transient network blips.
 */
export const FAILURE_THRESHOLD = 3;

/** After showing the failure warning, suppress further warnings for this many ms (24 h). */
export const COOLDOWN_MS = 24 * 60 * 60 * 1000;

export interface UpdateCache {
  /** ISO timestamp of the last time the failure warning was shown. */
  lastFailureWarnAt?: string;
  /** Consecutive failure count since last success. */
  failureCount?: number;
}

/** Read the update cache, returning an empty object on any error. */
export async function readUpdateCache(): Promise<UpdateCache> {
  try {
    const raw = await fs.promises.readFile(UPDATE_CACHE_PATH, "utf-8");
    return JSON.parse(raw) as UpdateCache;
  } catch {
    return {};
  }
}

/** Persist a partial patch to the update cache. */
export async function writeUpdateCache(patch: Partial<UpdateCache>): Promise<void> {
  const existing = await readUpdateCache();
  const merged = { ...existing, ...patch };
  try {
    await fs.promises.writeFile(UPDATE_CACHE_PATH, JSON.stringify(merged, null, 2), {
      mode: 0o600,
    });
  } catch {
    // Non-fatal: cache write failures must never crash the CLI.
  }
}

/** Returns the version string from the CLI's own package.json. */
export function getCurrentVersion(): string {
  try {
    const __dirname = dirname(fileURLToPath(import.meta.url));
    const pkgPath = join(__dirname, "../../package.json");
    const pkg = JSON.parse(fs.readFileSync(pkgPath, "utf-8")) as { version?: string };
    return pkg.version || "0.0.0";
  } catch {
    return "0.0.0";
  }
}

/**
 * Returns true when `latest` is strictly newer than `current`.
 * Both strings are plain semver (e.g. "1.2.3") with an optional leading "v".
 */
export function isNewerVersion(current: string, latest: string): boolean {
  const parse = (v: string) => v.replace(/^v/, "").split(".").map(Number);
  const [cMaj, cMin, cPat] = parse(current);
  const [lMaj, lMin, lPat] = parse(latest);
  if (lMaj !== cMaj) return lMaj > cMaj;
  if (lMin !== cMin) return lMin > cMin;
  return lPat > cPat;
}

/** Fetches the latest release tag from GitHub, or returns null on any failure. */
export async function fetchLatestVersion(releaseToken?: string): Promise<string | null> {
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), UPDATE_CHECK_TIMEOUT_MS);
    try {
      const headers: Record<string, string> = {
        "User-Agent": "skillkit-cli",
        Accept: "application/vnd.github.v3+json",
      };
      if (releaseToken) {
        headers.Authorization = `Bearer ${releaseToken}`;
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
}

/**
 * Checks whether a newer version of skillkit is available and, if so,
 * prints an update notification to stderr.
 *
 * Failure handling (Plan B):
 *   - On success: reset failure counter, show update notice if version is newer.
 *   - On failure (null result): increment failure counter.
 *     Only show the warning when counter reaches FAILURE_THRESHOLD AND the
 *     last warning was shown more than COOLDOWN_MS ago (or never shown).
 *
 * Silently no-ops when `checkUpdates` is false in config.
 */
export async function checkForUpdates(): Promise<void> {
  try {
    const config = await readConfig();
    if (!config.checkUpdates) return;

    const current = getCurrentVersion();
    const latest = await fetchLatestVersion(config.releaseToken);

    if (latest) {
      // Success — reset failure count.
      await writeUpdateCache({ failureCount: 0 });

      if (isNewerVersion(current, latest)) {
        process.stderr.write(
          `\n${chalk.yellow("⚡ Update available!")} ${chalk.dim(current)} → ${chalk.cyan(latest)}\n` +
            `   Run: ${chalk.bold("npm install -g @zlink-cloudtech/skillkit")}\n\n`,
        );
      }
    } else {
      // Failure — count up and conditionally warn.
      const cache = await readUpdateCache();
      const newCount = (cache.failureCount ?? 0) + 1;
      const now = Date.now();

      const lastWarnAt = cache.lastFailureWarnAt ? new Date(cache.lastFailureWarnAt).getTime() : 0;
      const cooldownExpired = now - lastWarnAt > COOLDOWN_MS;

      if (newCount >= FAILURE_THRESHOLD && cooldownExpired) {
        process.stderr.write(
          `\n${chalk.yellow("⚠  Update check failed")} after ${UPDATE_CHECK_TIMEOUT_MS / 1000}s ` +
            `(${newCount} consecutive failure${newCount > 1 ? "s" : ""}).\n` +
            `   Network may be slow or GitHub unavailable.\n` +
            `   Tip: run ${chalk.bold("skillkit config set-update-check false")} to disable.\n\n`,
        );
        await writeUpdateCache({
          failureCount: newCount,
          lastFailureWarnAt: new Date().toISOString(),
        });
      } else {
        await writeUpdateCache({ failureCount: newCount });
      }
    }
  } catch {
    // Never let the update check crash the CLI.
  }
}
