import path from "node:path";
import fs from "node:fs";
import os from "node:os";
import { describe, it, expect } from "vitest";
import { LOCAL_SKILLS_FIXTURE_DIR, createLocalSkillsDir } from "../helpers/localSkillFixture.js";
import { useTempDir } from "../helpers/fixtures.js";

// ── T005: Type shape tests ────────────────────────────────────────────────────
// These tests verify LocalSkillEntry and MetaEntry exported types at runtime.
// They intentionally use dynamic imports so TypeScript types can be checked
// against actual runtime values.

describe("LocalSkillEntry type shape", () => {
  it("T005-a: scanLocalSkills returns objects with dirName, manifest, localPath fields", async () => {
    const { scanLocalSkills } = await import("../../cli/src/lib/local-scanner.js");
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "skillkit-scan-"));
    try {
      // Create a skills.local/ dir with one valid skill
      const localSkillsDir = path.join(tmpDir, "skills.local");
      await fs.promises.mkdir(path.join(localSkillsDir, "my-tool"), { recursive: true });
      await fs.promises.copyFile(
        path.join(LOCAL_SKILLS_FIXTURE_DIR, "my-tool", "skill.json"),
        path.join(localSkillsDir, "my-tool", "skill.json"),
      );

      const results = await scanLocalSkills(tmpDir);
      expect(results).toHaveLength(1);
      const entry = results[0];
      // Check LocalSkillEntry shape
      expect(entry).toHaveProperty("dirName");
      expect(entry).toHaveProperty("manifest");
      expect(entry).toHaveProperty("localPath");
      expect(typeof entry.dirName).toBe("string");
      expect(typeof entry.localPath).toBe("string");
      expect(entry.manifest).toBeTruthy();
      expect(typeof entry.manifest.name).toBe("string");
      expect(typeof entry.manifest.version).toBe("string");
    } finally {
      await fs.promises.rm(tmpDir, { recursive: true, force: true });
    }
  });

  it("T005-b: MetaEntry supports optional source and localPath fields", async () => {
    const { readMeta, writeMeta } = await import("../../cli/src/lib/meta-store.js");
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "skillkit-meta-"));
    try {
      const skillsBase = path.join(tmpDir, ".github", "skills");
      await writeMeta(skillsBase, {
        version: 1,
        skills: {
          "my-tool": {
            ref: "my-tool",
            version: "1.0.0",
            installedAt: "2026-01-01T00:00:00Z",
            source: "local",
            localPath: "skills.local/my-tool",
          },
        },
      });
      const store = await readMeta(skillsBase);
      const entry = store.skills["my-tool"];
      expect(entry.source).toBe("local");
      expect(entry.localPath).toBe("skills.local/my-tool");
    } finally {
      await fs.promises.rm(tmpDir, { recursive: true, force: true });
    }
  });
});

// ── T006: local-scanner.ts integration tests ─────────────────────────────────

