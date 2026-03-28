import fs from "node:fs";
import path from "node:path";
import type { Command } from "commander";
import yaml from "js-yaml";
import { parseRef } from "../types/index.js";
import { AGENT_PATHS, type AgentName } from "../lib/agent-paths.js";

interface SkillkitYaml {
  agent?: string;
  skills: Array<string | { ref: string; agent?: string }>;
}

/** skillkit add <ref> [--agent <agent>] [--config <file>] */
export function registerAdd(program: Command): void {
  program
    .command("add <ref>")
    .description("Add a skill dependency to .skillkit.yaml")
    .option(
      "--agent <agent>",
      `per-skill agent override (${Object.keys(AGENT_PATHS).join(", ")})`,
    )
    .option("--config <file>", "path to the config file", ".skillkit.yaml")
    .action(async (ref: string, opts: { agent?: string; config: string }) => {
      // Validate ref
      try {
        parseRef(ref);
      } catch {
        process.stderr.write(
          `Error: invalid skill ref "${ref}" — expected <author>/<name>[@version]\n`,
        );
        process.exitCode = 1;
        return;
      }

      // Validate agent if provided
      if (opts.agent && !(opts.agent in AGENT_PATHS)) {
        process.stderr.write(
          `Error: unknown agent "${opts.agent}" — must be one of: ${Object.keys(AGENT_PATHS).join(", ")}\n`,
        );
        process.exitCode = 1;
        return;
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

      // Parse ref to get base identity (author/name, ignoring version)
      const skillRef = parseRef(ref);
      const baseName = `${skillRef.author}/${skillRef.name}`;

      // Check if skill already exists by author/name (ignoring version)
      const existingIndex = parsedYaml.skills.findIndex((item) => {
        const itemRef = typeof item === "string" ? item : item.ref;
        try {
          const parsed = parseRef(itemRef);
          return `${parsed.author}/${parsed.name}` === baseName;
        } catch {
          return false;
        }
      });

      // Build new entry: plain string unless a per-skill agent override is given
      const newEntry: string | { ref: string; agent: AgentName } = opts.agent
        ? { ref, agent: opts.agent as AgentName }
        : ref;

      if (existingIndex !== -1) {
        const existing = parsedYaml.skills[existingIndex];
        const existingRef = typeof existing === "string" ? existing : existing.ref;
        const existingAgent = typeof existing === "string" ? undefined : existing.agent;

        if (existingRef === ref && existingAgent === opts.agent) {
          process.stdout.write(`ℹ ${ref} is already listed in ${opts.config}\n`);
          return;
        }

        parsedYaml.skills[existingIndex] = newEntry;
        process.stdout.write(`✓ Updated ${baseName} in ${opts.config}\n`);
      } else {
        parsedYaml.skills.push(newEntry);
        process.stdout.write(`✓ Added ${ref} to ${opts.config}${fileExists ? "" : " (created)"}\n`);
      }

      await fs.promises.writeFile(configPath, yaml.dump(parsedYaml, { lineWidth: -1 }), "utf8");
    });
}
