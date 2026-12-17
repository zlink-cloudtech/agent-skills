import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";
import type { RegistryClient } from "./registry-client.js";
import { extractSkill } from "./packager.js";
import { setInstalledEntry } from "./meta-store.js";
import type { AgentName } from "./agent-paths.js";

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
}): Promise<void> {
  const { client, author, name, version, sha256, installDir } = params;
  const stream = await client.downloadTarball(author, name, version);
  // Unique per process and call: two concurrent skillkit processes downloading
  // a same-named skill in the same millisecond must not share a temp file.
  const tempPath = path.join(
    os.tmpdir(),
    `skillkit-dl-${process.pid}-${crypto.randomUUID()}-${name}.skill`,
  );
  try {
    const nodeStream = Readable.fromWeb(stream as Parameters<typeof Readable.fromWeb>[0]);
    await pipeline(nodeStream, fs.createWriteStream(tempPath));
    await extractSkill(tempPath, installDir, sha256);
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
