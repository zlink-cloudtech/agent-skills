import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import * as tar from "tar";
import type { SkillManifest } from "../types/skill.js";
import { extractSkill, packSkill } from "./packager.js";
import { setInstalledEntry } from "./meta-store.js";

/**
 * Resolve a `file://` URI to an absolute filesystem path.
 *
 * Accepts both `file:///absolute/path` and `file://relative/path`.
 */
export function resolveLocalPath(ref: string): string {
  // Strip the "file://" scheme prefix
  const withoutScheme = ref.slice("file://".length);
  // An absolute path starts with '/' after stripping; relative paths don't
  return path.resolve(withoutScheme);
}

/**
 * Extract the short skill name from a fully-qualified skill name.
 * e.g. `"anthropics/mock-skill"` → `"mock-skill"`.
 */
export function skillShortName(fullName: string): string {
  const parts = fullName.split("/");
  return parts[parts.length - 1];
}

/**
 * Read skill.json from a local directory or .tgz tarball.
 * Exported so callers can inspect the manifest (e.g. to check --force).
 */
export async function readLocalManifest(localPath: string): Promise<SkillManifest> {
  let stat: fs.Stats;
  try {
    stat = await fs.promises.stat(localPath);
  } catch {
    throw new Error(`Local path does not exist: ${localPath}`);
  }

  if (stat.isDirectory()) {
    return readManifestFromDir(localPath);
  }
  if (localPath.endsWith(".tgz")) {
    return readManifestFromTarball(localPath);
  }
  throw new Error(`Local path must be a directory or a .tgz tarball: ${localPath}`);
}

/**
 * Read skill.json from a local directory.
 */
async function readManifestFromDir(dir: string): Promise<SkillManifest> {
  const manifestPath = path.join(dir, "skill.json");
  try {
    const raw = await fs.promises.readFile(manifestPath, "utf8");
    return JSON.parse(raw) as SkillManifest;
  } catch {
    throw new Error(`Cannot read skill.json in ${dir}`);
  }
}

/**
 * Read skill.json from a .tgz tarball (extracts it to a temp dir).
 */
async function readManifestFromTarball(tarballPath: string): Promise<SkillManifest> {
  const tmpDir = await fs.promises.mkdtemp(path.join(os.tmpdir(), "skillkit-local-"));
  try {
    await tar.x({
      file: tarballPath,
      cwd: tmpDir,
      filter: (p: string) => path.basename(p) === "skill.json",
    });
    const manifestPath = path.join(tmpDir, "skill.json");
    try {
      const raw = await fs.promises.readFile(manifestPath, "utf8");
      return JSON.parse(raw) as SkillManifest;
    } catch {
      throw new Error(`Cannot extract skill.json from tarball: ${tarballPath}`);
    }
  } finally {
    await fs.promises.rm(tmpDir, { recursive: true, force: true });
  }
}

/**
 * Install a skill from a local path (directory or .tgz tarball).
 *
 * Extracts the skill content (excluding `skill.json`) into `installDir` and
 * records the installation in the `.skillkit-meta.json` meta store.
 *
 * The caller is responsible for resolving `installDir` and performing any
 * pre-install checks (e.g. `--force` guard) using {@link readLocalManifest}.
 *
 * @returns The short skill name (e.g. `"mock-skill"` from `"anthropics/mock-skill"`)
 *          derived from the manifest.
 */
export async function installFromLocalPath(params: {
  /** Absolute path to the local skill (directory or .tgz file). */
  localPath: string;
  /** Directory where the skill files will be extracted. */
  installDir: string;
  /** Skills base directory (parent of installDir), used for the meta store. */
  skillsBase: string;
  /** Manifest already read by the caller to avoid reading it twice. */
  manifest: SkillManifest;
}): Promise<void> {
  const { localPath, installDir, skillsBase, manifest } = params;

  const stat = await fs.promises.stat(localPath);
  const isDirectory = stat.isDirectory();

  let tarballPath: string;
  let ownsTarball = false;

  if (isDirectory) {
    // Pack the directory into a temporary tarball (reuses packager logic)
    tarballPath = await packSkill(localPath);
    ownsTarball = true;
  } else {
    tarballPath = localPath;
  }

  try {
    // Extract to the install directory; skip sha256 check (local source);
    // exclude skill.json (consistent with registry installs)
    await extractSkill(tarballPath, installDir, undefined, ["skill.json"]);
  } finally {
    if (ownsTarball) {
      await fs.promises.rm(tarballPath, { force: true });
    }
  }

  // Derive the short skill name (the part after the slash in "author/name")
  const skillName = skillShortName(manifest.name);

  // Record the installation in the meta store
  await setInstalledEntry(skillsBase, skillName, {
    ref: manifest.name,
    version: manifest.version,
    installedAt: new Date().toISOString(),
  });
}
