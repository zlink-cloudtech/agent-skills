import fs from "node:fs";
import path from "node:path";
import readline from "node:readline";
import type { Command } from "commander";
import { packSkill } from "../lib/packager.js";
import { readConfig } from "../lib/config-file.js";
import { RegistryClient } from "../lib/registry-client.js";
import { readSkillManifest } from "../lib/skill-frontmatter.js";

const NAME_REGEX = /^[a-z0-9_-]+$/;

/** skillkit upload <dir> */
export function registerUpload(program: Command): void {
  program
    .command("upload <dir>")
    .description("Package and publish a skill to the registry")
    .option("--no-auth", "Skip auth token requirement (dev only)")
    .action(async (dir: string, options: { auth?: boolean }) => {
      let tarballPath: string | null = null;
      try {
        const config = await readConfig();

        if (options.auth !== false && !config.token) {
          process.stderr.write(
            "Error: no token configured. Run 'skillkit config set-token <token>' first.\n" +
              "Or use --no-auth flag for development (not recommended for production).\n",
          );
          process.exitCode = 1;
          return;
        }

        // Read and validate SKILL.md name format before packing
        let manifest;
        try {
          manifest = await readSkillManifest(dir);
        } catch {
          process.stderr.write(`Error: cannot read SKILL.md in ${dir}\n`);
          process.exitCode = 1;
          return;
        }

        if (!NAME_REGEX.test(manifest.name)) {
          process.stderr.write(
            `Error: SKILL.md name "${manifest.name}" must match ^[a-z0-9_-]+$\n`,
          );
          process.exitCode = 1;
          return;
        }

        // Draft guard: prompt user to promote before publishing
        if (manifest.draft === true) {
          const proceed = await new Promise<boolean>((resolve) => {
            const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
            rl.question(
              "⚠  This skill is marked as draft. Publish as a formal release? (y/N) ",
              (answer) => {
                rl.close();
                resolve(answer.toLowerCase() === "y");
              },
            );
          });
          if (!proceed) {
            process.stdout.write("Aborted — set draft: false in SKILL.md before publishing.\n");
            return;
          }
          // Rewrite SKILL.md with draft: false before publishing
          const skillMdPath = path.join(dir, "SKILL.md");
          const raw = await fs.promises.readFile(skillMdPath, "utf8");
          const { renderSkillMd } = await import("../lib/skill-frontmatter.js");
          const { parseSkillMd } = await import("../lib/skill-frontmatter.js");
          const parsed = parseSkillMd(raw);
          parsed.frontmatter.draft = false;
          await fs.promises.writeFile(skillMdPath, renderSkillMd(parsed.frontmatter, parsed.body), "utf8");
        }

        tarballPath = await packSkill(dir);
        const client = new RegistryClient(
          config.registry,
          options.auth === false ? "" : config.token,
        );
        const result = await client.uploadSkill(tarballPath);
        process.stdout.write(
          `✓ Published ${result.name}@${result.version} (sha256: ${result.sha256.slice(0, 16)}...)\n`,
        );
      } catch (err) {
        process.stderr.write(`Error: ${(err as Error).message}\n`);
        process.exitCode = 1;
      } finally {
        if (tarballPath) {
          await fs.promises.unlink(tarballPath).catch(() => {});
        }
      }
    });
}
