import path from "node:path";
import fs from "node:fs";
import { describe, it, expect, beforeEach, afterEach } from "vitest";
import { startMockServer } from "../helpers/mock-server.js";
import { useTempDir, MOCK_SKILL_DIR } from "../helpers/fixtures.js";
import { StorageService } from "../../backend/src/services/storage.js";
import { packSkill } from "../../cli/src/lib/packager.js";
import { readSkillManifest } from "../../cli/src/lib/skill-frontmatter.js";
import type { SkillManifest } from "../../backend/src/types/skill.js";
import type { SkillSummary, SkillVersion } from "../../backend/src/types/skill.js";

/**
 * Download count — tracks how many times each skill version is downloaded.
 */
describe("download count", () => {
  const { getPath } = useTempDir();

  let server: { baseUrl: string; close: () => Promise<void> };
  let envBackup: NodeJS.ProcessEnv;
  let storageDir: string;

  beforeEach(async () => {
    envBackup = { ...process.env };

    const tmpDir = getPath();
    storageDir = path.join(tmpDir, "storage");

    const tarball = await packSkill(MOCK_SKILL_DIR);
    const storage = new StorageService(storageDir);
    const rawManifest: SkillManifest = await readSkillManifest(MOCK_SKILL_DIR);
    await storage.saveSkill({ ...rawManifest, version: "1.0.0" }, tarball);
    await storage.saveSkill({ ...rawManifest, version: "2.0.0" }, tarball);

    process.env.STORAGE_DIR = storageDir;
    process.env.REGISTRY_TOKEN="***";
    server = await startMockServer();
  });

  afterEach(async () => {
    await server?.close();
    for (const key of Object.keys(process.env)) {
      if (!(key in envBackup)) delete process.env[key];
    }
    Object.assign(process.env, envBackup);
  });

  it("initial download count is 0 for a newly published skill", async () => {
    const res = await fetch(`${server.baseUrl}/skills/anthropics/mock-skill/1.0.0`);
    expect(res.ok).toBe(true);
    const meta = (await res.json()) as { downloads: number };
    expect(meta.downloads).toBe(0);
  });

  it("download count increments after each download", async () => {
    // Download 1.0.0 twice
    await fetch(`${server.baseUrl}/skills/anthropics/mock-skill/1.0.0/download`);
    await fetch(`${server.baseUrl}/skills/anthropics/mock-skill/1.0.0/download`);

    const res = await fetch(`${server.baseUrl}/skills/anthropics/mock-skill/1.0.0`);
    const meta = (await res.json()) as { downloads: number };
    expect(meta.downloads).toBe(2);
  });

  it("download count is per-version and independent", async () => {
    await fetch(`${server.baseUrl}/skills/anthropics/mock-skill/1.0.0/download`);
    await fetch(`${server.baseUrl}/skills/anthropics/mock-skill/2.0.0/download`);
    await fetch(`${server.baseUrl}/skills/anthropics/mock-skill/2.0.0/download`);

    const res1 = await fetch(`${server.baseUrl}/skills/anthropics/mock-skill/1.0.0`);
    const meta1 = (await res1.json()) as { downloads: number };
    expect(meta1.downloads).toBe(1);

    const res2 = await fetch(`${server.baseUrl}/skills/anthropics/mock-skill/2.0.0`);
    const meta2 = (await res2.json()) as { downloads: number };
    expect(meta2.downloads).toBe(2);
  });

  it("listVersions includes per-version download counts", async () => {
    await fetch(`${server.baseUrl}/skills/anthropics/mock-skill/1.0.0/download`);
    await fetch(`${server.baseUrl}/skills/anthropics/mock-skill/1.0.0/download`);
    await fetch(`${server.baseUrl}/skills/anthropics/mock-skill/1.0.0/download`);

    const res = await fetch(`${server.baseUrl}/skills/anthropics/mock-skill`);
    const body = (await res.json()) as { versions: SkillVersion[] };
    const v1 = body.versions.find((v) => v.version === "1.0.0");
    const v2 = body.versions.find((v) => v.version === "2.0.0");
    expect(v1?.downloads).toBe(3);
    expect(v2?.downloads).toBe(0);
  });

  it("listSkills includes total download count across all versions", async () => {
    await fetch(`${server.baseUrl}/skills/anthropics/mock-skill/1.0.0/download`);
    await fetch(`${server.baseUrl}/skills/anthropics/mock-skill/2.0.0/download`);

    const res = await fetch(`${server.baseUrl}/skills`);
    const skills = (await res.json()) as SkillSummary[];
    const skill = skills.find((s) => s.name === "anthropics/mock-skill");
    expect(skill?.downloads).toBe(2);
  });
});
