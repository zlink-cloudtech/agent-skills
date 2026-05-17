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
import { scanLocalSkills } from "../lib/local-scanner.js";
import { parseLocalRef } from "../lib/local-ref.js";

/** skillkit show <author/name[@version]> or show <name> (local lookup) */
export function registerShow(program: Command): void {
  program
    .command("show <ref>")
    .description("Show metadata and version list for a skill")
    .action(async (ref: string) => {
      try {
        const config = await readConfig();
        const client = new RegistryClient(config.registry, config.token || undefined);

        // Determine if this is a local: ref, a bare name, or a full author/name ref
        const localRefName = parseLocalRef(ref);
        const isBareName = localRefName === null && !ref.includes("/") && !ref.includes("@");

        // --- local: ref handling ---
        if (localRefName !== null) {
          const localName = localRefName;
          const localSkills = await scanLocalSkills(process.cwd()).catch(() => []);
          const localEntry = localSkills.find((e) => e.dirName === localName);
          if (!localEntry) {
            process.stderr.write(`Skill "${ref}" not found locally.\n`);
            process.exitCode = 1;
            return;
          }
          console.log(chalk.cyan("[local]") + " " + chalk.bold(localEntry.dirName));
          console.log(`Version: ${localEntry.manifest.version}`);
          if (localEntry.manifest.description) {
            console.log(`Description: ${localEntry.manifest.description}`);
          }
          if (localEntry.manifest.author) {
            console.log(`Author: ${localEntry.manifest.author}`);
          }
          if (localEntry.manifest.tags?.length) {
            console.log(`Tags: ${localEntry.manifest.tags.join(", ")}`);
          }
          console.log(`Location: ${localEntry.localPath}`);
          return;
        }

        // --- Local skill lookup ---
        let localFound = false;
        const lookupName = isBareName ? ref : (ref.split("/").pop()?.split("@")[0] ?? "");

        // eslint-disable-next-line no-constant-condition
        if (isBareName || true) {
          // Always check local skills — match by dirName
          const localSkills = await scanLocalSkills(process.cwd()).catch(() => []);
          const localEntry = localSkills.find((e) => e.dirName === lookupName);
          if (localEntry) {
            localFound = true;
            console.log(chalk.cyan("[local]") + " " + chalk.bold(localEntry.dirName));
            console.log(`Version: ${localEntry.manifest.version}`);
            if (localEntry.manifest.description) {
              console.log(`Description: ${localEntry.manifest.description}`);
            }
            if (localEntry.manifest.author) {
              console.log(`Author: ${localEntry.manifest.author}`);
            }
            if (localEntry.manifest.tags?.length) {
              console.log(`Tags: ${localEntry.manifest.tags.join(", ")}`);
            }
            console.log(`Location: ${localEntry.localPath}`);
          }
        }

        // --- Registry lookup ---
        if (isBareName) {
          // For bare names, search registry for any matching skill by name
          let registryVersions: Awaited<ReturnType<typeof client.listVersions>> = [];
          let registryAuthor = "";
          try {
            const allSkills = await client.listSkills(lookupName);
            // Find first skill whose name ends with "/<lookupName>"
            const match = allSkills.find((s) => {
              const parts = s.name.split("/");
              return parts[parts.length - 1] === lookupName;
            });
            if (match) {
              const parts = match.name.split("/");
              registryAuthor = parts[0];
              registryVersions = await client.listVersions(registryAuthor, lookupName);
            }
          } catch {
            // Registry unreachable or not found — ignore
          }

          if (registryVersions.length > 0) {
            if (localFound) {
              console.log("");
              console.log(
                chalk.gray("[registry]") + " " + chalk.bold(`${registryAuthor}/${lookupName}`),
              );
            } else {
              console.log(chalk.bold(`${registryAuthor}/${lookupName}`));
            }
            const latest = registryVersions[0];
            console.log(`Author: ${latest.author}`);
            console.log(`Description: ${latest.description}`);
            console.log(`Tags: ${latest.tags.join(", ")}`);
            console.log("");
            console.log("Available versions:");
            for (const v of registryVersions) {
              console.log(
                `  ${chalk.cyan(v.version)}  published: ${v.publishedAt}  ${chalk.gray(`↓${v.downloads ?? "—"}`)}`,
              );
            }
          }

          if (!localFound && registryVersions.length === 0) {
            process.stderr.write(`Skill "${ref}" not found locally or in registry.\n`);
            process.exitCode = 1;
          }
          return;
        }

        // Full author/name[@version] ref
        const skillRef = parseRef(ref);

        if (!skillRef.version) {
          // AC3: Show all versions + metadata
          const versions = await client.listVersions(skillRef.author, skillRef.name);
          if (!versions.length) {
            if (!localFound) {
              process.stderr.write(`Skill "${skillRef.author}/${skillRef.name}" not found.\n`);
              process.exitCode = 1;
            }
            return;
          }
          if (localFound) {
            console.log("");
            console.log(
              chalk.gray("[registry]") + " " + chalk.bold(`${skillRef.author}/${skillRef.name}`),
            );
          } else {
            console.log(chalk.bold(`${skillRef.author}/${skillRef.name}`));
          }
          const latest = versions[0];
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
          // Download tarball and extract readme/SKILL.md preview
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

            // Use readme field if specified, otherwise fall back to SKILL.md.
            // If the specified readme is not found, fall back to SKILL.md.
            const preferredFile = meta.readme ?? "SKILL.md";
            let displayFile = preferredFile;
            let content = await fs.promises
              .readFile(path.join(tmpDir, preferredFile), "utf8")
              .catch(() => null);
            if (content === null && meta.readme) {
              // readme was specified but missing in tarball — fall back to SKILL.md
              displayFile = "SKILL.md";
              content = await fs.promises
                .readFile(path.join(tmpDir, "SKILL.md"), "utf8")
                .catch(() => null);
            }
            if (content) {
              const preview = content.split("\n").slice(0, 50).join("\n");
              console.log("");
              console.log(`--- ${displayFile} preview ---`);
              console.log(preview);
            }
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
