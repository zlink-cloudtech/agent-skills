import chalk from "chalk";
import { readMeta } from "./meta-store.js";
import { readConfig } from "./config-file.js";
import { isNewerVersion } from "./update-notifier.js";
import { inferInstallArgs, listInstallLocations } from "./agent-paths.js";
import type { AgentName, InstallLocation } from "./agent-paths.js";
import type { SkillVersion } from "./registry-client.js";

/** Timeout for a single latest-version lookup in the post-command notice. */
const SKILL_CHECK_TIMEOUT_MS = 3000;

/**
 * Timeout used by the interactive `skillkit update` command. It runs as an
 * explicit, user-initiated action, so it can afford to wait longer than the
 * passive post-command notice (slow registries, CI machines under load).
 */
export const UPDATE_CHECK_TIMEOUT_MS = 10_000;

/** An installed, registry-sourced skill that can be checked for updates. */
export interface InstalledSkill {
  /** Meta store key (e.g. "mcp-builder", or "author/name" for namespaced agents). */
  name: string;
  /** Published ref, e.g. "anthropics/mcp-builder". */
  ref: string;
  /** Ref namespace (organization or author). */
  author: string;
  /** Skill name within the namespace. */
  skillName: string;
  /** Version recorded in the meta store at install time. */
  currentVersion: string;
  /** Absolute skills base directory the skill is installed under. */
  skillsBase: string;
  /** Canonical agent owning that directory. */
  agent: AgentName;
}

/** An installed skill with a newer version available in the registry. */
export interface SkillUpdate extends InstalledSkill {
  /** Newest version published in the registry. */
  latestVersion: string;
}

/** An installed skill whose latest version could not be resolved. */
export interface UpdateCheckFailure {
  skill: InstalledSkill;
  /** Human-readable reason (e.g. "HTTP 404", "fetch failed"). */
  reason: string;
}

/** Result of checking a set of installed skills for updates. */
export interface UpdateCheckResult {
  /** Skills with a strictly newer published version. */
  updates: SkillUpdate[];
  /** Skills whose check failed (registry unreachable, skill unpublished, timeout). */
  failures: UpdateCheckFailure[];
}

/**
 * Read every meta store under `locations` and return all registry-sourced skills
 * eligible for update checks. Local-source skills are skipped because they are
 * installed from the filesystem and have no published version to compare against.
 */
export async function scanInstalledSkills(
  locations: InstallLocation[] = listInstallLocations(),
): Promise<InstalledSkill[]> {
  const result: InstalledSkill[] = [];
  for (const location of locations) {
    const store = await readMeta(location.skillsBase);
    for (const [name, entry] of Object.entries(store.skills)) {
      if (entry.source === "local") continue;
      const slashIdx = entry.ref.indexOf("/");
      // Registry refs are "<author>/<name>"; anything else cannot be checked.
      if (slashIdx <= 0) continue;
      const author = entry.ref.slice(0, slashIdx);
      const skillName = entry.ref.slice(slashIdx + 1);
      if (!skillName) continue;
      result.push({
        name,
        ref: entry.ref,
        author,
        skillName,
        currentVersion: entry.version,
        skillsBase: location.skillsBase,
        agent: location.agent,
      });
    }
  }
  return result;
}

/**
 * Fetch the latest version string for a skill from the registry.
 * Never throws: returns the newest version, or a null version with a reason.
 */
async function fetchLatestSkillVersion(
  registry: string,
  author: string,
  name: string,
  token: string | undefined,
  timeoutMs: number,
): Promise<{ latest: string | null; reason?: string }> {
  const url = `${registry}/skills/${encodeURIComponent(author)}/${encodeURIComponent(name)}`;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(url, {
      headers: token ? { Authorization: `Bearer ${token}` } : undefined,
      signal: controller.signal,
    });
    if (!res.ok) return { latest: null, reason: `HTTP ${res.status}` };
    const data = (await res.json()) as { versions?: SkillVersion[] };
    if (!data.versions?.length) return { latest: null, reason: "no published versions" };
    // Registry returns versions in semver-descending order.
    return { latest: data.versions[0].version };
  } catch (err) {
    const reason =
      err instanceof Error && err.name === "AbortError"
        ? `timed out after ${timeoutMs}ms`
        : err instanceof Error
          ? err.message
          : String(err);
    return { latest: null, reason };
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Resolve the latest published version for every given skill, concurrently.
 * Returns the skills that have a newer version plus the ones that could not be
 * checked, so callers can distinguish "up to date" from "registry unavailable".
 */
export async function findSkillUpdates(
  registry: string,
  skills: InstalledSkill[],
  token?: string,
  timeoutMs: number = SKILL_CHECK_TIMEOUT_MS,
): Promise<UpdateCheckResult> {
  const results = await Promise.all(
    skills.map(async (skill) => {
      const { latest, reason } = await fetchLatestSkillVersion(
        registry,
        skill.author,
        skill.skillName,
        token,
        timeoutMs,
      );
      return { skill, latest, reason };
    }),
  );

  const updates: SkillUpdate[] = [];
  const failures: UpdateCheckFailure[] = [];
  for (const { skill, latest, reason } of results) {
    if (latest === null) {
      failures.push({ skill, reason: reason ?? "unknown error" });
    } else if (isNewerVersion(skill.currentVersion, latest)) {
      updates.push({ ...skill, latestVersion: latest });
    }
  }
  return { updates, failures };
}

/**
 * Checks all known install locations for skill updates and prints a notice to stderr.
 * Respects the `checkUpdates` config flag. Silently no-ops on any failure.
 */
export async function checkForSkillUpdates(): Promise<void> {
  try {
    const config = await readConfig();
    if (!config.checkUpdates) return;

    const installed = await scanInstalledSkills();
    if (installed.length === 0) return;

    const { updates } = await findSkillUpdates(
      config.registry,
      installed,
      config.token || undefined,
    );
    if (updates.length === 0) return;

    // Format aligned output. Chalk escape codes must not affect column widths,
    // so raw string lengths are used for padding calculations.
    const nameW = Math.max(...updates.map((u) => u.name.length));
    const verColW = Math.max(
      ...updates.map((u) => u.currentVersion.length + 3 + u.latestVersion.length),
      // " → " = 3 chars
    );

    let output = `\n${chalk.yellow("⚡ Skill updates available!")}\n`;
    for (const u of updates) {
      const rawVerStr = `${u.currentVersion} → ${u.latestVersion}`;
      const coloredVerStr = `${chalk.dim(u.currentVersion)} → ${chalk.cyan(u.latestVersion)}`;
      const verPad = " ".repeat(Math.max(0, verColW - rawVerStr.length));
      const args = inferInstallArgs(u.skillsBase);
      const cmd = chalk.bold(`skillkit download ${u.ref} ${args}`);
      output += `  ${u.name.padEnd(nameW)}  ${coloredVerStr}${verPad}  ${cmd}\n`;
    }
    output += `\n${chalk.dim("Run skillkit update to apply them.")}\n\n`;
    process.stderr.write(output);
  } catch {
    // Never let skill update checks crash the CLI.
  }
}
