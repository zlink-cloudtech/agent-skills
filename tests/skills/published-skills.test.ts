import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { readSkillManifest } from "../../cli/src/lib/skill-frontmatter.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const SKILLS_ROOT = path.resolve(__dirname, "../../skills");

function getPublishedSkillDirs(): string[] {
  const namespaces = fs.readdirSync(SKILLS_ROOT, { withFileTypes: true });

  return namespaces.flatMap((namespace) => {
    if (!namespace.isDirectory()) {
      return [];
    }

    const namespaceDir = path.join(SKILLS_ROOT, namespace.name);
    return fs
      .readdirSync(namespaceDir, { withFileTypes: true })
      .filter((entry) => entry.isDirectory())
      .map((entry) => path.join(namespaceDir, entry.name));
  });
}

describe("published skills", () => {
  it("parse from SKILL.md without legacy skill.json files", async () => {
    const skillDirs = getPublishedSkillDirs();

    expect(skillDirs.length).toBeGreaterThan(0);

    for (const skillDir of skillDirs) {
      await expect(readSkillManifest(skillDir)).resolves.toMatchObject({
        name: expect.any(String),
        description: expect.any(String),
        license: expect.any(String),
      });

      expect(fs.existsSync(path.join(skillDir, "skill.json"))).toBe(false);
    }
  });
});