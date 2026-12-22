import fs from "node:fs";
import path from "node:path";
import { parseRef } from "../types/index.js";
import { RegistryClient } from "./registry-client.js";
import { resolveSkillsBase, type AgentName } from "./agent-paths.js";
import { readMeta } from "./meta-store.js";
import { downloadExtractRecord } from "./installer.js";
import type { CliConfig } from "../types/index.js";

/** Result returned by {@link installSkill} after a download-and-install attempt. */
export interface InstallResult {
  /** The version that was installed (or was already installed). */
  version: string;
  /** True when the skill was already present at this version and install was skipped. */
  alreadyInstalled: boolean;
}

/**
 * Core download + install logic shared by `sync` and `add` commands.
 * Returns the resolved version and whether installation was skipped.
 * Throws on any error (caller is responsible for handling it).
 *
 * @param force - When true, reinstalls even if the same version is already present.
 */
export async function installSkill(
  ref: string,
  agent: AgentName,
  cliConfig: Required<CliConfig>,
  force?: boolean,
): Promise<InstallResult> {
  const skillRef = parseRef(ref);
  const client = new RegistryClient(cliConfig.registry, cliConfig.token || undefined);
  const skillsBase = path.resolve(resolveSkillsBase({ agent }));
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

  // Skip if already installed at same version AND the directory exists (unless --force)
  if (!force) {
    const installed = (await readMeta(skillsBase)).skills[skillRef.name];
    if (
      installed?.version === resolvedVersion &&
      installed.ref === `${skillRef.author}/${skillRef.name}`
    ) {
      try {
        await fs.promises.access(installDir);
        return { version: resolvedVersion, alreadyInstalled: true };
      } catch {
        // Directory was manually deleted — fall through to re-download
      }
    }
  }

  // Fetch version metadata (sha256 for integrity check)
  let meta: { sha256: string };
  try {
    meta = await client.getVersion(skillRef.author, skillRef.name, resolvedVersion);
  } catch (err) {
    const msg = (err as Error).message;
    if (/HTTP\s*404/.test(msg) && skillRef.version) {
      const available = await client.listVersions(skillRef.author, skillRef.name).catch(() => []);
      const vList = available.map((v) => v.version).join(", ");
      throw new Error(
        `Version "${resolvedVersion}" not found for ${skillRef.author}/${skillRef.name}.` +
          (vList ? ` Available versions: ${vList}` : ""),
      );
    }
    throw err;
  }

  // Download tarball, extract, and record installation
  await downloadExtractRecord({
    client,
    author: skillRef.author,
    name: skillRef.name,
    version: resolvedVersion,
    sha256: meta.sha256,
    installDir,
    skillsBase,
    ref: `${skillRef.author}/${skillRef.name}`,
    agent,
  });

  return { version: resolvedVersion, alreadyInstalled: false };
}
