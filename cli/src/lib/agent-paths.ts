/** Agent identifier → local install path prefix (FR-003) */
export const AGENT_PATHS: Record<string, string> = {
  copilot: '.github/skills',
  claude: '.claude/skills',
  roo: '.roo/skills',
};

export type AgentName = keyof typeof AGENT_PATHS;

/**
 * Resolve the destination directory for a skill.
 * --output takes precedence over --agent (Edge Cases spec).
 */
export function resolveInstallPath(
  author: string,
  name: string,
  opts: { agent?: AgentName; output?: string },
): string {
  if (opts.output) {
    return `${opts.output}/${name}`;
  }
  const base = AGENT_PATHS[opts.agent ?? 'copilot'];
  return `${base}/${author}/${name}`;
}
