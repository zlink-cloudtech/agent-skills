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
