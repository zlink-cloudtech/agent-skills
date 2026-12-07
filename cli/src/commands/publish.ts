import fs from "node:fs";
import path from "node:path";
import readline from "node:readline";
import type { Command } from "commander";
import { packSkill } from "../lib/packager.js";
import { readConfig } from "../lib/config-file.js";
import { RegistryClient } from "../lib/registry-client.js";
import {
  detectLegacyFrontmatter,
  parseSkillMd,
  readSkillManifest,
  renderSkillMd,
  setDraftFlag,
} from "../lib/skill-frontmatter.js";

const NAME_REGEX = /^[a-z0-9_-]+$/;

function isPackageFile(filePath: string): boolean {
  return filePath.endsWith(".skill") || filePath.endsWith(".tgz");
}

/** skillkit publish <path> */
export function registerPublish(program: Command): void {
  program
    .command("publish <path>")
    .description("Package and publish a skill to the registry")
    .option("--no-auth", "Skip auth token requirement (dev only)")
    .action(async (inputPath: string, options: { auth?: boolean }) => {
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

        let inputStats: fs.Stats;
        try {
          inputStats = await fs.promises.stat(inputPath);
        } catch {
          process.stderr.write(`Error: path not found: ${inputPath}\n`);
          process.exitCode = 1;
          return;
        }

        if (inputStats.isDirectory()) {
          // Read and validate SKILL.md name format before packing.
          let manifest;
          try {
            manifest = await readSkillManifest(inputPath);
          } catch (err) {
            process.stderr.write(`Error: ${(err as Error).message}\n`);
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

          // Deprecation notice for legacy flat frontmatter (still publishable).
          try {
            const rawManifest = await fs.promises.readFile(
              path.join(inputPath, "SKILL.md"),
              "utf8",
            );
            if (detectLegacyFrontmatter(parseSkillMd(rawManifest).frontmatter)) {
              process.stderr.write(
                "⚠ SKILL.md uses legacy flat frontmatter; move fields under metadata\n",
              );
            }
          } catch {
            // Manifest already parsed successfully; ignore read failures here.
          }

          if (!manifest.homepage) {
            process.stderr.write("Error: SKILL.md is missing required field: homepage\n");
            process.exitCode = 1;
            return;
          }

          // Draft guard: prompt user to promote before publishing.
          if (manifest.draft === true) {
            const proceed = await new Promise<boolean>((resolve) => {
              const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
              rl.question(
                "⚠  This skill is marked as draft. Publish as a formal release? (y/N) ",
                (answer: string) => {
                  rl.close();
                  resolve(answer.toLowerCase() === "y");
                },
              );
            });
            if (!proceed) {
              process.stdout.write("Aborted — set draft: false in SKILL.md before publishing.\n");
              return;
            }
            // Rewrite SKILL.md with draft: false before publishing.
            const skillMdPath = path.join(inputPath, "SKILL.md");
            const raw = await fs.promises.readFile(skillMdPath, "utf8");
            const parsed = parseSkillMd(raw);
            setDraftFlag(parsed.frontmatter, false);
            await fs.promises.writeFile(
              skillMdPath,
              renderSkillMd(parsed.frontmatter, parsed.body),
              "utf8",
            );
          }

          process.stdout.write("Packing skill...\n");
          tarballPath = await packSkill(inputPath);
          process.stdout.write(`Created package ${tarballPath}\n`);
        } else {
          if (!isPackageFile(inputPath)) {
            process.stderr.write(`Error: unsupported publish input: ${inputPath}\n`);
            process.exitCode = 1;
            return;
          }
          tarballPath = inputPath;
          process.stdout.write(`Using package ${tarballPath}\n`);
        }

        const client = new RegistryClient(
          config.registry,
          options.auth === false ? "" : config.token,
        );
        process.stdout.write(`Uploading package ${tarballPath}...\n`);
        const result = await client.uploadSkill(tarballPath);
        process.stdout.write(
          `✓ Published ${result.name}@${result.version} (sha256: ${result.sha256.slice(0, 16)}...)\n`,
        );
      } catch (err) {
        process.stderr.write(`Error: ${(err as Error).message}\n`);
        process.exitCode = 1;
      } finally {
        if (tarballPath && tarballPath !== inputPath) {
          await fs.promises.unlink(tarballPath).catch(() => {});
        }
      }
    });
}
