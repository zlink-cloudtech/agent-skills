import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";
import type { RegistryClient } from "./registry-client.js";
import { extractSkill } from "./packager.js";
import { setInstalledEntry } from "./meta-store.js";

/**
 * Download a skill tarball, verify its SHA-256 checksum, extract it to
 * `installDir`, and record the installation in the meta store.
 *
 * Shared by the non-interactive (`download <ref>`) and interactive
 * (`installSelectedSkills`) branches to avoid code duplication (T041).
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
}): Promise<void> {
  const { client, author, name, version, sha256, installDir, skillsBase, ref } = params;
  const stream = await client.downloadTarball(author, name, version);
  const tempPath = path.join(os.tmpdir(), `skillkit-dl-${Date.now()}-${name}.tgz`);
  try {
    const nodeStream = Readable.fromWeb(stream as Parameters<typeof Readable.fromWeb>[0]);
    await pipeline(nodeStream, fs.createWriteStream(tempPath));
    await extractSkill(tempPath, installDir, sha256, ["skill.json"]);
    await setInstalledEntry(skillsBase, name, {
      ref,
      version,
      installedAt: new Date().toISOString(),
    });
  } finally {
    await fs.promises.rm(tempPath, { force: true });
  }
}
