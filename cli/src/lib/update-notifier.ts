import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import chalk from "chalk";
import { readConfig } from "./config-file.js";
import {
  getUpdateChecker,
  DEFAULT_UPDATE_PROTOCOL,
  type UpdateCheckerContext,
  type PluginFetchResult,
} from "./update-checker-plugin.js";

const UPDATE_CHECK_TIMEOUT_MS = 3000;

/** Path to the local update-check state cache. */
export const UPDATE_CACHE_PATH = path.join(os.homedir(), ".skillkit-update-cache.json");

/**
 * Default number of consecutive failures before the warning gate activates.
 * This is overridden by the config fields `cooldownFailureThreshold` and `cooldownDurationMs`.
 */
export const FAILURE_THRESHOLD = 3;

/** Default cooldown window after warning is displayed (24 h). */
export const COOLDOWN_MS = 24 * 60 * 60 * 1000;

/** Reset the cooldown state so the next failure can warn again immediately. */
export async function resetUpdateCooldown(): Promise<void> {
  await writeUpdateCache({ failureCount: 0, lastFailureWarnAt: undefined, lastFailure: undefined });
}

/** Diagnostic snapshot of a single plugin failure stored in the update cache. */
export interface FailureCacheEntry {
  /** ISO timestamp of the failure. */
  at: string;
  /** Update-checker protocol key that was in use (e.g. "github-release"). */
  protocol: string;
  /** Request description from the plugin (method + URL), if provided. */
  request?: string;
  /** Human-readable failure reason from the plugin. */
  reason: string;
  /** CLI version in use at the time of the failure. */
  currentVersion: string;
}

