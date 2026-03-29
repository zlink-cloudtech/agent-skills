import path from "node:path";
import type { Command } from "commander";
import { resolveSkillsBase } from "../lib/agent-paths.js";
import type { AgentName } from "../lib/agent-paths.js";
import { readMeta } from "../lib/meta-store.js";

/** skillkit installed [--agent copilot|claude|roo|costrict] [--output <path>] [--global] */
export function registerInstalled(program: Command): void {
  program
    .command("installed")
    .description("List locally installed skills")
    .option("--agent <name>", "target agent (copilot | claude | roo | costrict)", "copilot")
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
          "INSTALLED AT";
        const divider = "-".repeat(header.length);

        process.stdout.write(header + "\n");
        process.stdout.write(divider + "\n");

        for (const [name, entry] of entries.sort(([a], [b]) => a.localeCompare(b))) {
          const row =
            name.padEnd(nameW) +
            "  " +
            entry.version.padEnd(verW) +
            "  " +
            entry.ref.padEnd(refW) +
            "  " +
            entry.installedAt;
          process.stdout.write(row + "\n");
        }
      } catch (err) {
        process.stderr.write(`Error: ${(err as Error).message}\n`);
        process.exitCode = 1;
      }
    });
}
