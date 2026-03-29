import os from "node:os";
import path from "node:path";

/**
 * Canonical agent identifier → project-local install path prefix (FR-003).
 * Only canonical (first-class) agents are listed here.
 * Agents that share behavior with another agent are declared in AGENT_ALIASES.
 */
const CANONICAL_AGENT_PATHS: Record<string, string> = {
  copilot: ".github/skills",
  claude: ".claude/skills",
  roo: ".roo/skills",
};

/**
 * Canonical agent identifier → global (home-directory) install path prefix.
 * Only canonical agents are listed here; aliases resolve to their canonical paths.
 */
const CANONICAL_AGENT_GLOBAL_PATHS: Record<string, string> = {
  copilot: path.join(os.homedir(), ".copilot", "skills"),
  claude: path.join(os.homedir(), ".claude", "skills"),
  roo: path.join(os.homedir(), ".roo", "skills"),
};

/**
 * Agent aliases: maps an alias name to its canonical agent.
 *
 * Aliases share installation paths and all underlying behavior with their
 * canonical counterpart — the only distinction is the name visible to the user.
 * To add a new agent that reuses an existing one, add an entry here instead of
 * duplicating paths in CANONICAL_AGENT_PATHS.
 *
 * Example: "costrict" reuses "roo" paths (.roo/skills/…).
 */
export const AGENT_ALIASES: Record<string, keyof typeof CANONICAL_AGENT_PATHS> = {
  costrict: "roo",
};

/** All valid agent identifiers → project-local install path (canonical + aliases) */
export const AGENT_PATHS: Record<string, string> = {
  ...CANONICAL_AGENT_PATHS,
  ...Object.fromEntries(
    Object.entries(AGENT_ALIASES).map(([alias, canonical]) => [
      alias,
      CANONICAL_AGENT_PATHS[canonical],
    ]),
  ),
};

/** All valid agent identifiers → global install path (canonical + aliases) */
export const AGENT_GLOBAL_PATHS: Record<string, string> = {
  ...CANONICAL_AGENT_GLOBAL_PATHS,
  ...Object.fromEntries(
    Object.entries(AGENT_ALIASES).map(([alias, canonical]) => [
      alias,
      CANONICAL_AGENT_GLOBAL_PATHS[canonical],
    ]),
  ),
};

export type AgentName = keyof typeof AGENT_PATHS;

/**
 * Resolve the skills base directory (without skill name).
 * Used by the meta store to locate .skillkit-meta.json.
 * Priority: --output > --global (home dir) > --agent (project-local, default).
 */
export function resolveSkillsBase(opts: {
  agent?: AgentName;
  output?: string;
  global?: boolean;
}): string {
  if (opts.output) return opts.output;
  if (opts.global) return AGENT_GLOBAL_PATHS[opts.agent ?? "copilot"];
  return AGENT_PATHS[opts.agent ?? "copilot"];
}

/**
 * Resolve the destination directory for a skill.
 * --output takes precedence over --agent (Edge Cases spec).
 */
export function resolveInstallPath(
  author: string,
  name: string,
  opts: { agent?: AgentName; output?: string; global?: boolean },
): string {
  const base = resolveSkillsBase(opts);
  return `${base}/${name}`;
}
