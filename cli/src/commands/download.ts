import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";
import type { Command } from "commander";
import { parseRef } from "../types/index.js";
import { readConfig } from "../lib/config-file.js";
import { RegistryClient } from "../lib/registry-client.js";
import { resolveSkillsBase } from "../lib/agent-paths.js";
import type { AgentName } from "../lib/agent-paths.js";
import { extractSkill } from "../lib/packager.js";
import { getInstalledVersion, setInstalledEntry } from "../lib/meta-store.js";

/** skillkit download <author/name[@version]> [--agent copilot|claude|roo] [--output <path>] [--force] */
export function registerDownload(program: Command): void {
  program
    .command("download <ref>")
    .description("Download and install a skill")
    .option("--agent <name>", "target agent (copilot | claude | roo)", "copilot")
    .option("--output <path>", "custom install path (overrides --agent)")
    .option("--force", "overwrite existing installation")
    .action(async (ref: string, opts: { agent: string; output?: string; force?: boolean }) => {
      try {
        const skillRef = parseRef(ref);
        const config = await readConfig();
        const client = new RegistryClient(config.registry, config.token || undefined);

        const agentOpts = { agent: opts.agent as AgentName, output: opts.output };
        const skillsBase = path.resolve(resolveSkillsBase(agentOpts));
        const installDir = path.join(skillsBase, skillRef.name);

        // Resolve version: use specified or fetch latest
        let resolvedVersion: string;
        if (skillRef.version) {
          resolvedVersion = skillRef.version;
        } else {
          const versions = await client.listVersions(skillRef.author, skillRef.name);
          if (!versions.length) {
            throw new Error(`Skill "${skillRef.author}/${skillRef.name}" not found in registry.`);
          }
          resolvedVersion = versions[0].version;
        }

        // Skip if the same version is already installed AND the directory exists (unless --force)
        if (!opts.force) {
          const installedVersion = await getInstalledVersion(skillsBase, skillRef.name);
          if (installedVersion === resolvedVersion) {
            try {
              await fs.promises.access(installDir);
              return;
            } catch {
              // Directory was manually deleted — fall through to re-download
            }
          }
        }

        // Fetch version metadata (includes sha256 for integrity check)
        let meta: { sha256: string };
        try {
          meta = await client.getVersion(skillRef.author, skillRef.name, resolvedVersion);
        } catch (err) {
          const msg = (err as Error).message;
          if (/HTTP\s*404/.test(msg) && skillRef.version) {
            // User specified a version that doesn't exist — show available ones
            const available = await client
              .listVersions(skillRef.author, skillRef.name)
              .catch(() => []);
            const vList = available.map((v) => v.version).join(", ");
            throw new Error(
              `Version "${resolvedVersion}" not found for ${skillRef.author}/${skillRef.name}.` +
                (vList ? ` Available versions: ${vList}` : ""),
            );
          }
          throw err;
        }

        // Download tarball to a temp file
        const stream = await client.downloadTarball(
          skillRef.author,
          skillRef.name,
          resolvedVersion,
        );
        const tempPath = path.join(os.tmpdir(), `skillkit-dl-${Date.now()}.tgz`);
        try {
          const nodeStream = Readable.fromWeb(stream as Parameters<typeof Readable.fromWeb>[0]);
          await pipeline(nodeStream, fs.createWriteStream(tempPath));
          await extractSkill(tempPath, installDir, meta.sha256, ["skill.json"]);
          await setInstalledEntry(skillsBase, skillRef.name, {
            ref: `${skillRef.author}/${skillRef.name}`,
            version: resolvedVersion,
            installedAt: new Date().toISOString(),
          });
          process.stdout.write(
            `✓ Installed ${skillRef.author}/${skillRef.name}@${resolvedVersion} → ${installDir}\n`,
          );
        } finally {
          await fs.promises.rm(tempPath, { force: true });
        }
      } catch (err) {
        process.stderr.write(`Error: ${(err as Error).message}\n`);
        process.exitCode = 1;
      }
    });
}
