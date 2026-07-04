import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";
import type { AgentName } from "./agent-paths.js";
import type { RegistryClient } from "./registry-client.js";
import { extractSkill } from "./packager.js";
import { setInstalledEntry } from "./meta-store.js";

/**
 * Download a skill package, verify its SHA-256 checksum, and extract it to
 * `installDir`. Does NOT write to the meta store.
 *
 * Use this in batch installs (e.g. `installSelectedSkills`) where meta writes
 * must happen sequentially to avoid a read-modify-write race condition.
 */
export async function downloadExtract(params: {
  client: RegistryClient;
  author: string;
  name: string;
  version: string;
  sha256: string;
  installDir: string;
  agent?: AgentName;
}): Promise<void> {
  const { client, author, name, version, sha256, installDir, agent } = params;
  const stream = await client.downloadTarball(author, name, version);
  const tempPath = path.join(os.tmpdir(), `skillkit-dl-${Date.now()}-${name}.skill`);
  try {
    const nodeStream = Readable.fromWeb(stream as Parameters<typeof Readable.fromWeb>[0]);
    await pipeline(nodeStream, fs.createWriteStream(tempPath));
    const excludeFiles = agent === "hermes" ? [] : ["SKILL.md"];
    await extractSkill(tempPath, installDir, sha256, excludeFiles);
  } finally {
    await fs.promises.rm(tempPath, { force: true });
  }
}

/**
 * Download a skill package, verify its SHA-256 checksum, extract it to
 * `installDir`, and record the installation in the meta store.
 *
 * Shared by the non-interactive (`download <ref>`) branch.
 * For batch interactive installs, use `downloadExtract` + `setInstalledEntry`
 * sequentially to avoid meta write race conditions (T041).
 */
export async function downloadExtractRecord(params: {
  client: RegistryClient;
  author: string;
  name: string;
  version: string;
  sha256: string;
  installDir: string;
  skillsBase: string;
  ref: string;
  agent?: AgentName;
  /** Override the meta store key (default: `name`). Use for namespaced agents (e.g. "author/name"). */
  metaKey?: string;
}): Promise<void> {
  const { skillsBase, ref, name, version, metaKey } = params;
  await downloadExtract(params);
  await setInstalledEntry(skillsBase, metaKey ?? name, {
    ref,
    version,
    installedAt: new Date().toISOString(),
  });
}
