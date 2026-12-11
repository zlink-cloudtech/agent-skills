import path from "node:path";
import fs from "node:fs";
import chalk from "chalk";
import type { Command } from "commander";
import { resolveSkillsBase } from "../lib/agent-paths.js";
import type { AgentName } from "../lib/agent-paths.js";
import { readMeta } from "../lib/meta-store.js";

/** skillkit installed [--agent copilot|claude|roo|costrict|hermes|dsh] [--output <path>] [--global] */
export function registerInstalled(program: Command): void {
  program
    .command("installed")
    .description("List locally installed skills")
    .option(
      "--agent <name>",
      "target agent (copilot | claude | roo | costrict | hermes | dsh)",
      "copilot",
    )
    .option("--output <path>", "custom skills path (overrides --agent)")
    .option("--global", "list globally installed skills (home directory)")
    .action(async (opts: { agent: string; output?: string; global?: boolean }) => {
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
          process.stdout.write("No skills installed.\n");
          return;
        }

        const nameW = Math.max(4, ...entries.map(([n]) => n.length));
        const verW = Math.max(7, ...entries.map(([, e]) => e.version.length));
        const refW = Math.max(3, ...entries.map(([, e]) => e.ref.length));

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

        const missingLocal: string[] = [];

        for (const [name, entry] of entries.sort(([a], [b]) => a.localeCompare(b))) {
          let sourceCol = "";
          if (entry.source === "local") {
            // Check if the local path still exists
            const localDir = path.resolve(process.cwd(), entry.localPath ?? "");
            let exists = false;
            try {
              await fs.promises.access(localDir);
              exists = true;
            } catch {
              exists = false;
            }

            if (exists) {
              sourceCol = chalk.cyan("[local]") + " " + (entry.localPath ?? "");
            } else {
              sourceCol =
                chalk.cyan("[local]") +
                " " +
                (entry.localPath ?? "") +
                " " +
                chalk.red("[missing]");
              missingLocal.push(name);
            }
          }

          const row =
            name.padEnd(nameW) +
            "  " +
            entry.version.padEnd(verW) +
            "  " +
            entry.ref.padEnd(refW) +
            "  " +
            entry.installedAt +
            (sourceCol ? "  " + sourceCol : "");
          process.stdout.write(row + "\n");
        }

        if (missingLocal.length > 0) {
          process.stderr.write(
            `Warning: ${missingLocal.length} local skill(s) have missing source directories: ${missingLocal.join(", ")}\n`,
          );
        }
      } catch (err) {
        process.stderr.write(`Error: ${(err as Error).message}\n`);
        process.exitCode = 1;
      }
    });
}
