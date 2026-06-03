import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import * as tar from "tar";
import type { SkillManifest } from "../types/skill.js";
import { readSkillManifest } from "./skill-frontmatter.js";

/** Pack a skill directory into a .tgz file in the OS temp dir. Returns path to temp tarball. */
export async function packSkill(dir: string): Promise<string> {
  // Read manifest from SKILL.md frontmatter
  let manifest: SkillManifest;
  try {
    manifest = await readSkillManifest(dir);
  } catch (err) {
    throw new Error(`Failed to read SKILL.md in ${dir}: ${(err as Error).message}`);
  }

  const tempFile = path.join(os.tmpdir(), `skill-${crypto.randomBytes(8).toString("hex")}.tgz`);
  const fileList = manifest.files?.length ? manifest.files : await defaultFileList(dir);

  await tar.c(
    {
      gzip: true,
      file: tempFile,
      cwd: dir,
    },
    fileList,
  );

  return tempFile;
}

/** Extract a tarball to destDir, optionally verifying SHA256 checksum.
 *  Files listed in excludeFiles are not written to destDir. */
export async function extractSkill(
  tarballPath: string,
  destDir: string,
  expectedSha256?: string,
  excludeFiles: string[] = [],
): Promise<void> {
  if (expectedSha256) {
    const actual = await sha256File(tarballPath);
    if (actual !== expectedSha256) {
      await fs.promises.rm(destDir, { recursive: true, force: true }).catch(() => undefined);
      throw new Error(`Checksum mismatch: expected ${expectedSha256}, got ${actual}`);
    }
  }

  await fs.promises.mkdir(destDir, { recursive: true });
  await tar.x({
    cwd: destDir,
    file: tarballPath,
    filter: excludeFiles.length
      ? (entryPath) => !excludeFiles.includes(path.basename(entryPath))
      : undefined,
  });
}

/** Compute SHA256 hex digest of a file. */
export async function sha256File(filePath: string): Promise<string> {
  const hash = crypto.createHash("sha256");
  const stream = fs.createReadStream(filePath);
  return new Promise<string>((resolve, reject) => {
    stream.on("data", (chunk) => hash.update(chunk));
    stream.on("end", () => resolve(hash.digest("hex")));
    stream.on("error", reject);
  });
}

/** Returns all top-level entries in dir for use as tar file list. */
async function defaultFileList(dir: string): Promise<string[]> {
  const entries = await fs.promises.readdir(dir);
  return entries;
}
