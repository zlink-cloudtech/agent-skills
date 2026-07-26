import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import * as tar from "tar";
import type { SkillManifest } from "../types/skill.js";
import { extractSkill, packSkill } from "./packager.js";
import { setInstalledEntry } from "./meta-store.js";
import { readSkillManifest } from "./skill-frontmatter.js";

/** Name format: <skill-name> (lowercase alphanumeric, hyphens, underscores) */
const NAME_REGEX = /^[a-z0-9_-]+$/;
const LOCAL_PACKAGE_EXTENSIONS = [".skill", ".tgz"] as const;

function getQualifiedSkillRef(manifest: SkillManifest): string {
  const namespace = manifest.organization ?? manifest.author;
  return `${namespace}/${manifest.name}`;
}

/**
 * Resolve a `file://` URI to an absolute filesystem path.
 *
 * Uses the WHATWG URL parser so that percent-encoded characters (e.g. `%20`),
 * Windows drive paths (`file:///C:/...`), and other URI forms are handled
 * correctly.  Throws a clear error when the URI is not a valid `file:` URL.
 */
export function resolveLocalPath(ref: string): string {
  try {
    return fileURLToPath(new URL(ref));
  } catch {
    throw new Error(`Invalid file:// URI: "${ref}"`);
  }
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
 * Read SKILL.md frontmatter from a local directory or packaged tarball and validate required fields.
 * Exported so callers can inspect the manifest (e.g. to check --force).
 *
 * Validates the same required fields and name format that `packSkill` enforces,
 * so a corrupt or untrusted manifest is caught early with a clear error message.
 */
export async function readLocalManifest(localPath: string): Promise<SkillManifest> {
  let stat: fs.Stats;
  try {
    stat = await fs.promises.stat(localPath);
  } catch {
    throw new Error(`Local path does not exist: ${localPath}`);
  }

  let manifest: SkillManifest;
  if (stat.isDirectory()) {
    manifest = await readManifestFromDir(localPath);
  } else if (LOCAL_PACKAGE_EXTENSIONS.some((ext) => localPath.endsWith(ext))) {
    manifest = await readManifestFromTarball(localPath);
  } else {
    throw new Error(`Local path must be a directory or a .skill/.tgz package: ${localPath}`);
  }

  // Validate required fields (same set enforced by packSkill)
  const required = ["name", "version", "description", "author", "tags", "license"] as const;
  for (const field of required) {
    if (manifest[field] == null) {
      throw new Error(`SKILL.md is missing required field: ${field}`);
    }
  }
  if (!NAME_REGEX.test(manifest.name)) {
    throw new Error(`SKILL.md name "${manifest.name}" must match ^[a-z0-9_-]+$`);
  }

  return manifest;
}

/**
 * Read SKILL.md frontmatter from a local directory.
 */
async function readManifestFromDir(dir: string): Promise<SkillManifest> {
  try {
    return await readSkillManifest(dir);
  } catch (err) {
    // Preserve the original error message if it's descriptive
    const msg = (err as Error).message;
    if (msg.includes("missing required field") || msg.includes("not valid semver") || msg.includes("must match")) {
      throw err;
    }
    throw new Error(`Cannot read SKILL.md in ${dir}`);
  }
}

/**
 * Read SKILL.md frontmatter from a packaged tarball (extracts it to a temp dir).
 */
async function readManifestFromTarball(tarballPath: string): Promise<SkillManifest> {
  const tmpDir = await fs.promises.mkdtemp(path.join(os.tmpdir(), "skillkit-local-"));
  try {
    await tar.x({
      file: tarballPath,
      cwd: tmpDir,
      filter: (p: string) => path.basename(p) === "SKILL.md",
    });
    const skillMdPath = path.join(tmpDir, "SKILL.md");
    try {
      return await readSkillManifest(tmpDir);
    } catch {
      throw new Error(`Cannot extract SKILL.md from tarball: ${tarballPath}`);
    }
  } finally {
    await fs.promises.rm(tmpDir, { recursive: true, force: true });
  }
}

/**
 * Install a skill from a local path (directory or .tgz tarball).
 *
 * Extracts the skill content into `installDir` and
 * records the installation in the `.skillkit-meta.json` meta store.
 *
 * The caller is responsible for resolving `installDir` and performing any
 * pre-install checks (e.g. `--force` guard) using {@link readLocalManifest}.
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
    // exclude legacy skill.json (FR-007) — SKILL.md is the canonical manifest
    await extractSkill(tarballPath, installDir, undefined, ["skill.json"]);
  } finally {
    if (ownsTarball) {
      await fs.promises.rm(tarballPath, { force: true });
    }
  }

  // Derive the install directory name from the manifest slug.
  const skillName = skillShortName(manifest.name);
  const qualifiedRef = getQualifiedSkillRef(manifest);

  // Record the installation in the meta store
  await setInstalledEntry(skillsBase, skillName, {
    ref: qualifiedRef,
    version: manifest.version,
    installedAt: new Date().toISOString(),
  });
}

/**
 * Recursively copy files from a `skills.local/<dirName>/` directory to
 * `destDir`, excluding `skill.json` (FR-007) and symlink files (FR-016a).
 * SKILL.md IS copied — it's the canonical manifest for installed skills.
 *
 * @param srcDir    Absolute path to the source skill directory.
 * @param destDir   Absolute path to the target install directory.
 * @param force     When true, clears `destDir` first; otherwise merges.
 */
export async function copyLocalSkillFiles(srcDir: string, destDir: string): Promise<void> {
  await fs.promises.mkdir(destDir, { recursive: true });
  const entries = await fs.promises.readdir(srcDir, { withFileTypes: true });
  for (const entry of entries) {
    // Skip legacy skill.json (FR-007) — SKILL.md is the canonical manifest
    if (entry.name === "skill.json") continue;

    const srcPath = path.join(srcDir, entry.name);
    const destPath = path.join(destDir, entry.name);

    // Use lstat to detect symlinks (FR-016a)
    const stat = await fs.promises.lstat(srcPath);
    if (stat.isSymbolicLink()) {
      // Skip symlink files silently in debug; don't copy
      continue;
    }
    if (stat.isDirectory()) {
      await copyLocalSkillFiles(srcPath, destPath);
    } else {
      await fs.promises.copyFile(srcPath, destPath);
    }
  }
}

/**
 * Install a local skill from `skills.local/<dirName>/` into `destDir`.
 *
 * @param opts.skillDir    Absolute path to the source `skills.local/<dirName>/` dir.
 * @param opts.destDir     Absolute path to the agent install target directory.
 * @param opts.skillsBase  Absolute path to the skills base (for meta store).
 * @param opts.dirName     The directory name key (e.g. "my-tool").
 * @param opts.localPath   Relative `localPath` to record in meta (e.g. "skills.local/my-tool").
 * @param opts.manifest    Parsed SKILL.md manifest.
 * @param opts.force       When true, clears destDir first.
 */
export async function installFromLocalSkillsDir(opts: {
  skillDir: string;
  destDir: string;
  skillsBase: string;
  dirName: string;
  localPath: string;
  manifest: { name: string; version: string };
  force?: boolean;
}): Promise<void> {
  const { skillDir, destDir, skillsBase, dirName, localPath, manifest, force } = opts;

  if (force) {
    await fs.promises.rm(destDir, { recursive: true, force: true });
  }

  await copyLocalSkillFiles(skillDir, destDir);

  await setInstalledEntry(skillsBase, dirName, {
    ref: dirName,
    version: manifest.version,
    installedAt: new Date().toISOString(),
    source: "local",
    localPath,
  });
}
