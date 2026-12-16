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
import { addOutputFormatOption, Output } from "../lib/output.js";

interface SkillkitYaml {
  agent?: string;
  skills: Array<string | { ref: string; agent?: string }>;
}

/** Structured result of `skillkit add`. */
interface AddResult {
  ref: string;
  config: string;
  configFileCreated: boolean;
  action: "added" | "updated" | "unchanged";
  agent: string | null;
  installed: {
    success: boolean;
    version?: string;
    alreadyInstalled?: boolean;
    error?: string;
  };
}

/** skillkit add <ref> [--agent <agent>] [--config <file>] */
export function registerAdd(program: Command): void {
  const command = program
    .command("add <ref>")
    .description("Add a skill dependency to .skillkit.yaml")
    .option("--agent <agent>", `per-skill agent override (${Object.keys(AGENT_PATHS).join(", ")})`)
    .option("--config <file>", "path to the config file", ".skillkit.yaml");
  addOutputFormatOption(command);

  command.action(async (ref: string, opts: { agent?: string; config: string }, cmd: Command) => {
    const out = new Output(cmd, "add");
    try {
      const localName = parseLocalRef(ref);
      const isLocal = localName !== null;

      // Validate ref
      if (!isLocal) {
        try {
          parseRef(ref);
        } catch {
          out.fail(`Error: invalid skill ref "${ref}" — expected <author>/<name>[@version]`, {
            code: "invalid_ref",
          });
          return;
        }
      }

      // Validate agent if provided
      if (opts.agent && !(opts.agent in AGENT_PATHS)) {
        out.fail(
          `Error: unknown agent "${opts.agent}" — must be one of: ${Object.keys(AGENT_PATHS).join(", ")}`,
          { code: "invalid_agent" },
        );
        return;
      }

      // For local: refs, validate the skills.local/<name>/ directory exists
      if (isLocal && localName) {
        const cwd = process.cwd();
        const localEntries = await scanLocalSkills(cwd);
        const localEntry = localEntries.find((e) => e.dirName === localName);
        if (!localEntry) {
          out.fail(`Error: local skill not found. Expected directory: skills.local/${localName}/`, {
            code: "not_found",
          });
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

      let action: AddResult["action"];
      let yamlChanged = false;
      if (existingIndex !== -1) {
        const existing = parsedYaml.skills[existingIndex];
        const existingRef = typeof existing === "string" ? existing : existing.ref;
        const existingAgent = typeof existing === "string" ? undefined : existing.agent;

        if (existingRef === ref && existingAgent === opts.agent) {
          action = "unchanged";
          out.info(`ℹ ${ref} is already listed in ${opts.config}\n`);
        } else {
          parsedYaml.skills[existingIndex] = newEntry;
          action = "updated";
          out.info(`✓ Updated ${baseName} in ${opts.config}\n`);
          yamlChanged = true;
        }
      } else {
        parsedYaml.skills.push(newEntry);
        action = "added";
        out.info(`✓ Added ${ref} to ${opts.config}${fileExists ? "" : " (created)"}\n`);
        yamlChanged = true;
      }

      if (yamlChanged) {
        await fs.promises.writeFile(configPath, yaml.dump(parsedYaml, { lineWidth: -1 }), "utf8");
      }

      const result: AddResult = {
        ref,
        config: configPath,
        configFileCreated: !fileExists,
        action,
        agent: opts.agent ?? null,
        installed: { success: true },
      };

      let installFailed = false;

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
          result.installed = { success: true, version: localEntry.manifest.version };
          out.info(`✓ Installed ${ref}@${localEntry.manifest.version}\n`);
        } catch (err) {
          const message = (err as Error).message;
          result.installed = { success: false, error: message };
          installFailed = true;
          if (out.isJson) {
            out.fail(`Could not install ${ref}: ${message}`, {
              code: "install_failed",
              data: result,
            });
          } else {
            out.warn(`Warning: could not install ${ref}: ${message}\n`);
            process.exitCode = 1;
          }
        }
      } else {
        try {
          const cliConfig = await readConfig();
          // Determine effective agent for install (per-skill override > yaml-level default > copilot)
          const effectiveAgent = (opts.agent ?? parsedYaml.agent ?? "copilot") as AgentName;
          const installResult = await installSkill(ref, effectiveAgent, cliConfig);
          result.installed = {
            success: true,
            version: installResult.version,
            alreadyInstalled: installResult.alreadyInstalled,
          };
          if (installResult.alreadyInstalled) {
            out.info(`ℹ ${ref}@${installResult.version} is already installed — skipping\n`);
          } else {
            out.info(`✓ Installed ${ref}@${installResult.version}\n`);
          }
        } catch (err) {
          const message = (err as Error).message;
          result.installed = { success: false, error: message };
          installFailed = true;
          if (out.isJson) {
            out.fail(`Could not install ${ref}: ${message}`, {
              code: "install_failed",
              data: result,
            });
          } else {
            out.warn(`Warning: could not install ${ref}: ${message}\n`);
            process.exitCode = 1;
          }
        }
      }

      if (out.isJson && !installFailed) {
        out.emit(result);
      }
    } catch (err) {
      out.fail(`Error: ${(err as Error).message}`);
    }
  });
}
