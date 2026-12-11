import fs from "node:fs";
import path from "node:path";
import type { Command } from "commander";
import yaml from "js-yaml";
import { type CliConfig } from "../types/index.js";
import { readConfig } from "../lib/config-file.js";
import { type AgentName, resolveSkillsBase } from "../lib/agent-paths.js";
import { installSkill } from "../lib/install-skill.js";
import { installFromLocalSkillsDir } from "../lib/local-install.js";
import { scanLocalSkills } from "../lib/local-scanner.js";
import { parseLocalRef } from "../lib/local-ref.js";

interface SkillkitYaml {
  agent?: string;
  skills: Array<string | { ref: string; agent?: string; version?: string }>;
}

interface NormalizedEntry {
  ref: string;
  agent: AgentName;
  isLocal?: boolean;
  localName?: string;
}

/** Parse and deduplicate .skillkit.yaml entries, normalizing each to { ref, agent }. */
function normalizeEntries(config: SkillkitYaml): NormalizedEntry[] {
  const defaultAgent = (config.agent as AgentName) ?? "copilot";
  const seen = new Set<string>();
  const entries: NormalizedEntry[] = [];

  for (const item of config.skills ?? []) {
    let ref: string;
    let agent: AgentName;
    let hasVersion = false;

    if (typeof item === "string") {
      ref = item;
      agent = defaultAgent;
    } else {
      ref = item.ref;
      agent = (item.agent as AgentName) ?? defaultAgent;
      hasVersion = item.version !== undefined;
    }

    const localName = parseLocalRef(ref);
    const isLocal = localName !== null;

    if (isLocal && hasVersion) {
      throw new Error(
        `version key is not allowed for local: refs (${ref}). Local skills are always installed from the filesystem.`,
      );
    }

    if (!seen.has(ref)) {
      seen.add(ref);
      entries.push({ ref, agent, isLocal, localName: localName ?? undefined });
    }
  }

  return entries;
}

/**
 * Core download logic shared with add — returns the resolved version string.
 * Throws on any error (caller handles per-skill error accumulation).
 */
async function downloadSkill(
  ref: string,
  agent: AgentName,
  cliConfig: Required<CliConfig>,
  force?: boolean,
): Promise<string> {
  const { version } = await installSkill(ref, agent, cliConfig, force);
  return version;
}

const SYNC_INIT_TEMPLATE = `# Agent to install skills for. Options: copilot, claude, roo, hermes, dsh
agent: copilot

skills:
  # Add skill refs below. Format: <author>/<name>[@version]
  # - anthropics/mcp-builder@1.0.0
  # - ref: anthropics/skill-creator
  #   agent: claude    # per-skill agent override
  # - local:my-tool    # install from skills.local/my-tool/ (project-local skill)
`;

/** skillkit sync [--config <file>] [--force] */
export function registerSync(program: Command): void {
  const sync = program
    .command("sync")
    .description("Install all skills declared in .skillkit.yaml")
    .option("--config <file>", "path to the config file", ".skillkit.yaml")
    .option("--force", "overwrite existing skill installs")
    .action(async (opts: { config: string; force?: boolean }) => {
      const configPath = path.resolve(opts.config);

      let raw: string;
      try {
        raw = await fs.promises.readFile(configPath, "utf8");
      } catch {
        process.stderr.write(
          `Error: ${opts.config} not found — run 'skillkit sync init' to create one\n`,
        );
        process.exitCode = 1;
        return;
      }

      let parsedYaml: SkillkitYaml;
      try {
        parsedYaml = yaml.load(raw) as SkillkitYaml;
      } catch (err) {
        process.stderr.write(`Error parsing ${opts.config}: ${(err as Error).message}\n`);
        process.exitCode = 1;
        return;
      }

      let entries: NormalizedEntry[];
      try {
        entries = normalizeEntries(parsedYaml);
      } catch (err) {
        process.stderr.write(`Error: ${(err as Error).message}\n`);
        process.exitCode = 1;
        return;
      }
      const cliConfig = await readConfig();
      const cwd = process.cwd();

      const successes: string[] = [];
      const failures: Array<{ ref: string; error: string }> = [];

      for (const entry of entries) {
        try {
          if (entry.isLocal && entry.localName) {
            const localEntries = await scanLocalSkills(cwd);
            const localEntry = localEntries.find((e) => e.dirName === entry.localName);
            if (!localEntry) {
              throw new Error(
                `Local skill not found. Expected directory: skills.local/${entry.localName}/`,
              );
            }
            const skillsBase = resolveSkillsBase({ agent: entry.agent });
            await installFromLocalSkillsDir({
              skillDir: path.resolve(cwd, localEntry.localPath),
              destDir: path.join(skillsBase, entry.localName),
              skillsBase,
              dirName: entry.localName,
              localPath: localEntry.localPath,
              manifest: localEntry.manifest,
              force: opts.force,
            });
            process.stdout.write(`✓ ${entry.ref}@${localEntry.manifest.version}\n`);
          } else {
            const resolvedVersion = await downloadSkill(
              entry.ref,
              entry.agent,
              cliConfig,
              opts.force,
            );
            process.stdout.write(`✓ ${entry.ref}@${resolvedVersion}\n`);
          }
          successes.push(entry.ref);
        } catch (err) {
          const msg = (err as Error).message;
          process.stdout.write(`✗ ${entry.ref}: ${msg}\n`);
          failures.push({ ref: entry.ref, error: msg });
        }
      }

      process.stdout.write(
        `\nSync complete: ${successes.length} installed, ${failures.length} failed\n`,
      );

      if (failures.length > 0) {
        process.exitCode = 1;
      }
    });

  sync
    .command("init")
    .description("Create a .skillkit.yaml template in the current directory")
    .option("--force", "overwrite existing file")
    .action(async (opts: { force?: boolean }, cmd) => {
      const filePath = path.resolve(".skillkit.yaml");
      // Commander v12 routes --force to the parent sync command when invoked as
      // "sync init --force", so also check parent opts as a fallback.
      const force = opts.force || (cmd.parent?.opts() as { force?: boolean })?.force;

      if (!force) {
        try {
          await fs.promises.access(filePath);
          process.stderr.write("Error: .skillkit.yaml already exists — use --force to overwrite\n");
          process.exitCode = 1;
          return;
        } catch {
          // File doesn't exist — proceed
        }
      }

      await fs.promises.writeFile(filePath, SYNC_INIT_TEMPLATE, "utf8");
      process.stdout.write("✓ Created .skillkit.yaml\n");
    });
}