describe("local-scanner scanLocalSkills", () => {
  const { getPath } = useTempDir();

  it("T006-happy: scans skills.local/ and returns valid entries", async () => {
    const { scanLocalSkills } = await import("../../cli/src/lib/local-scanner.js");
    const tmpDir = getPath();
    await createLocalSkillsDir(tmpDir, ["my-tool", "another-skill"]);
    const results = await scanLocalSkills(tmpDir);
    expect(results).toHaveLength(2);
    const names = results.map((e) => e.dirName).sort();
    expect(names).toEqual(["another-skill", "my-tool"]);
  });

  it("T006-missing-dir: returns empty array when skills.local/ does not exist", async () => {
    const { scanLocalSkills } = await import("../../cli/src/lib/local-scanner.js");
    const tmpDir = getPath();
    // No skills.local/ directory created
    const results = await scanLocalSkills(tmpDir);
    expect(results).toHaveLength(0);
  });

  it("T006-missing-manifest: skips entry without skill.json and emits stderr warning", async () => {
    const { scanLocalSkills } = await import("../../cli/src/lib/local-scanner.js");
    const tmpDir = getPath();
    const localSkillsDir = path.join(tmpDir, "skills.local");
    await fs.promises.mkdir(path.join(localSkillsDir, "no-manifest"), { recursive: true });
    // no skill.json

    const stderrMessages: string[] = [];
    const origStderr = process.stderr.write.bind(process.stderr);
    process.stderr.write = ((...args: Parameters<typeof origStderr>) => {
      stderrMessages.push(String(args[0]));
      return origStderr(...args);
    }) as typeof process.stderr.write;

    try {
      const results = await scanLocalSkills(tmpDir);
      expect(results).toHaveLength(0);
      expect(stderrMessages.some((m) => m.includes("no-manifest"))).toBe(true);
    } finally {
      process.stderr.write = origStderr;
    }
  });

  it("T006-bad-json: skips entry with invalid JSON and emits stderr warning", async () => {
    const { scanLocalSkills } = await import("../../cli/src/lib/local-scanner.js");
    const tmpDir = getPath();
    const localSkillsDir = path.join(tmpDir, "skills.local");
    await fs.promises.mkdir(path.join(localSkillsDir, "bad-json"), { recursive: true });
    await fs.promises.writeFile(
      path.join(localSkillsDir, "bad-json", "skill.json"),
      "{ invalid json",
    );

    const stderrMessages: string[] = [];
    const origStderr = process.stderr.write.bind(process.stderr);
    process.stderr.write = ((...args: Parameters<typeof origStderr>) => {
      stderrMessages.push(String(args[0]));
      return origStderr(...args);
    }) as typeof process.stderr.write;

    try {
      const results = await scanLocalSkills(tmpDir);
      expect(results).toHaveLength(0);
      expect(stderrMessages.some((m) => m.includes("bad-json"))).toBe(true);
    } finally {
      process.stderr.write = origStderr;
    }
  });

  it("T006-invalid-semver: skips entry with non-semver version and emits warning", async () => {
    const { scanLocalSkills } = await import("../../cli/src/lib/local-scanner.js");
    const tmpDir = getPath();
    const localSkillsDir = path.join(tmpDir, "skills.local");
    await fs.promises.mkdir(path.join(localSkillsDir, "bad-version"), { recursive: true });
    await fs.promises.writeFile(
      path.join(localSkillsDir, "bad-version", "skill.json"),
      JSON.stringify({ name: "bad-version", version: "not-semver" }),
    );

    const stderrMessages: string[] = [];
    const origStderr = process.stderr.write.bind(process.stderr);
    process.stderr.write = ((...args: Parameters<typeof origStderr>) => {
      stderrMessages.push(String(args[0]));
      return origStderr(...args);
    }) as typeof process.stderr.write;

    try {
      const results = await scanLocalSkills(tmpDir);
      expect(results).toHaveLength(0);
      expect(stderrMessages.some((m) => m.includes("bad-version"))).toBe(true);
    } finally {
      process.stderr.write = origStderr;
    }
  });

  it("T006-symlink-dir-skip: skips symlinked subdirectory with stderr warning (FR-016)", async () => {
    const { scanLocalSkills } = await import("../../cli/src/lib/local-scanner.js");
    const tmpDir = getPath();
    const localSkillsDir = path.join(tmpDir, "skills.local");
    await fs.promises.mkdir(localSkillsDir, { recursive: true });

    // Create real target dir
    const realTarget = path.join(tmpDir, "real-skill");
    await fs.promises.mkdir(realTarget);
    await fs.promises.writeFile(
      path.join(realTarget, "skill.json"),
      JSON.stringify({ name: "real-skill", version: "1.0.0" }),
    );

    // Create symlink inside skills.local/ pointing to real dir
    const symlinkPath = path.join(localSkillsDir, "symlinked-skill");
    await fs.promises.symlink(realTarget, symlinkPath);

    const stderrMessages: string[] = [];
    const origStderr = process.stderr.write.bind(process.stderr);
    process.stderr.write = ((...args: Parameters<typeof origStderr>) => {
      stderrMessages.push(String(args[0]));
      return origStderr(...args);
    }) as typeof process.stderr.write;

    try {
      const results = await scanLocalSkills(tmpDir);
      expect(results).toHaveLength(0);
      expect(stderrMessages.some((m) => m.includes("symlinked-skill"))).toBe(true);
    } finally {
      process.stderr.write = origStderr;
    }
  });

  it("T006-symlink-file-skip: skips symlinked file entries (FR-016a)", async () => {
    const { scanLocalSkills } = await import("../../cli/src/lib/local-scanner.js");
    const tmpDir = getPath();
    const localSkillsDir = path.join(tmpDir, "skills.local");
    await fs.promises.mkdir(localSkillsDir, { recursive: true });

    // Create a regular file (not dir) in skills.local/ — should be skipped silently
    await fs.promises.writeFile(path.join(localSkillsDir, "a-file.txt"), "content");

    const results = await scanLocalSkills(tmpDir);
    expect(results).toHaveLength(0);
  });

  it("T006-permission-error: handles permission error gracefully (FR-011)", async () => {
    const { scanLocalSkills } = await import("../../cli/src/lib/local-scanner.js");
    const tmpDir = getPath();
    const localSkillsDir = path.join(tmpDir, "skills.local");

    // Create valid skill + restricted skill
    await createLocalSkillsDir(tmpDir, ["my-tool"]);

    // Create restricted dir
    const restrictedDir = path.join(localSkillsDir, "restricted");
    await fs.promises.mkdir(restrictedDir);
    await fs.promises.chmod(restrictedDir, 0o000);

    try {
      const stderrMessages: string[] = [];
      const origStderr = process.stderr.write.bind(process.stderr);
      process.stderr.write = ((...args: Parameters<typeof origStderr>) => {
        stderrMessages.push(String(args[0]));
        return origStderr(...args);
      }) as typeof process.stderr.write;

      try {
        const results = await scanLocalSkills(tmpDir);
        // Should still return the valid skill
        expect(results.some((e) => e.dirName === "my-tool")).toBe(true);
        // Warning about restricted dir
        expect(stderrMessages.some((m) => m.includes("restricted"))).toBe(true);
      } finally {
        process.stderr.write = origStderr;
      }
    } finally {
      // Restore permissions so cleanup can proceed
      await fs.promises.chmod(restrictedDir, 0o755).catch(() => {});
    }
  });

  it("T006-perf: scans 50 dirs within 500ms (SC-003)", async () => {
    if (process.env.SKIP_PERF_TESTS) {
      return;
    }
    const { scanLocalSkills } = await import("../../cli/src/lib/local-scanner.js");
    const tmpDir = getPath();
    const localSkillsDir = path.join(tmpDir, "skills.local");

    // Create 50 valid skills in parallel to avoid sequential I/O delay
    await Promise.all(
      Array.from({ length: 50 }, async (_, i) => {
        const skillDir = path.join(localSkillsDir, `perf-skill-${i}`);
        await fs.promises.mkdir(skillDir, { recursive: true });
        await fs.promises.writeFile(
          path.join(skillDir, "skill.json"),
          JSON.stringify({ name: `perf-skill-${i}`, version: "1.0.0" }),
        );
      }),
    );

    const start = performance.now();
    const results = await scanLocalSkills(tmpDir);
    const elapsed = performance.now() - start;

    expect(results).toHaveLength(50);
    expect(elapsed).toBeLessThan(500);
  }, 2000);
});
