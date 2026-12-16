import path from "node:path";
import fs from "node:fs";
import chalk from "chalk";
import type { Command } from "commander";
import { resolveSkillsBase } from "../lib/agent-paths.js";
import type { AgentName } from "../lib/agent-paths.js";
import { readMeta } from "../lib/meta-store.js";
import { addOutputFormatOption, Output } from "../lib/output.js";

/** A single row in `skillkit installed` output (shared by text and JSON renderers). */
interface InstalledRow {
  name: string;
  ref: string;
  version: string;
  installedAt: string;
  source: "registry" | "local";
  localPath: string | null;
  missing: boolean;
}

/** skillkit installed [--agent copilot|claude|roo|costrict|hermes|dsh] [--output <path>] [--global] */
export function registerInstalled(program: Command): void {
  const command = program
    .command("installed")
    .description("List locally installed skills")
    .option(
      "--agent <name>",
      "target agent (copilot | claude | roo | costrict | hermes | dsh)",
      "copilot",
    )
    .option("--output <path>", "custom skills path (overrides --agent)")
    .option("--global", "list globally installed skills (home directory)");
  addOutputFormatOption(command);

  command.action(
    async (opts: { agent: string; output?: string; global?: boolean }, cmd: Command) => {
      const out = new Output(cmd, "installed");
      try {
        const skillsBase = path.resolve(
          resolveSkillsBase({
            agent: opts.agent as AgentName,
            output: opts.output,
            global: opts.global,
          }),
        );
        const store = await readMeta(skillsBase);
        const entries = Object.entries(store.skills);

        if (entries.length === 0) {
          if (out.isJson) {
            out.emit({
              skillsBase,
              agent: opts.agent,
              output: opts.output ?? null,
              global: opts.global === true,
              skills: [],
              missingLocal: [],
            });
          } else {
            process.stdout.write("No skills installed.\n");
          }
          return;
        }

        const rows: InstalledRow[] = [];
        const missingLocal: string[] = [];

        for (const [name, entry] of entries.sort(([a], [b]) => a.localeCompare(b))) {
          const source = entry.source === "local" ? "local" : "registry";
          let missing = false;
          if (source === "local") {
            // Check if the local path still exists
            const localDir = path.resolve(process.cwd(), entry.localPath ?? "");
            try {
              await fs.promises.access(localDir);
            } catch {
              missing = true;
              missingLocal.push(name);
            }
          }
          rows.push({
            name,
            ref: entry.ref,
            version: entry.version,
            installedAt: entry.installedAt,
            source,
            localPath: entry.localPath ?? null,
            missing,
          });
        }

        if (out.isJson) {
          out.emit({
            skillsBase,
            agent: opts.agent,
            output: opts.output ?? null,
            global: opts.global === true,
            skills: rows,
            missingLocal,
          });
        } else {
          const nameW = Math.max(4, ...rows.map((r) => r.name.length));
          const verW = Math.max(7, ...rows.map((r) => r.version.length));
          const refW = Math.max(3, ...rows.map((r) => r.ref.length));

          const header =
            "NAME".padEnd(nameW) +
            "  " +
            "VERSION".padEnd(verW) +
            "  " +
            "REF".padEnd(refW) +
            "  " +
            "INSTALLED AT" +
            "  " +
            "SOURCE";
          const divider = "-".repeat(header.length);

          process.stdout.write(header + "\n");
          process.stdout.write(divider + "\n");

          for (const row of rows) {
            let sourceCol = "";
            if (row.source === "local") {
              sourceCol = chalk.cyan("[local]") + " " + (row.localPath ?? "");
              if (row.missing) {
                sourceCol += " " + chalk.red("[missing]");
              }
            }

            const line =
              row.name.padEnd(nameW) +
              "  " +
              row.version.padEnd(verW) +
              "  " +
              row.ref.padEnd(refW) +
              "  " +
              row.installedAt +
              (sourceCol ? "  " + sourceCol : "");
            process.stdout.write(line + "\n");
          }
        }

        if (missingLocal.length > 0) {
          out.warn(
            `Warning: ${missingLocal.length} local skill(s) have missing source directories: ${missingLocal.join(", ")}\n`,
          );
        }
      } catch (err) {
        out.fail(`Error: ${(err as Error).message}`);
      }
    },
  );
}
