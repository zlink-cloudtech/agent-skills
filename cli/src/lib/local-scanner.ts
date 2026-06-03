import fs from "node:fs";
import path from "node:path";
import type { SkillManifest } from "../types/skill.js";
import { readSkillManifest } from "./skill-frontmatter.js";

/** Loose semver check: major.minor.patch with optional pre-release/build metadata */
const SEMVER_LOOSE = /^\d+\.\d+\.\d+/;

function isValidSemver(version: string): boolean {
  return SEMVER_LOOSE.test(version);
}

/**
 * Represents a locally-discovered skill from `skills.local/`.
 * Created by `scanLocalSkills()`.
 */
export interface LocalSkillEntry {
  /** Directory name under `skills.local/` — used as the lookup key (e.g. "my-tool") */
  dirName: string;
  /** Parsed and validated `SKILL.md` frontmatter content */
  manifest: SkillManifest;
  /** Relative path from CWD to the skill directory (e.g. "skills.local/my-tool") */
  localPath: string;
}

const LOCAL_SKILLS_DIR = "skills.local";

/**
 * Scan `<cwd>/skills.local/` for valid local skills.
 *
 * Rules:
 * - Only direct subdirectories are scanned (non-recursive).
 * - Symlinked entries are skipped with a stderr warning (FR-016).
 * - Non-directory entries (files) are skipped silently.
 * - Entries without `SKILL.md`, with invalid frontmatter, missing `name`/`version`,
 *   or with non-semver `version` are skipped with a stderr warning (FR-002, FR-012).
 * - Permission errors are handled gracefully with a stderr warning (FR-011).
 * - Missing `skills.local/` returns empty array (no error).
 *
 * @param cwd  Project root directory (defaults to `process.cwd()`).
 */
export async function scanLocalSkills(cwd: string = process.cwd()): Promise<LocalSkillEntry[]> {
  const localSkillsDir = path.join(cwd, LOCAL_SKILLS_DIR);

  // If skills.local/ does not exist, return empty array
  try {
    await fs.promises.access(localSkillsDir);
  } catch {
    return [];
  }

  let dirents: fs.Dirent[];
  try {
    dirents = await fs.promises.readdir(localSkillsDir, { withFileTypes: true });
  } catch (err) {
    process.stderr.write(
      `Warning: could not read ${LOCAL_SKILLS_DIR}/: ${(err as Error).message}\n`,
    );
    return [];
  }

  async function processEntry(dirent: fs.Dirent): Promise<LocalSkillEntry | null> {
    const entryPath = path.join(localSkillsDir, dirent.name);

    // dirent from readdir({ withFileTypes: true }) already exposes isSymbolicLink()
    // but on some filesystems the dirent type may be DT_UNKNOWN; fall back to lstat only then.
    let isSymlink = dirent.isSymbolicLink();
    let isDir = dirent.isDirectory();

    if (!isSymlink && !isDir && !dirent.isFile()) {
      // DT_UNKNOWN — fall back to lstat
      try {
        const stat = await fs.promises.lstat(entryPath);
        isSymlink = stat.isSymbolicLink();
        isDir = stat.isDirectory();
      } catch (err) {
        process.stderr.write(
          `Warning: local skill "${dirent.name}" skipped — could not stat: ${(err as Error).message}\n`,
        );
        return null;
      }
    }

    // Skip symlinks with warning (FR-016)
    if (isSymlink) {
      process.stderr.write(
        `Warning: local skill "${dirent.name}" skipped — symlinks are not supported in ${LOCAL_SKILLS_DIR}/\n`,
      );
      return null;
    }

    // Skip non-directories silently (FR-016a covers files)
    if (!isDir) {
      return null;
    }

    // Parse SKILL.md frontmatter
    let manifest: SkillManifest;
    try {
      manifest = await readSkillManifest(entryPath);
    } catch (err) {
      process.stderr.write(
        `Warning: local skill "${dirent.name}" skipped — could not read SKILL.md: ${(err as Error).message}\n`,
      );
      return null;
    }

    // Validate required fields
    if (!manifest.name || typeof manifest.name !== "string") {
      process.stderr.write(
        `Warning: local skill "${dirent.name}" skipped — SKILL.md missing required field: name\n`,
      );
      return null;
    }
    if (!manifest.version || typeof manifest.version !== "string") {
      process.stderr.write(
        `Warning: local skill "${dirent.name}" skipped — SKILL.md missing required field: version\n`,
      );
      return null;
    }

    // Validate semver version
    if (!isValidSemver(manifest.version)) {
      process.stderr.write(
        `Warning: local skill "${dirent.name}" skipped — SKILL.md version "${manifest.version}" is not valid semver\n`,
      );
      return null;
    }

    return {
      dirName: dirent.name,
      manifest,
      localPath: path.join(LOCAL_SKILLS_DIR, dirent.name),
    };
  }

  const settled = await Promise.all(dirents.map(processEntry));
  return settled.filter((e): e is LocalSkillEntry => e !== null);
}
