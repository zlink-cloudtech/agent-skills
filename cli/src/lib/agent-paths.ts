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
  hermes: ".hermes/skills",
  dsh: ".agents/skills",
};

/**
 * DSH configuration root: `$DSH_HOME` when set, otherwise `~/.dsh` (the same default DSH uses).
 * Resolved on every call because it is runtime configuration, not a fixed path.
 */
export function resolveDshHome(): string {
  const fromEnv = process.env.DSH_HOME?.trim();
  return fromEnv ? path.resolve(fromEnv) : path.join(os.homedir(), ".dsh");
}

/**
 * Canonical agent identifier → global (home-directory) skills base resolver.
 * Only canonical agents are listed here; aliases resolve to their canonical paths.
 * Values are functions because some roots depend on runtime configuration (DSH_HOME).
 */
const CANONICAL_AGENT_GLOBAL_PATHS: Record<string, () => string> = {
  copilot: () => path.join(os.homedir(), ".copilot", "skills"),
  claude: () => path.join(os.homedir(), ".claude", "skills"),
  roo: () => path.join(os.homedir(), ".roo", "skills"),
  hermes: () => path.join(os.homedir(), ".hermes", "skills"),
  dsh: () => path.join(resolveDshHome(), "skills"),
};

/**
 * Agents that install skills under a namespaced sub-directory structure:
 * `<skillsBase>/<author>/<name>/` instead of the default `<skillsBase>/<name>/`.
 */
export const NAMESPACED_AGENTS: Set<string> = new Set(["hermes"]);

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

/**
 * All valid agent identifiers → global install path (canonical + aliases).
 * Properties are getters so runtime roots (DSH_HOME) stay current between lookups.
 */
export const AGENT_GLOBAL_PATHS: Record<string, string> = (() => {
  const paths: Record<string, string> = {};
  const define = (agent: string, resolveBase: () => string): void => {
    Object.defineProperty(paths, agent, { enumerable: true, get: resolveBase });
  };
  for (const [agent, resolveBase] of Object.entries(CANONICAL_AGENT_GLOBAL_PATHS)) {
    define(agent, resolveBase);
  }
  for (const [alias, canonical] of Object.entries(AGENT_ALIASES)) {
    define(alias, CANONICAL_AGENT_GLOBAL_PATHS[canonical]);
  }
  return paths;
})();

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
  return NAMESPACED_AGENTS.has(opts.agent ?? "") ? `${base}/${author}/${name}` : `${base}/${name}`;
}

/**
 * Resolve the install directory for a single skill given a pre-computed skillsBase.
 * For namespaced agents (e.g. hermes), returns `<skillsBase>/<author>/<name>`.
 * For all other agents (and when agent is unknown/undefined), returns `<skillsBase>/<name>`.
 */
export function resolveSkillInstallDir(
  author: string,
  name: string,
  skillsBase: string,
  agent?: string,
): string {
  return NAMESPACED_AGENTS.has(agent ?? "")
    ? path.join(skillsBase, author, name)
    : path.join(skillsBase, name);
}

/**
 * Resolve the meta store key for a skill.
 * Namespaced agents use "<author>/<name>" to avoid collisions between
 * same-named skills from different authors.
 */
export function resolveMetaKey(author: string, name: string, agent?: string): string {
  return NAMESPACED_AGENTS.has(agent ?? "") ? `${author}/${name}` : name;
}

/** A skills base directory that may contain installed skills, with its owning agent. */
export interface InstallLocation {
  /** Absolute skills base directory (the directory holding `.skillkit-meta.json`). */
  skillsBase: string;
  /** Canonical agent that installs into this directory. */
  agent: AgentName;
  /** True for home-directory (--global) locations, false for project-local ones. */
  global: boolean;
}

/**
 * Every skills base directory that may contain installed skills.
 *
 * Globals come first, then project-local paths. Only canonical agents are
 * listed (aliases share the same physical path) and duplicate paths are
 * dropped, so a shared meta store is read once.
 */
export function listInstallLocations(): InstallLocation[] {
  const cwd = process.cwd();
  const seen = new Set<string>();
  const locations: InstallLocation[] = [];

  const add = (skillsBase: string, agent: string, global: boolean): void => {
    const resolved = path.resolve(skillsBase);
    if (seen.has(resolved)) return;
    seen.add(resolved);
    locations.push({ skillsBase: resolved, agent: agent as AgentName, global });
  };

  for (const [agent, resolveBase] of Object.entries(CANONICAL_AGENT_GLOBAL_PATHS)) {
    add(resolveBase(), agent, true);
  }
  for (const [agent, relativePath] of Object.entries(CANONICAL_AGENT_PATHS)) {
    add(path.join(cwd, relativePath), agent, false);
  }

  return locations;
}

/**
 * Shorten an absolute skillsBase path for display.
 *
 * Prefers a path relative to the current working directory (".claude/skills"),
 * then a home-relative one ("~/.claude/skills"), and falls back to the absolute
 * path when the directory is outside both.
 */
export function describeSkillsBase(skillsBase: string): string {
  const normalized = path.resolve(skillsBase);
  const toPosix = (value: string): string => value.split(path.sep).join("/");

  const fromCwd = path.relative(process.cwd(), normalized);
  if (fromCwd && !fromCwd.startsWith("..") && !path.isAbsolute(fromCwd)) {
    return toPosix(fromCwd);
  }
  if (!fromCwd) return ".";

  const fromHome = path.relative(path.resolve(os.homedir()), normalized);
  if (fromHome && !fromHome.startsWith("..") && !path.isAbsolute(fromHome)) {
    return `~/${toPosix(fromHome)}`;
  }
  if (!fromHome) return "~";

  return normalized;
}

/**
 * Reverse-map an absolute skillsBase path to the CLI flags that would reproduce it.
 * Used to generate exact `skillkit download` update commands from installed skill metadata.
 *
 * Returns one of:
 *   "--global --agent <name>"   for known global (home-directory) paths
 *   "--agent <name>"            for known project-local paths (relative to cwd)
 *   "--output <path>"           for unrecognised custom paths
 */
export function inferInstallArgs(skillsBase: string): string {
  const normalised = path.resolve(skillsBase);

  // Check global paths (canonical agents only — aliases share the same physical path)
  for (const [agent, resolveGlobalPath] of Object.entries(CANONICAL_AGENT_GLOBAL_PATHS)) {
    if (normalised === path.resolve(resolveGlobalPath())) {
      return `--global --agent ${agent}`;
    }
  }

  // Check project-local paths (resolved against cwd)
  const cwd = process.cwd();
  for (const [agent, localRelPath] of Object.entries(CANONICAL_AGENT_PATHS)) {
    if (normalised === path.resolve(cwd, localRelPath)) {
      return `--agent ${agent}`;
    }
  }

  // Unknown path — emit explicit --output
  return `--output ${skillsBase}`;
}
