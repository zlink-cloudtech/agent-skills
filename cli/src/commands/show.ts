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
import type { LocalSkillEntry } from "../lib/local-scanner.js";
import { parseLocalRef } from "../lib/local-ref.js";
import { addOutputFormatOption, Output } from "../lib/output.js";

/** Local skill section of `skillkit show` output. */
interface LocalShowData {
  name: string;
  version: string;
  description: string | null;
  author: string | null;
  homepage: string | null;
  tags: string[];
  location: string;
}

/** Registry version entry shown in the version list. */
interface RegistryVersionEntry {
  version: string;
  publishedAt: string;
  downloads: number | null;
}

/** Registry section of `skillkit show` output. */
interface RegistryShowData {
  name: string;
  ref: string;
  author: string;
  description: string;
  homepage: string | null;
  tags: string[];
  license: string | null;
  publishedAt: string | null;
  downloads: number | null;
  versions: RegistryVersionEntry[];
  skillMdPreview: string | null;
}

function toLocalData(entry: LocalSkillEntry): LocalShowData {
  return {
    name: entry.dirName,
    version: entry.manifest.version,
    description: entry.manifest.description ?? null,
    author: entry.manifest.author ?? null,
    homepage: entry.manifest.homepage ?? null,
    tags: entry.manifest.tags ?? [],
    location: entry.localPath,
  };
}

function renderLocal(data: LocalShowData): void {
  console.log(chalk.cyan("[local]") + " " + chalk.bold(data.name));
  console.log(`Version: ${data.version}`);
  if (data.description) {
    console.log(`Description: ${data.description}`);
  }
  if (data.author) {
    console.log(`Author: ${data.author}`);
  }
  if (data.homepage) {
    console.log(`Homepage: ${data.homepage}`);
  }
  if (data.tags.length) {
    console.log(`Tags: ${data.tags.join(", ")}`);
  }
  console.log(`Location: ${data.location}`);
}

function renderRegistryList(data: RegistryShowData, localFound: boolean): void {
  if (localFound) {
    console.log("");
    console.log(chalk.gray("[registry]") + " " + chalk.bold(data.ref));
  } else {
    console.log(chalk.bold(data.ref));
  }
  console.log(`Author: ${data.author}`);
  if (data.homepage) {
    console.log(`Homepage: ${data.homepage}`);
  }
  console.log(`Description: ${data.description}`);
  console.log(`Tags: ${data.tags.join(", ")}`);
  console.log("");
  console.log("Available versions:");
  for (const v of data.versions) {
    console.log(
      `  ${chalk.cyan(v.version)}  published: ${v.publishedAt}  ${chalk.gray(`↓${v.downloads ?? "—"}`)}`,
    );
  }
}

