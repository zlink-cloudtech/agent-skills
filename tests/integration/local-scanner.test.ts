import path from "node:path";
import fs from "node:fs";
import os from "node:os";
import { describe, it, expect, vi } from "vitest";
import { LOCAL_SKILLS_FIXTURE_DIR, createLocalSkillsDir } from "../helpers/localSkillFixture.js";
import { useTempDir } from "../helpers/fixtures.js";

async function captureStderr<T>(fn: () => Promise<T>): Promise<{ result: T; messages: string[] }> {
  const messages: string[] = [];
  const origStderr = process.stderr.write.bind(process.stderr);
  const spy = vi
    .spyOn(process.stderr, "write")
    .mockImplementation((...args: Parameters<typeof origStderr>) => {
      messages.push(String(args[0]));
      return origStderr(...args);
    });

  try {
    const result = await fn();
    return { result, messages };
  } finally {
    spy.mockRestore();
  }
}

async function writeLocalSkillManifest(baseDir: string, dirName: string): Promise<void> {
  const skillDir = path.join(baseDir, dirName);
  await fs.promises.mkdir(skillDir, { recursive: true });
  await fs.promises.writeFile(
    path.join(skillDir, "SKILL.md"),
    [
      "---",
      `name: ${dirName}`,
      `description: ${dirName} fixture`,
      "license: MIT",
      "metadata:",
      "  organization: test",
      "  author: test",
      '  version: "1.0.0"',
      '  tags: ["local"]',
      "---",
      "",
      `# ${dirName}`,
      "",
    ].join("\n"),
  );
}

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
        path.join(LOCAL_SKILLS_FIXTURE_DIR, "my-tool", "SKILL.md"),
        path.join(localSkillsDir, "my-tool", "SKILL.md"),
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
    const localSkillsDir = path.join(tmpDir, "skills.local");
    await Promise.all([
      writeLocalSkillManifest(localSkillsDir, "my-tool"),
      writeLocalSkillManifest(localSkillsDir, "another-skill"),
    ]);
    const results = await scanLocalSkills(tmpDir);
    expect(results).toHaveLength(2);
    const names = results.map((e) => e.dirName).sort();
    expect(names).toEqual(["another-skill", "my-tool"]);
  });

  it("T006-organization-field: accepts plain name plus organization", async () => {
    const { scanLocalSkills } = await import("../../cli/src/lib/local-scanner.js");
    const tmpDir = getPath();
    const localSkillsDir = path.join(tmpDir, "skills.local");
    await fs.promises.mkdir(path.join(localSkillsDir, "named-skill"), { recursive: true });
    await fs.promises.writeFile(
      path.join(localSkillsDir, "named-skill", "SKILL.md"),
      [
        "---",
        "name: named-skill",
        "description: Local parser test fixture",
        "license: MIT",
        "metadata:",
        "  organization: anthropics",
        "  author: fixture-author",
        '  version: "1.0.0"',
        '  tags: ["local"]',
        "---",
        "",
        "# Named Skill",
        "",
      ].join("\n"),
    );

    const [entry] = await scanLocalSkills(tmpDir);
    expect(entry.manifest.name).toBe("named-skill");
    expect(entry.manifest.organization).toBe("anthropics");
  });

  it("T006-missing-dir: returns empty array when skills.local/ does not exist", async () => {
    const { scanLocalSkills } = await import("../../cli/src/lib/local-scanner.js");
    const tmpDir = getPath();
    // No skills.local/ directory created
    const results = await scanLocalSkills(tmpDir);
    expect(results).toHaveLength(0);
  });

  it("T006-missing-manifest: skips entry without SKILL.md and emits stderr warning", async () => {
    const { scanLocalSkills } = await import("../../cli/src/lib/local-scanner.js");
    const tmpDir = getPath();
    const localSkillsDir = path.join(tmpDir, "skills.local");
    await fs.promises.mkdir(path.join(localSkillsDir, "no-manifest"), { recursive: true });
    // no SKILL.md

    const { result: results, messages } = await captureStderr(() => scanLocalSkills(tmpDir));
    expect(results).toHaveLength(0);
    expect(messages.some((m) => m.includes("no-manifest"))).toBe(true);
  });

  it("T006-malformed-frontmatter: skips entry with malformed YAML frontmatter and emits stderr warning", async () => {
    const { scanLocalSkills } = await import("../../cli/src/lib/local-scanner.js");
    const tmpDir = getPath();
    const localSkillsDir = path.join(tmpDir, "skills.local");
    await fs.promises.mkdir(path.join(localSkillsDir, "bad-frontmatter"), { recursive: true });
    await fs.promises.writeFile(
      path.join(localSkillsDir, "bad-frontmatter", "SKILL.md"),
      [
        "---",
        "name: bad-frontmatter",
        'description: "oops',
        'version: "1.0.0"',
        "author: fixture-author",
        "license: MIT",
        "---",
      ].join("\n"),
    );

    const { result: results, messages } = await captureStderr(() => scanLocalSkills(tmpDir));
    expect(results).toHaveLength(0);
    expect(messages.some((m) => m.includes("bad-frontmatter"))).toBe(true);
  });

  it("T006-invalid-semver: skips entry with non-semver version and emits warning", async () => {
    const { scanLocalSkills } = await import("../../cli/src/lib/local-scanner.js");
    const tmpDir = getPath();
    const localSkillsDir = path.join(tmpDir, "skills.local");
    await fs.promises.mkdir(path.join(localSkillsDir, "bad-version"), { recursive: true });
    await fs.promises.writeFile(
      path.join(localSkillsDir, "bad-version", "SKILL.md"),
      [
        "---",
        "name: bad-version",
        "description: Invalid semver fixture",
        "license: MIT",
        "metadata:",
        "  author: fixture-author",
        '  version: "not-semver"',
        "---",
      ].join("\n"),
    );

    const { result: results, messages } = await captureStderr(() => scanLocalSkills(tmpDir));
    expect(results).toHaveLength(0);
    expect(messages.some((m) => m.includes("bad-version"))).toBe(true);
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
      path.join(realTarget, "SKILL.md"),
      [
        "---",
        "name: real-skill",
        "description: Valid symlink target fixture",
        "license: MIT",
        "metadata:",
        "  author: fixture-author",
        '  version: "1.0.0"',
        "---",
      ].join("\n"),
    );

    // Create symlink inside skills.local/ pointing to real dir
    const symlinkPath = path.join(localSkillsDir, "symlinked-skill");
    await fs.promises.symlink(realTarget, symlinkPath);

    const { result: results, messages } = await captureStderr(() => scanLocalSkills(tmpDir));
    expect(results).toHaveLength(0);
    expect(
      messages.some(
        (m) => m.includes("symlinked-skill") && m.includes("symlinks are not supported"),
      ),
    ).toBe(true);
  });

  it("T006-symlink-file-skip: skips symlinked file entries (FR-016a)", async () => {
    const { scanLocalSkills } = await import("../../cli/src/lib/local-scanner.js");
    const tmpDir = getPath();
    const localSkillsDir = path.join(tmpDir, "skills.local");
    await fs.promises.mkdir(localSkillsDir, { recursive: true });

    const sourceFile = path.join(tmpDir, "source-skill-file.txt");
    await fs.promises.writeFile(sourceFile, "content");
    await fs.promises.symlink(sourceFile, path.join(localSkillsDir, "a-file.txt"));

    const results = await scanLocalSkills(tmpDir);
    expect(results).toHaveLength(0);
  });

  it("T006-permission-error: handles permission error gracefully (FR-011)", async () => {
    if (process.platform === "win32") {
      return;
    }
    if (typeof process.getuid === "function" && process.getuid() === 0) {
      return;
    }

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
      const { result: results, messages } = await captureStderr(() => scanLocalSkills(tmpDir));
      // Should still return the valid skill
      expect(results.some((e) => e.dirName === "my-tool")).toBe(true);
      // Warning about restricted dir
      expect(messages.some((m) => m.includes("restricted"))).toBe(true);
    } finally {
      // Restore permissions so cleanup can proceed
      await fs.promises.chmod(restrictedDir, 0o755).catch(() => {});
    }
  });

  it("T006-perf: scans 50 dirs within 5000ms (SC-003)", async () => {
    if (process.env.SKIP_PERF_TESTS) {
      return;
    }
    const { scanLocalSkills } = await import("../../cli/src/lib/local-scanner.js");
    const tmpDir = getPath();
    const localSkillsDir = path.join(tmpDir, "skills.local");

    // Create 50 valid skills in parallel to avoid sequential I/O delay
    await Promise.all(
      Array.from({ length: 50 }, async (_, i) => {
        await writeLocalSkillManifest(localSkillsDir, `perf-skill-${i}`);
      }),
    );

    const start = performance.now();
    const results = await scanLocalSkills(tmpDir);
    const elapsed = performance.now() - start;

    expect(results).toHaveLength(50);
    expect(elapsed).toBeLessThan(5000);
  }, 6000);
});
