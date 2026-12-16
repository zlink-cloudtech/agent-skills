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
import { addOutputFormatOption, Output } from "../lib/output.js";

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

/** Structured result of `skillkit sync`. */
interface SyncResult {
  config: string;
  installed: Array<{
    ref: string;
    version: string;
    source: "registry" | "local";
    agent: AgentName;
  }>;
  failed: Array<{ ref: string; error: string }>;
  summary: { installed: number; failed: number };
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
    .option("--force", "overwrite existing skill installs");
  addOutputFormatOption(sync);

  sync.action(async (opts: { config: string; force?: boolean }, cmd: Command) => {
    const out = new Output(cmd, "sync");
    const configPath = path.resolve(opts.config);

    let raw: string;
    try {
      raw = await fs.promises.readFile(configPath, "utf8");
    } catch {
      out.fail(`Error: ${opts.config} not found — run 'skillkit sync init' to create one`, {
        code: "config_not_found",
      });
      return;
    }

    let parsedYaml: SkillkitYaml;
    try {
      parsedYaml = yaml.load(raw) as SkillkitYaml;
    } catch (err) {
      out.fail(`Error parsing ${opts.config}: ${(err as Error).message}`, {
        code: "config_parse_error",
      });
      return;
    }

    let entries: NormalizedEntry[];
    try {
      entries = normalizeEntries(parsedYaml);
    } catch (err) {
      out.fail(`Error: ${(err as Error).message}`, { code: "invalid_config" });
      return;
    }
    const cliConfig = await readConfig();
    const cwd = process.cwd();

    const result: SyncResult = {
      config: configPath,
      installed: [],
      failed: [],
      summary: { installed: 0, failed: 0 },
    };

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
          out.info(`✓ ${entry.ref}@${localEntry.manifest.version}\n`);
          result.installed.push({
            ref: entry.ref,
            version: localEntry.manifest.version,
            source: "local",
            agent: entry.agent,
          });
        } else {
          const resolvedVersion = await downloadSkill(
            entry.ref,
            entry.agent,
            cliConfig,
            opts.force,
          );
          out.info(`✓ ${entry.ref}@${resolvedVersion}\n`);
          result.installed.push({
            ref: entry.ref,
            version: resolvedVersion,
            source: "registry",
            agent: entry.agent,
          });
        }
      } catch (err) {
        const msg = (err as Error).message;
        out.info(`✗ ${entry.ref}: ${msg}\n`);
        result.failed.push({ ref: entry.ref, error: msg });
      }
    }

    result.summary.installed = result.installed.length;
    result.summary.failed = result.failed.length;

    const summaryLine = `\nSync complete: ${result.summary.installed} installed, ${result.summary.failed} failed\n`;
    out.info(summaryLine);

    if (result.failed.length > 0) {
      out.fail(
        `Sync complete: ${result.summary.installed} installed, ${result.summary.failed} failed`,
        { code: "sync_failed", data: result },
      );
    } else {
      out.emit(result);
    }
  });

  const init = sync
    .command("init")
    .description("Create a .skillkit.yaml template in the current directory")
    .option("--force", "overwrite existing file");
  addOutputFormatOption(init);

  init.action(async (opts: { force?: boolean }, cmd: Command) => {
    const out = new Output(cmd, "sync init");
    const filePath = path.resolve(".skillkit.yaml");
    // Commander v12 routes --force to the parent sync command when invoked as
    // "sync init --force", so also check parent opts as a fallback.
    const force = opts.force || (cmd.parent?.opts() as { force?: boolean })?.force;

    let exists = false;
    try {
      await fs.promises.access(filePath);
      exists = true;
    } catch {
      // File doesn't exist — proceed
    }

    if (exists && !force) {
      out.fail("Error: .skillkit.yaml already exists — use --force to overwrite", {
        code: "config_exists",
      });
      return;
    }

    try {
      await fs.promises.writeFile(filePath, SYNC_INIT_TEMPLATE, "utf8");
    } catch (err) {
      out.fail(`Error: ${(err as Error).message}`);
      return;
    }
    if (out.isJson) {
      out.emit({ path: filePath, created: true, overwritten: exists });
    } else {
      process.stdout.write("✓ Created .skillkit.yaml\n");
    }
  });
}
