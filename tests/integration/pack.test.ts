import path from "node:path";
import fs from "node:fs";
import { spawnSync } from "node:child_process";
import { describe, it, expect } from "vitest";
import { useTempDir, MOCK_SKILL_DIR } from "../helpers/fixtures.js";

const REPO_ROOT = path.resolve(import.meta.dirname, "../..");
const TSX_BIN = path.join(REPO_ROOT, "node_modules", ".bin", "tsx");
const CLI_ENTRY = path.join(REPO_ROOT, "cli", "src", "index.ts");

describe("skillkit pack", () => {
  const { getPath } = useTempDir();

  // Spawning the CLI through tsx has a cold-start cost that varies widely across
  // machines and container filesystems, so this case gets its own budget instead
  // of the 15s suite default.
  it("creates a .skill package by default", async () => {
    const tmpDir = getPath();
    const skillDir = path.join(tmpDir, "pack-fixture");
    await fs.promises.cp(MOCK_SKILL_DIR, skillDir, { recursive: true });

    const result = spawnSync(TSX_BIN, [CLI_ENTRY, "pack", skillDir], {
      cwd: tmpDir,
      encoding: "utf8",
      timeout: 60_000,
    });

    expect(result.status).toBe(0);
    const files = await fs.promises.readdir(tmpDir);
    expect(files.some((file) => file.endsWith(".skill"))).toBe(true);
  }, 60_000);
});
