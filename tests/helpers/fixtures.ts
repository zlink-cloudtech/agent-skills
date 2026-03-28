import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach } from "vitest";

const __dirname = path.dirname(fileURLToPath(import.meta.url));

export const MOCK_SKILL_DIR = path.resolve(__dirname, "../fixtures/mock-skill");

/** Provides a temp directory that is cleaned up after each test. */
export function useTempDir(): { getPath: () => string } {
  const dirsToClean: string[] = [];

  afterEach(async () => {
    const dirs = dirsToClean.splice(0);
    await Promise.all(
      dirs.map((d) => fs.promises.rm(d, { recursive: true, force: true }).catch(() => {})),
    );
  });

  return {
    getPath: () => {
      // Create a fresh unique directory each time this is called.
      // Using mkdtempSync avoids async hook-ordering issues where
      // useTempDir's beforeEach would run after the test's own beforeEach.
      const d = fs.mkdtempSync(path.join(os.tmpdir(), "skillkit-"));
      dirsToClean.push(d);
      return d;
    },
  };
}