export interface UpdateCache {
  /** ISO timestamp of the last time the failure warning was shown. */
  lastFailureWarnAt?: string;
  /** Consecutive failure count since last success. */
  failureCount?: number;
  /** Diagnostic snapshot of the most recent plugin failure. Cleared on success. */
  lastFailure?: FailureCacheEntry;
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

/** Persist a partial patch to the update cache. Keys set to `undefined` in the patch are removed. */
export async function writeUpdateCache(patch: Partial<UpdateCache>): Promise<void> {
  const existing = await readUpdateCache();
  const merged = { ...existing, ...patch };
  // Delete keys explicitly set to undefined in the patch (used to clear fields such as lastFailure).
  for (const key of Object.keys(patch) as (keyof UpdateCache)[]) {
    if (patch[key] === undefined) {
      delete merged[key];
    }
  }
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
 * Supports release versions (e.g. "1.2.3") and dev versions
 * (e.g. "1.2.3-dev.1000-deadbeef") with an optional leading "v".
 */
export function isNewerVersion(current: string, latest: string): boolean {
  const parse = (raw: string) => {
    const version = raw.replace(/^v/, "");
    const match = version.match(/^([0-9]+)\.([0-9]+)\.([0-9]+)(?:-dev\.([0-9]+)-([0-9a-f]{8}))?$/);
    if (!match) return null;

    return {
      major: Number(match[1]),
      minor: Number(match[2]),
      patch: Number(match[3]),
      isDev: Boolean(match[4]),
      buildNum: match[4] ? Number(match[4]) : null,
    };
  };

  const currentParsed = parse(current);
  const latestParsed = parse(latest);
  if (!currentParsed || !latestParsed) return false;

  const cMaj = currentParsed.major;
  const cMin = currentParsed.minor;
  const cPat = currentParsed.patch;
  const lMaj = latestParsed.major;
  const lMin = latestParsed.minor;
  const lPat = latestParsed.patch;

  if (!currentParsed.isDev && latestParsed.isDev) {
    return false;
  }

  if (lMaj !== cMaj) return lMaj > cMaj;
  if (lMin !== cMin) return lMin > cMin;
  if (lPat !== cPat) return lPat > cPat;

  if (!currentParsed.isDev) {
    return false;
  }

  if (!latestParsed.isDev) {
    return false;
  }

  return (latestParsed.buildNum ?? -1) > (currentParsed.buildNum ?? -1);
}

/**
 * Fetches the latest release tag using the configured update-checker plugin.
 * Falls back to the built-in github-release protocol when no protocol is specified.
 * Returns a PluginFetchResult with version null and a failure entry on any failure.
 */
export async function fetchLatestVersion(
  releaseToken?: string,
  protocol?: string,
): Promise<PluginFetchResult> {
  const key = protocol || DEFAULT_UPDATE_PROTOCOL;
  const plugin = getUpdateChecker(key);
  if (!plugin) {
    return { version: null, failure: { reason: `No plugin registered for protocol "${key}"` } };
  }

  const ctx: UpdateCheckerContext = {
    currentVersion: getCurrentVersion(),
    releaseToken,
    timeoutMs: UPDATE_CHECK_TIMEOUT_MS,
  };
  return plugin.fetchLatestVersion(ctx);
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
    const resolvedProtocol = config.updateProtocol || DEFAULT_UPDATE_PROTOCOL;
    const { version: latest, failure } = await fetchLatestVersion(
      config.releaseToken,
      resolvedProtocol,
    );

    if (latest) {
      // Success — reset failure count and clear last failure diagnostics.
      await writeUpdateCache({ failureCount: 0, lastFailure: undefined });

      if (isNewerVersion(current, latest)) {
        process.stderr.write(
          `\n${chalk.yellow("⚡ Update available!")} ${chalk.dim(current)} → ${chalk.cyan(latest)}\n` +
            `   Run: ${chalk.bold("npm install -g @zlink-cloudtech/skillkit")}\n\n`,
        );
      }
    } else {
      const cache = await readUpdateCache();
      const newCount = (cache.failureCount ?? 0) + 1;
      const now = Date.now();
      const threshold = Number.isFinite(config.cooldownFailureThreshold)
        ? Math.max(1, Number(config.cooldownFailureThreshold))
        : FAILURE_THRESHOLD;
      const durationMs = Number.isFinite(config.cooldownDurationMs)
        ? Math.max(0, Number(config.cooldownDurationMs))
        : COOLDOWN_MS;
      const cooldownEnabled = config.cooldownEnabled ?? true;
      const lastWarnAt = cache.lastFailureWarnAt ? new Date(cache.lastFailureWarnAt).getTime() : 0;
      const cooldownExpired = now - lastWarnAt > durationMs;

      const failurePatch: Partial<UpdateCache> = {
        failureCount: newCount,
        lastFailure: failure
          ? {
              at: new Date().toISOString(),
              protocol: resolvedProtocol,
              request: failure.request,
              reason: failure.reason,
              currentVersion: current,
            }
          : cache.lastFailure,
      };

      const shouldWarn =
        !cooldownEnabled || (newCount >= threshold && (lastWarnAt === 0 || cooldownExpired));

      if (shouldWarn) {
        const diag = failurePatch.lastFailure;
        const diagLine = diag
          ? `   ${chalk.dim(`[${diag.protocol}]`)} ${diag.request ? `${diag.request} → ` : ""}${diag.reason}\n`
          : `   Protocol: ${resolvedProtocol}\n`;
        const nextCheckLine = cooldownEnabled
          ? `   Next check: ${new Date(now + durationMs).toLocaleString()}\n`
          : `   Next check: next run\n`;
        process.stderr.write(
          `\n${chalk.yellow("⚠  Update check failed")} ` +
            `(${newCount} consecutive failure${newCount > 1 ? "s" : ""}).\n` +
            diagLine +
            nextCheckLine +
            `   Tip: run ${chalk.bold("skillkit config set-update-check false")} to disable.\n\n`,
        );
        await writeUpdateCache({ ...failurePatch, lastFailureWarnAt: new Date().toISOString() });
      } else if (cooldownEnabled && newCount >= threshold && lastWarnAt > 0 && !cooldownExpired) {
        // At/above threshold but cooldown still active — show a brief skip notice.
        const nextCheckTime = new Date(lastWarnAt + durationMs).toLocaleString();
        process.stderr.write(
          `\n${chalk.dim("⏭  Update check skipped (cooldown active).")} ` +
            `Next check: ${nextCheckTime}\n` +
            `   Tip: run ${chalk.bold("skillkit config reset-update-cooldown")} to reset.\n\n`,
        );
        await writeUpdateCache(failurePatch);
      } else {
        await writeUpdateCache(failurePatch);
      }
    }
  } catch {
    // Never let the update check crash the CLI.
  }
}
