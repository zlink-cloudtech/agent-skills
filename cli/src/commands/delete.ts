import type { Command } from "commander";
import { readConfig } from "../lib/config-file.js";
import { RegistryClient } from "../lib/registry-client.js";
import { parseRef } from "../types/index.js";

/** skillkit delete <ref> --force */
export function registerDelete(program: Command): void {
  program
    .command("delete <ref>")
    .description("Delete a specific published skill version from the registry")
    .option("--force", "Confirm deletion (required)")
    .action(async (ref: string, options: { force?: boolean }) => {
      try {
        if (ref.startsWith("local:")) {
          process.stderr.write(
            `Error: cannot delete a local skill. Only registry-published skills can be deleted.\n`,
          );
          process.exitCode = 1;
          return;
        }

        let parsed: ReturnType<typeof parseRef>;
        try {
          parsed = parseRef(ref);
        } catch (err) {
          process.stderr.write(`Error: ${(err as Error).message}\n`);
          process.exitCode = 1;
          return;
        }

        if (!parsed.version) {
          process.stderr.write(
            `Error: ref must include @version (e.g. ${parsed.author}/${parsed.name}@1.0.0)\n`,
          );
          process.exitCode = 1;
          return;
        }

        if (!options.force) {
          process.stderr.write(
            `This will permanently delete ${ref} from the registry.\n` +
              `Run with --force to confirm deletion.\n`,
          );
          process.exitCode = 1;
          return;
        }

        const config = await readConfig();
        if (!config.token) {
          process.stderr.write(
            "Error: no token configured. Run 'skillkit config set-token <token>' first.\n",
          );
          process.exitCode = 1;
          return;
        }

        const client = new RegistryClient(config.registry, config.token);
        await client.deleteSkill(parsed.author, parsed.name, parsed.version);
        process.stdout.write(`✓ Deleted ${ref} from the registry.\n`);
      } catch (err) {
        process.stderr.write(`Error: ${(err as Error).message}\n`);
        process.exitCode = 1;
      }
    });
}
