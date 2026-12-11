import path from "node:path";
import chalk from "chalk";
import { readMeta } from "./meta-store.js";
import { readConfig } from "./config-file.js";
import { isNewerVersion } from "./update-notifier.js";
import { AGENT_GLOBAL_PATHS, AGENT_PATHS, inferInstallArgs } from "./agent-paths.js";
import type { SkillVersion } from "./registry-client.js";

const SKILL_CHECK_TIMEOUT_MS = 3000;

interface CheckableSkill {
  /** Short skill name (key in meta store, e.g. "mcp-builder") */
  name: string;
  /** Full ref, e.g. "anthropics/mcp-builder" */
  ref: string;
  currentVersion: string;
  skillsBase: string;
}

interface SkillUpdate extends CheckableSkill {
  latestVersion: string;
}

/**
 * All base directories that may contain installed skills, derived from the agent
 * path tables so a newly supported agent is scanned without editing this file.
 */
function getAllInstallLocations(): string[] {
  const cwd = process.cwd();
  const locations = [
    ...Object.values(AGENT_GLOBAL_PATHS),
    ...Object.values(AGENT_PATHS).map((relativePath) => path.join(cwd, relativePath)),
  ];
  // Aliases share a physical path; deduplicate so a shared meta store is read once.
  return [...new Set(locations.map((location) => path.resolve(location)))];
}

/** Read a meta store and return all registry-sourced skills eligible for update checks. */
async function scanLocation(skillsBase: string): Promise<CheckableSkill[]> {
  const store = await readMeta(skillsBase);
  const result: CheckableSkill[] = [];
  for (const [name, entry] of Object.entries(store.skills)) {
    if (entry.source === "local") continue;
    if (!entry.ref.includes("/")) continue;
    result.push({ name, ref: entry.ref, currentVersion: entry.version, skillsBase });
  }
  return result;
}

/** Fetch the latest version string for a skill from the registry. Returns null on any failure. */
async function fetchLatestSkillVersion(
  registry: string,
  author: string,
  name: string,
): Promise<string | null> {
  const url = `${registry}/skills/${encodeURIComponent(author)}/${encodeURIComponent(name)}`;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), SKILL_CHECK_TIMEOUT_MS);
  try {
    const res = await fetch(url, { signal: controller.signal });
    if (!res.ok) return null;
    const data = (await res.json()) as { versions?: SkillVersion[] };
    if (!data.versions?.length) return null;
    // Registry returns versions in semver-descending order.
    return data.versions[0].version;
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Checks all known install locations for skill updates and prints a notice to stderr.
 * Respects the `checkUpdates` config flag. Silently no-ops on any failure.
 */
export async function checkForSkillUpdates(): Promise<void> {
  try {
    const config = await readConfig();
    if (!config.checkUpdates) return;

    // Collect checkable skills from all locations.
    const allCheckable: CheckableSkill[] = [];
    for (const loc of getAllInstallLocations()) {
      const skills = await scanLocation(loc);
      allCheckable.push(...skills);
    }
    if (allCheckable.length === 0) return;

    // Concurrently fetch latest versions from the registry.
    const results = await Promise.allSettled(
      allCheckable.map(async (skill) => {
        const slashIdx = skill.ref.indexOf("/");
        const author = skill.ref.slice(0, slashIdx);
        const skillName = skill.ref.slice(slashIdx + 1);
        const latest = await fetchLatestSkillVersion(config.registry, author, skillName);
        return { skill, latest };
      }),
    );

    const updates: SkillUpdate[] = [];
    for (const result of results) {
      if (result.status === "rejected") continue;
      const { skill, latest } = result.value;
      if (latest && isNewerVersion(skill.currentVersion, latest)) {
        updates.push({ ...skill, latestVersion: latest });
      }
    }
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
    output += "\n";
    process.stderr.write(output);
  } catch {
    // Never let skill update checks crash the CLI.
  }
}
