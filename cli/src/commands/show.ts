import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";
import chalk from "chalk";
import * as tar from "tar";
import type { Command } from "commander";
import { parseRef } from "../types/index.js";
import { readConfig } from "../lib/config-file.js";
import { RegistryClient } from "../lib/registry-client.js";

/** skillkit show <author/name[@version]> */
export function registerShow(program: Command): void {
  program
    .command("show <ref>")
    .description("Show metadata and version list for a skill")
    .action(async (ref: string) => {
      try {
        const skillRef = parseRef(ref);
        const config = await readConfig();
        const client = new RegistryClient(config.registry, config.token || undefined);

        if (!skillRef.version) {
          // AC3: Show all versions + metadata
          const versions = await client.listVersions(skillRef.author, skillRef.name);
          if (!versions.length) {
            process.stderr.write(`Skill "${skillRef.author}/${skillRef.name}" not found.\n`);
            process.exitCode = 1;
            return;
          }
          const latest = versions[0];
          console.log(chalk.bold(`${skillRef.author}/${skillRef.name}`));
          console.log(`Author: ${latest.author}`);
          console.log(`Description: ${latest.description}`);
          console.log(`Tags: ${latest.tags.join(", ")}`);
          console.log("");
          console.log("Available versions:");
          for (const v of versions) {
            console.log(
              `  ${chalk.cyan(v.version)}  published: ${v.publishedAt}  ${chalk.gray(`↓${v.downloads ?? "—"}`)}`,
            );
          }
        } else {
          // AC4: Show specific version metadata + SKILL.md preview
          let meta: Awaited<ReturnType<typeof client.getVersion>>;
          try {
            meta = await client.getVersion(skillRef.author, skillRef.name, skillRef.version);
          } catch (err) {
            if ((err as Error).message.includes("404")) {
              process.stderr.write(`Error: Version "${skillRef.version}" not found.\n`);
              process.exitCode = 1;
              return;
            }
            throw err;
          }

          console.log(chalk.bold(`${meta.name} @ ${meta.version}`));
          console.log(`Author: ${meta.author}`);
          console.log(`Description: ${meta.description}`);
          console.log(`Tags: ${meta.tags.join(", ")}`);
          console.log(`License: ${meta.license}`);
          console.log(`Published: ${meta.publishedAt}`);
          console.log(`Downloads: ${meta.downloads ?? "—"}`);
          // Download tarball and extract SKILL.md preview
          const tmpDir = await fs.promises.mkdtemp(path.join(os.tmpdir(), "skillkit-show-"));
          try {
            const tarballStream = await client.downloadTarball(
              skillRef.author,
              skillRef.name,
              skillRef.version,
            );
            const tarballPath = path.join(tmpDir, "skill.tgz");
            const writeStream = fs.createWriteStream(tarballPath);
            await pipeline(
              Readable.fromWeb(tarballStream as Parameters<typeof Readable.fromWeb>[0]),
              writeStream,
            );

            await tar.x({ cwd: tmpDir, file: tarballPath });

            const skillMdPath = path.join(tmpDir, "SKILL.md");
            const content = await fs.promises.readFile(skillMdPath, "utf8");
            const preview = content.split("\n").slice(0, 50).join("\n");

            console.log("");
            console.log("--- SKILL.md preview ---");
            console.log(preview);
          } finally {
            await fs.promises.rm(tmpDir, { recursive: true, force: true }).catch(() => undefined);
          }
        }
      } catch (err) {
        process.stderr.write(`Error: ${(err as Error).message}\n`);
        process.exitCode = 1;
      }
    });
}