/** skillkit show <author/name[@version]> or show <name> (local lookup) */
export function registerShow(program: Command): void {
  const command = program
    .command("show <ref>")
    .description("Show metadata and version list for a skill");
  addOutputFormatOption(command);

  command.action(async (ref: string, _options: unknown, cmd: Command) => {
    const out = new Output(cmd, "show");
    try {
      const config = await readConfig();
      const client = new RegistryClient(config.registry, config.token || undefined);

      // Determine if this is a local: ref, a bare name, or a full author/name ref
      const localRefName = parseLocalRef(ref);
      const isBareName = localRefName === null && !ref.includes("/") && !ref.includes("@");

      // --- local: ref handling ---
      if (localRefName !== null) {
        const localSkills = await scanLocalSkills(process.cwd()).catch(() => []);
        const localEntry = localSkills.find((e) => e.dirName === localRefName);
        if (!localEntry) {
          out.fail(`Skill "${ref}" not found locally.`, { code: "not_found" });
          return;
        }
        const local = toLocalData(localEntry);
        if (out.isJson) {
          out.emit({ ref, local, registry: null });
          return;
        }
        renderLocal(local);
        return;
      }

      // --- Local skill lookup (always checked) ---
      const lookupName = isBareName ? ref : (ref.split("/").pop()?.split("@")[0] ?? "");
      const localSkills = await scanLocalSkills(process.cwd()).catch(() => []);
      const localEntry = localSkills.find((e) => e.dirName === lookupName);
      const local = localEntry ? toLocalData(localEntry) : null;
      const localFound = localEntry !== undefined;

      // --- Registry lookup ---
      if (isBareName) {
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
          const latest = registryVersions[0];
          const registry: RegistryShowData = {
            name: lookupName,
            ref: `${registryAuthor}/${lookupName}`,
            author: latest.author,
            description: latest.description,
            homepage: latest.homepage ?? null,
            tags: latest.tags,
            license: latest.license ?? null,
            publishedAt: latest.publishedAt ?? null,
            downloads: latest.downloads ?? null,
            versions: registryVersions.map((v) => ({
              version: v.version,
              publishedAt: v.publishedAt,
              downloads: v.downloads ?? null,
            })),
            skillMdPreview: null,
          };
          if (out.isJson) {
            out.emit({ ref, local, registry });
            return;
          }
          if (local) renderLocal(local);
          renderRegistryList(registry, localFound);
          return;
        }

        if (!localFound) {
          out.fail(`Skill "${ref}" not found locally or in registry.`, { code: "not_found" });
          return;
        }
        if (out.isJson) {
          out.emit({ ref, local, registry: null });
          return;
        }
        if (local) renderLocal(local);
        return;
      }

      // Full author/name[@version] ref
      const skillRef = parseRef(ref);

      if (!skillRef.version) {
        // AC3: Show all versions + metadata
        const versions = await client.listVersions(skillRef.author, skillRef.name);
        if (!versions.length) {
          if (!localFound) {
            out.fail(`Skill "${skillRef.author}/${skillRef.name}" not found.`, {
              code: "not_found",
            });
            return;
          }
          if (out.isJson) {
            out.emit({ ref, local, registry: null });
            return;
          }
          if (local) renderLocal(local);
          return;
        }
        const latest = versions[0];
        const registry: RegistryShowData = {
          name: skillRef.name,
          ref: `${skillRef.author}/${skillRef.name}`,
          author: latest.author,
          description: latest.description,
          homepage: latest.homepage ?? null,
          tags: latest.tags,
          license: latest.license ?? null,
          publishedAt: latest.publishedAt ?? null,
          downloads: latest.downloads ?? null,
          versions: versions.map((v) => ({
            version: v.version,
            publishedAt: v.publishedAt,
            downloads: v.downloads ?? null,
          })),
          skillMdPreview: null,
        };
        if (out.isJson) {
          out.emit({ ref, local, registry });
          return;
        }
        if (local) renderLocal(local);
        renderRegistryList(registry, localFound);
        return;
      }

      // AC4: Show specific version metadata + SKILL.md preview
      let meta: Awaited<ReturnType<typeof client.getVersion>>;
      try {
        meta = await client.getVersion(skillRef.author, skillRef.name, skillRef.version);
      } catch (err) {
        if ((err as Error).message.includes("404")) {
          if (local) renderLocal(local);
          out.fail(`Error: Version "${skillRef.version}" not found.`, {
            code: "version_not_found",
            data: out.isJson ? { ref, local, registry: null } : undefined,
          });
          return;
        }
        throw err;
      }

      let preview = "";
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
        preview = content.split("\n").slice(0, 50).join("\n");
      } finally {
        await fs.promises.rm(tmpDir, { recursive: true, force: true }).catch(() => undefined);
      }

      const registry: RegistryShowData = {
        name: meta.name,
        ref: `${skillRef.author}/${skillRef.name}`,
        author: meta.author,
        description: meta.description,
        homepage: meta.homepage ?? null,
        tags: meta.tags,
        license: meta.license ?? null,
        publishedAt: meta.publishedAt,
        downloads: meta.downloads ?? null,
        versions: [
          {
            version: meta.version,
            publishedAt: meta.publishedAt,
            downloads: meta.downloads ?? null,
          },
        ],
        skillMdPreview: preview,
      };

      if (out.isJson) {
        out.emit({ ref, local, registry });
        return;
      }

      if (local) renderLocal(local);
      console.log(chalk.bold(`${meta.name} @ ${meta.version}`));
      console.log(`Author: ${meta.author}`);
      console.log(`Description: ${meta.description}`);
      console.log(`Tags: ${meta.tags.join(", ")}`);
      console.log(`License: ${meta.license}`);
      if (meta.homepage) {
        console.log(`Homepage: ${meta.homepage}`);
      }
      console.log(`Published: ${meta.publishedAt}`);
      console.log(`Downloads: ${meta.downloads ?? "—"}`);
      console.log("");
      console.log("--- SKILL.md preview ---");
      console.log(preview);
    } catch (err) {
      out.fail(`Error: ${(err as Error).message}`);
    }
  });
}
