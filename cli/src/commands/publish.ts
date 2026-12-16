import fs from "node:fs";
import path from "node:path";
import readline from "node:readline";
import type { Command } from "commander";
import { packSkill } from "../lib/packager.js";
import { readConfig } from "../lib/config-file.js";
import { RegistryClient } from "../lib/registry-client.js";
import { addOutputFormatOption, Output } from "../lib/output.js";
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
  const command = program
    .command("publish <path>")
    .description("Package and publish a skill to the registry")
    .option("--no-auth", "Skip auth token requirement (dev only)");
  addOutputFormatOption(command);

  command.action(async (inputPath: string, options: { auth?: boolean }, cmd: Command) => {
    const out = new Output(cmd, "publish");
    let tarballPath: string | null = null;
    try {
      const config = await readConfig();

      if (options.auth !== false && !config.token) {
        out.fail(
          "Error: no token configured. Run 'skillkit config set-token <token>' first.\n" +
            "Or use --no-auth flag for development (not recommended for production).",
          { code: "no_token" },
        );
        return;
      }

      let inputStats: fs.Stats;
      try {
        inputStats = await fs.promises.stat(inputPath);
      } catch {
        out.fail(`Error: path not found: ${inputPath}`, { code: "path_not_found" });
        return;
      }

      let packageCreated = false;
      let draftPromoted = false;
      if (inputStats.isDirectory()) {
        // Read and validate SKILL.md name format before packing.
        let manifest;
        try {
          manifest = await readSkillManifest(inputPath);
        } catch (err) {
          out.fail(`Error: ${(err as Error).message}`);
          return;
        }

        if (!NAME_REGEX.test(manifest.name)) {
          out.fail(`Error: SKILL.md name "${manifest.name}" must match ^[a-z0-9_-]+$`, {
            code: "invalid_name",
          });
          return;
        }

        // Deprecation notice for legacy flat frontmatter (still publishable).
        try {
          const rawManifest = await fs.promises.readFile(path.join(inputPath, "SKILL.md"), "utf8");
          if (detectLegacyFrontmatter(parseSkillMd(rawManifest).frontmatter)) {
            out.warn("⚠ SKILL.md uses legacy flat frontmatter; move fields under metadata\n");
          }
        } catch {
          // Manifest already parsed successfully; ignore read failures here.
        }

        if (!manifest.homepage) {
          out.fail("Error: SKILL.md is missing required field: homepage", {
            code: "missing_homepage",
          });
          return;
        }

        // Draft guard: prompt user to promote before publishing.
        if (manifest.draft === true) {
          if (out.isJson) {
            out.fail(
              "Error: SKILL.md is marked as draft; set draft: false before publishing (interactive prompt is disabled with --output-format json)",
              { code: "draft_confirmation_required" },
            );
            return;
          }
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
          draftPromoted = true;
        }

        out.info("Packing skill...\n");
        tarballPath = await packSkill(inputPath);
        packageCreated = true;
        out.info(`Created package ${tarballPath}\n`);
      } else {
        if (!isPackageFile(inputPath)) {
          out.fail(`Error: unsupported publish input: ${inputPath}`, {
            code: "unsupported_input",
          });
          return;
        }
        tarballPath = inputPath;
        out.info(`Using package ${tarballPath}\n`);
      }

      const client = new RegistryClient(
        config.registry,
        options.auth === false ? "" : config.token,
      );
      out.info(`Uploading package ${tarballPath}...\n`);
      const result = await client.uploadSkill(tarballPath);
      if (out.isJson) {
        out.emit({
          input: inputPath,
          // Generated packages are deleted in the finally block; only an
          // existing input package is still on disk after this command.
          package: packageCreated ? null : tarballPath,
          packageCreated,
          draftPromoted,
          name: result.name,
          version: result.version,
          sha256: result.sha256,
        });
      } else {
        process.stdout.write(
          `✓ Published ${result.name}@${result.version} (sha256: ${result.sha256.slice(0, 16)}...)\n`,
        );
      }
    } catch (err) {
      out.fail(`Error: ${(err as Error).message}`);
    } finally {
      if (tarballPath && tarballPath !== inputPath) {
        await fs.promises.unlink(tarballPath).catch(() => {});
      }
    }
  });
}
