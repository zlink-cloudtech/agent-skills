import fs from "node:fs";
import path from "node:path";
import type { Command } from "commander";
import yaml from "js-yaml";
import { parseRef } from "../types/index.js";
import { AGENT_PATHS, type AgentName, resolveSkillsBase } from "../lib/agent-paths.js";
import { readConfig } from "../lib/config-file.js";
import { installSkill } from "../lib/install-skill.js";
import { installFromLocalSkillsDir } from "../lib/local-install.js";
import { scanLocalSkills } from "../lib/local-scanner.js";
import { parseLocalRef } from "../lib/local-ref.js";

interface SkillkitYaml {
  agent?: string;
  skills: Array<string | { ref: string; agent?: string }>;
}

/** skillkit add <ref> [--agent <agent>] [--config <file>] */
export function registerAdd(program: Command): void {
  program
    .command("add <ref>")
    .description("Add a skill dependency to .skillkit.yaml")
    .option("--agent <agent>", `per-skill agent override (${Object.keys(AGENT_PATHS).join(", ")})`)
    .option("--config <file>", "path to the config file", ".skillkit.yaml")
    .action(async (ref: string, opts: { agent?: string; config: string }) => {
      const localName = parseLocalRef(ref);
      const isLocal = localName !== null;

      // Validate ref
      if (!isLocal) {
        try {
          parseRef(ref);
        } catch {
          process.stderr.write(
            `Error: invalid skill ref "${ref}" — expected <author>/<name>[@version]\n`,
          );
          process.exitCode = 1;
          return;
        }
      }

      // Validate agent if provided
      if (opts.agent && !(opts.agent in AGENT_PATHS)) {
        process.stderr.write(
          `Error: unknown agent "${opts.agent}" — must be one of: ${Object.keys(AGENT_PATHS).join(", ")}\n`,
        );
        process.exitCode = 1;
        return;
      }

      // For local: refs, validate the skills.local/<name>/ directory exists
      if (isLocal && localName) {
        const cwd = process.cwd();
        const localEntries = await scanLocalSkills(cwd);
        const localEntry = localEntries.find((e) => e.dirName === localName);
        if (!localEntry) {
          process.stderr.write(
            `Error: local skill not found. Expected directory: skills.local/${localName}/\n`,
          );
          process.exitCode = 1;
          return;
        }
      }

      const configPath = path.resolve(opts.config);

      // Load existing config or start fresh
      let parsedYaml: SkillkitYaml = { skills: [] };
      let fileExists = true;
      try {
        const raw = await fs.promises.readFile(configPath, "utf8");
        parsedYaml = (yaml.load(raw) as SkillkitYaml) ?? { skills: [] };
        if (!Array.isArray(parsedYaml.skills)) parsedYaml.skills = [];
      } catch {
        fileExists = false;
      }

      // Check if skill already exists (exact ref match for local:, author/name match for registry)
      let existingIndex: number;
      let baseName: string;
      if (isLocal) {
        // For local: refs, match by exact ref
        existingIndex = parsedYaml.skills.findIndex((item) => {
          const itemRef = typeof item === "string" ? item : item.ref;
          return itemRef === ref;
        });
        baseName = ref;
      } else {
        const skillRef = parseRef(ref);
        baseName = `${skillRef.author}/${skillRef.name}`;
        existingIndex = parsedYaml.skills.findIndex((item) => {
          const itemRef = typeof item === "string" ? item : item.ref;
          try {
            const parsed = parseRef(itemRef);
            return `${parsed.author}/${parsed.name}` === baseName;
          } catch {
            return false;
          }
        });
      }

      // Build new entry: plain string unless a per-skill agent override is given
      const newEntry: string | { ref: string; agent: AgentName } = opts.agent
        ? { ref, agent: opts.agent as AgentName }
        : ref;

      let yamlChanged = false;
      if (existingIndex !== -1) {
        const existing = parsedYaml.skills[existingIndex];
        const existingRef = typeof existing === "string" ? existing : existing.ref;
        const existingAgent = typeof existing === "string" ? undefined : existing.agent;

        if (existingRef === ref && existingAgent === opts.agent) {
          process.stdout.write(`ℹ ${ref} is already listed in ${opts.config}\n`);
        } else {
          parsedYaml.skills[existingIndex] = newEntry;
          process.stdout.write(`✓ Updated ${baseName} in ${opts.config}\n`);
          yamlChanged = true;
        }
      } else {
        parsedYaml.skills.push(newEntry);
        process.stdout.write(`✓ Added ${ref} to ${opts.config}${fileExists ? "" : " (created)"}\n`);
        yamlChanged = true;
      }

      if (yamlChanged) {
        await fs.promises.writeFile(configPath, yaml.dump(parsedYaml, { lineWidth: -1 }), "utf8");
      }

      // Auto-install the skill
      if (isLocal && localName) {
        try {
          const cwd = process.cwd();
          const localEntries = await scanLocalSkills(cwd);
          const localEntry = localEntries.find((e) => e.dirName === localName)!;
          const effectiveAgent = (opts.agent ?? parsedYaml.agent ?? "copilot") as AgentName;
          const skillsBase = resolveSkillsBase({ agent: effectiveAgent });
          await installFromLocalSkillsDir({
            skillDir: path.resolve(cwd, localEntry.localPath),
            destDir: path.join(skillsBase, localName),
            skillsBase,
            dirName: localName,
            localPath: localEntry.localPath,
            manifest: localEntry.manifest,
          });
          process.stdout.write(`✓ Installed ${ref}@${localEntry.manifest.version}\n`);
        } catch (err) {
          process.stderr.write(`Warning: could not install ${ref}: ${(err as Error).message}\n`);
          process.exitCode = 1;
        }
      } else {
        try {
          const cliConfig = await readConfig();
          // Determine effective agent for install (per-skill override > yaml-level default > copilot)
          const effectiveAgent = (opts.agent ?? parsedYaml.agent ?? "copilot") as AgentName;
          const result = await installSkill(ref, effectiveAgent, cliConfig);
          if (result.alreadyInstalled) {
            process.stdout.write(`ℹ ${ref}@${result.version} is already installed — skipping\n`);
          } else {
            process.stdout.write(`✓ Installed ${ref}@${result.version}\n`);
          }
        } catch (err) {
          process.stderr.write(`Warning: could not install ${ref}: ${(err as Error).message}\n`);
          process.exitCode = 1;
        }
      }
    });
}
