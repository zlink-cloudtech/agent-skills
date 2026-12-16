import type { Command } from "commander";
import { readConfig } from "../lib/config-file.js";
import { RegistryClient } from "../lib/registry-client.js";
import { parseRef } from "../types/index.js";
import { addOutputFormatOption, Output } from "../lib/output.js";

/** skillkit unpublish <ref> --force */
export function registerUnpublish(program: Command): void {
  const command = program
    .command("unpublish <ref>")
    .description("Remove a specific published skill version from the registry")
    .option("--force", "Confirm unpublish (required)");
  addOutputFormatOption(command);

  command.action(async (ref: string, options: { force?: boolean }, cmd: Command) => {
    const out = new Output(cmd, "unpublish");
    try {
      if (ref.startsWith("local:")) {
        out.fail(
          "Error: cannot unpublish a local skill. Only registry-published skills can be unpublished.",
          { code: "local_skill" },
        );
        return;
      }

      let parsed: ReturnType<typeof parseRef>;
      try {
        parsed = parseRef(ref);
      } catch (err) {
        out.fail(`Error: ${(err as Error).message}`, { code: "invalid_ref" });
        return;
      }

      if (!parsed.version) {
        out.fail(`Error: ref must include @version (e.g. ${parsed.author}/${parsed.name}@1.0.0)`, {
          code: "missing_version",
        });
        return;
      }

      if (!options.force) {
        out.fail(
          `This will permanently unpublish ${ref} from the registry.\n` +
            "Run with --force to confirm unpublish.",
          { code: "confirmation_required" },
        );
        return;
      }

      const config = await readConfig();
      if (!config.token) {
        out.fail("Error: no token configured. Run 'skillkit config set-token <token>' first.", {
          code: "no_token",
        });
        return;
      }

      const client = new RegistryClient(config.registry, config.token);
      await client.deleteSkill(parsed.author, parsed.name, parsed.version);
      if (out.isJson) {
        out.emit({
          ref,
          author: parsed.author,
          name: parsed.name,
          version: parsed.version,
          unpublished: true,
        });
      } else {
        process.stdout.write(`✓ Unpublished ${ref} from the registry.\n`);
      }
    } catch (err) {
      out.fail(`Error: ${(err as Error).message}`);
    }
  });
}
