import os from "node:os";
import path from "node:path";

/** Agent identifier → project-local install path prefix (FR-003) */
export const AGENT_PATHS: Record<string, string> = {
  copilot: ".github/skills",
  claude: ".claude/skills",
  roo: ".roo/skills",
};

/** Agent identifier → global (home-directory) install path prefix */
export const AGENT_GLOBAL_PATHS: Record<string, string> = {
  copilot: path.join(os.homedir(), ".copilot", "skills"),
  claude: path.join(os.homedir(), ".claude", "skills"),
  roo: path.join(os.homedir(), ".roo", "skills"),
};

/**
 * Agent aliases: multiple agent names that share the same install behavior.
 * Maps alias → canonical agent name in AGENT_PATHS.
 * Agents built on the same upstream reuse the canonical agent's path without
 * duplicating any install logic.
 */
export const AGENT_ALIASES: Record<string, string> = {
  costrict: "roo",
};

/** A canonical (primary) agent name — has a direct entry in AGENT_PATHS. */
export type CanonicalAgentName = keyof typeof AGENT_PATHS;

/** Any valid agent name: canonical agents or their aliases. */
export type AgentName = CanonicalAgentName | keyof typeof AGENT_ALIASES;

/** All valid agent names (primary agents + aliases), ordered for display. */
export function getAllAgentNames(): string[] {
  return [...Object.keys(AGENT_PATHS), ...Object.keys(AGENT_ALIASES)];
}

/**
 * Resolve the skills base directory (without skill name).
 * Alias agent names are resolved to their canonical agent before path lookup.
 * Priority: --output > --global (home dir) > --agent (project-local, default).
 */
export function resolveSkillsBase(opts: {
  agent?: AgentName;
  output?: string;
  global?: boolean;
}): string {
  if (opts.output) return opts.output;
  const agentName = opts.agent ?? "copilot";
  const canonicalAgent = AGENT_ALIASES[agentName] ?? agentName;
  if (!(canonicalAgent in AGENT_PATHS)) {
    throw new Error(`Unknown agent: "${agentName}". Valid agents: ${getAllAgentNames().join(", ")}`);
  }
  if (opts.global) return AGENT_GLOBAL_PATHS[canonicalAgent];
  return AGENT_PATHS[canonicalAgent];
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
