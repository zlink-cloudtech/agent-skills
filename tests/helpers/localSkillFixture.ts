import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach } from "vitest";

const __dirname = path.dirname(fileURLToPath(import.meta.url));

export const LOCAL_SKILLS_FIXTURE_DIR = path.resolve(__dirname, "../fixtures/local-skills");

export const LOCAL_SKILL_MY_TOOL_DIR = path.join(LOCAL_SKILLS_FIXTURE_DIR, "my-tool");
export const LOCAL_SKILL_ANOTHER_DIR = path.join(LOCAL_SKILLS_FIXTURE_DIR, "another-skill");
export const LOCAL_SKILL_DRAFT_DIR = path.join(LOCAL_SKILLS_FIXTURE_DIR, "draft-skill");
export const LOCAL_SKILL_BAD_DIR = path.join(LOCAL_SKILLS_FIXTURE_DIR, "bad-skill");

/**
 * Creates a temporary `skills.local/` directory for integration tests,
 * populated from the given fixture subdirectories (by directory name).
 *
 * Returns a path to the `skills.local/` directory inside `tmpDir`.
 *
 * Usage:
 *   const { getPath } = useTempDir();
 *   const localDir = await createLocalSkillsDir(getPath(), ["my-tool"]);
 */
export async function createLocalSkillsDir(tmpDir: string, skillNames: string[]): Promise<string> {
  const localSkillsDir = path.join(tmpDir, "skills.local");
  await fs.promises.mkdir(localSkillsDir, { recursive: true });

  for (const name of skillNames) {
    const srcDir = path.join(LOCAL_SKILLS_FIXTURE_DIR, name);
    const destDir = path.join(localSkillsDir, name);
    await copyDir(srcDir, destDir);
  }

  return localSkillsDir;
}

/** Recursively copy a directory. */
async function copyDir(src: string, dest: string): Promise<void> {
  await fs.promises.mkdir(dest, { recursive: true });
  const entries = await fs.promises.readdir(src, { withFileTypes: true });
  for (const entry of entries) {
    const srcPath = path.join(src, entry.name);
    const destPath = path.join(dest, entry.name);
    if (entry.isDirectory()) {
      await copyDir(srcPath, destPath);
    } else {
      await fs.promises.copyFile(srcPath, destPath);
    }
  }
}

/**
 * Hook: creates a temporary project directory that auto-cleans after each test.
 * The directory includes a `skills.local/` subdirectory.
 *
 * Returns:
 * - `getProjectDir()` — root dir (contains `skills.local/`)
 * - `getSkillsLocalDir()` — absolute path to `skills.local/` within the project
 */
export function useLocalSkillsDir(_skillNames: string[]): {
  getProjectDir: () => string;
  getSkillsLocalDir: () => string;
} {
  let projectDir = "";
  let skillsLocalDir = "";
  const dirsToClean: string[] = [];

  afterEach(async () => {
    const dirs = dirsToClean.splice(0);
    await Promise.all(
      dirs.map((d) => fs.promises.rm(d, { recursive: true, force: true }).catch(() => {})),
    );
    projectDir = "";
    skillsLocalDir = "";
  });

  return {
    getProjectDir: () => {
      if (!projectDir) {
        throw new Error("getProjectDir() called before test setup — did you call setupDir()?");
      }
      return projectDir;
    },
    getSkillsLocalDir: () => {
      if (!skillsLocalDir) {
        throw new Error("getSkillsLocalDir() called before test setup — did you call setupDir()?");
      }
      return skillsLocalDir;
    },
  };
}
