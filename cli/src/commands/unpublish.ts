import type { Command } from "commander";
import { readConfig } from "../lib/config-file.js";
import { RegistryClient } from "../lib/registry-client.js";
import { parseRef } from "../types/index.js";

/** skillkit unpublish <ref> --force */
export function registerUnpublish(program: Command): void {
  program
    .command("unpublish <ref>")
    .description("Remove a specific published skill version from the registry")
    .option("--force", "Confirm unpublish (required)")
    .action(async (ref: string, options: { force?: boolean }) => {
      try {
        if (ref.startsWith("local:")) {
          process.stderr.write(
            `Error: cannot unpublish a local skill. Only registry-published skills can be unpublished.\n`,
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
            `This will permanently unpublish ${ref} from the registry.\n` +
              `Run with --force to confirm unpublish.\n`,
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
        process.stdout.write(`✓ Unpublished ${ref} from the registry.\n`);
      } catch (err) {
        process.stderr.write(`Error: ${(err as Error).message}\n`);
        process.exitCode = 1;
      }
    });
}
