/** Agent identifier → local install path prefix (FR-003) */
export const AGENT_PATHS: Record<string, string> = {
  copilot: ".github/skills",
  claude: ".claude/skills",
  roo: ".roo/skills",
};

export type AgentName = keyof typeof AGENT_PATHS;

/**
 * Resolve the skills base directory (without skill name).
 * Used by the meta store to locate .skillkit-meta.json.
 * --output takes precedence over --agent.
 */
export function resolveSkillsBase(opts: { agent?: AgentName; output?: string }): string {
  return opts.output ?? AGENT_PATHS[opts.agent ?? "copilot"];
}

/**
 * Resolve the destination directory for a skill.
 * --output takes precedence over --agent (Edge Cases spec).
 */
export function resolveInstallPath(
  author: string,
  name: string,
  opts: { agent?: AgentName; output?: string },
): string {
  const base = resolveSkillsBase(opts);
  return `${base}/${name}`;
}
