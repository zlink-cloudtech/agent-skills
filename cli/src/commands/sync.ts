import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";
import type { Command } from "commander";
import yaml from "js-yaml";
import { parseRef } from "../types/index.js";
import { readConfig } from "../lib/config-file.js";
import { RegistryClient } from "../lib/registry-client.js";
import { resolveSkillsBase, type AgentName } from "../lib/agent-paths.js";
import { extractSkill } from "../lib/packager.js";
import { getInstalledVersion, setInstalledEntry } from "../lib/meta-store.js";
import type { CliConfig } from "../types/index.js";

interface SkillkitYaml {
  agent?: string;
  skills: Array<string | { ref: string; agent?: string }>;
}

interface NormalizedEntry {
  ref: string;
  agent: AgentName;
}

/** Parse and deduplicate .skillkit.yaml entries, normalizing each to { ref, agent }. */
function normalizeEntries(config: SkillkitYaml): NormalizedEntry[] {
  const defaultAgent = (config.agent as AgentName) ?? "copilot";
  const seen = new Set<string>();
  const entries: NormalizedEntry[] = [];

  for (const item of config.skills ?? []) {
    let ref: string;
    let agent: AgentName;

    if (typeof item === "string") {
      ref = item;
      agent = defaultAgent;
    } else {
      ref = item.ref;
      agent = (item.agent as AgentName) ?? defaultAgent;
    }

    if (!seen.has(ref)) {
      seen.add(ref);
      entries.push({ ref, agent });
    }
  }

  return entries;
}

/**
 * Core download logic shared with sync — returns the resolved version string.
 * Throws on any error (caller handles per-skill error accumulation).
 */
async function downloadSkill(
  ref: string,
  agent: AgentName,
  cliConfig: Required<CliConfig>,
  force?: boolean,
): Promise<string> {
  const skillRef = parseRef(ref);
  const client = new RegistryClient(cliConfig.registry, cliConfig.token || undefined);
  const skillsBase = path.resolve(resolveSkillsBase({ agent }));
  const installDir = path.join(skillsBase, skillRef.name);

  // Resolve version: use specified or fetch latest
  let resolvedVersion: string;
  if (skillRef.version) {
    resolvedVersion = skillRef.version;
  } else {
    const versions = await client.listVersions(skillRef.author, skillRef.name);
    if (!versions.length) {
      throw new Error(`Skill "${skillRef.author}/${skillRef.name}" not found in registry.`);
    }
    resolvedVersion = versions[0].version;
  }

  // Skip if already installed at same version AND the directory exists (unless --force)
  if (!force) {
    const installedVersion = await getInstalledVersion(skillsBase, skillRef.name);
    if (installedVersion === resolvedVersion) {
      try {
        await fs.promises.access(installDir);
        return resolvedVersion;
      } catch {
        // Directory was manually deleted — fall through to re-download
      }
    }
  }

  // Fetch version metadata (sha256 for integrity check)
  let meta: { sha256: string };
  try {
    meta = await client.getVersion(skillRef.author, skillRef.name, resolvedVersion);
  } catch (err) {
    const msg = (err as Error).message;
    if (/HTTP\s*404/.test(msg) && skillRef.version) {
      const available = await client.listVersions(skillRef.author, skillRef.name).catch(() => []);
      const vList = available.map((v) => v.version).join(", ");
      throw new Error(
        `Version "${resolvedVersion}" not found for ${skillRef.author}/${skillRef.name}.` +
          (vList ? ` Available versions: ${vList}` : ""),
      );
    }
    throw err;
  }

  // Download tarball to a temp file
  const stream = await client.downloadTarball(skillRef.author, skillRef.name, resolvedVersion);
  const tempPath = path.join(os.tmpdir(), `skillkit-sync-${Date.now()}.tgz`);
  try {
    const nodeStream = Readable.fromWeb(stream as Parameters<typeof Readable.fromWeb>[0]);
    await pipeline(nodeStream, fs.createWriteStream(tempPath));
    await extractSkill(tempPath, installDir, meta.sha256, ["skill.json"]);
    await setInstalledEntry(skillsBase, skillRef.name, {
      ref: `${skillRef.author}/${skillRef.name}`,
      version: resolvedVersion,
      installedAt: new Date().toISOString(),
    });
  } finally {
    await fs.promises.rm(tempPath, { force: true });
  }

  return resolvedVersion;
}

const SYNC_INIT_TEMPLATE = `# Agent to install skills for. Options: copilot, claude, roo, costrict
agent: copilot

skills:
  # Add skill refs below. Format: <author>/<name>[@version]
  # - anthropics/mcp-builder@1.0.0
  # - ref: anthropics/skill-creator
  #   agent: claude    # per-skill agent override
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

      const entries = normalizeEntries(parsedYaml);
      const cliConfig = await readConfig();

      const successes: string[] = [];
      const failures: Array<{ ref: string; error: string }> = [];

      for (const entry of entries) {
        try {
          const resolvedVersion = await downloadSkill(
            entry.ref,
            entry.agent,
            cliConfig,
            opts.force,
          );
          process.stdout.write(`✓ ${entry.ref}@${resolvedVersion}\n`);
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
