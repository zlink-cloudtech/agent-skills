import path from "node:path";
import fs from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, it, expect, beforeAll } from "vitest";
import yaml from "js-yaml";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const SKILL_DIR = path.resolve(__dirname, "../../skills/anthropics/skill-creator");
const SKILL_MD_PATH = path.join(SKILL_DIR, "SKILL.md");

interface Frontmatter {
  name?: unknown;
  description?: unknown;
  license?: unknown;
  [key: string]: unknown;
}

function parseSkillMd(content: string): { frontmatter: Frontmatter; body: string } {
  const match = content.match(/^---\n([\s\S]*?)\n---\n([\s\S]*)$/);
  if (!match) throw new Error("SKILL.md has no valid YAML frontmatter block");
  return {
    frontmatter: yaml.load(match[1]) as Frontmatter,
    body: match[2],
  };
}

// ---------------------------------------------------------------------------
// Structure
// ---------------------------------------------------------------------------
describe("skill-creator: structure", () => {
  it("SKILL.md exists", () => {
    expect(fs.existsSync(SKILL_MD_PATH)).toBe(true);
  });

  it("skill.json exists", () => {
    expect(fs.existsSync(path.join(SKILL_DIR, "skill.json"))).toBe(true);
  });

  it("skill.json has valid semver version", () => {
    const raw = fs.readFileSync(path.join(SKILL_DIR, "skill.json"), "utf8");
    const json = JSON.parse(raw) as Record<string, unknown>;
    expect(json.version).toMatch(/^\d+\.\d+\.\d+$/);
  });

  it("no extraneous doc files in skill root (README, CHANGELOG, etc.)", () => {
    const FORBIDDEN = ["README.md", "CHANGELOG.md", "INSTALLATION_GUIDE.md", "QUICK_REFERENCE.md"];
    const files = fs.readdirSync(SKILL_DIR);
    const found = files.filter((f) => FORBIDDEN.includes(f));
    expect(found).toEqual([]);
  });
});

// ---------------------------------------------------------------------------
// Frontmatter
// ---------------------------------------------------------------------------
describe("skill-creator: frontmatter", () => {
  let frontmatter: Frontmatter;

  beforeAll(() => {
    const content = fs.readFileSync(SKILL_MD_PATH, "utf8");
    ({ frontmatter } = parseSkillMd(content));
  });

  it("has 'name' field", () => {
    expect(typeof frontmatter.name).toBe("string");
    expect((frontmatter.name as string).trim()).toBeTruthy();
  });

  it("'name' is hyphen-case (lowercase, digits, hyphens only)", () => {
    expect(frontmatter.name).toMatch(/^[a-z0-9][a-z0-9-]*[a-z0-9]$|^[a-z0-9]$/);
  });

  it("has 'description' field", () => {
    expect(typeof frontmatter.description).toBe("string");
    expect((frontmatter.description as string).trim()).toBeTruthy();
  });

  it("description is under 1024 characters", () => {
    expect((frontmatter.description as string).length).toBeLessThanOrEqual(1024);
  });

  it("description does not summarize workflow (no step-by-step wording)", () => {
    // Descriptions that summarize workflow cause agents to skip reading SKILL.md body.
    // See references/writing-guide.md — description must list triggers only.
    const desc = (frontmatter.description as string).toLowerCase();
    expect(desc).not.toMatch(/\bstep [0-9]\b/);
    expect(desc).not.toMatch(/dispatches subagent/);
    expect(desc).not.toMatch(/then (packages|validates|creates)/);
  });

  it("only contains allowed frontmatter keys", () => {
    const ALLOWED = new Set(["name", "description", "license", "allowed-tools", "metadata"]);
    const unexpected = Object.keys(frontmatter).filter((k) => !ALLOWED.has(k));
    expect(unexpected).toEqual([]);
  });
});

// ---------------------------------------------------------------------------
// Body
// ---------------------------------------------------------------------------
describe("skill-creator: body", () => {
  let body: string;

  beforeAll(() => {
    const content = fs.readFileSync(SKILL_MD_PATH, "utf8");
    ({ body } = parseSkillMd(content));
  });

  it("body is under 500 lines", () => {
    const lines = body.split("\n").length;
    expect(lines).toBeLessThan(500);
  });

  it("body references each expected reference file", () => {
    // Ensures no reference file was added without a SKILL.md pointer,
    // and no SKILL.md pointer points to a non-existent file.
    const EXPECTED_REFERENCES = [
      "references/workflows.md",
      "references/output-patterns.md",
      "references/bulletproofing.md",
      "references/token-efficiency.md",
      "references/testing-skills.md",
      "references/testing-example.md",
      "references/progressive-disclosure.md",
      "references/writing-guide.md",
    ];
    for (const ref of EXPECTED_REFERENCES) {
      expect(body, `SKILL.md should reference ${ref}`).toContain(ref);
    }
  });
});

// ---------------------------------------------------------------------------
// Reference integrity — all markdown link targets must exist on disk
// ---------------------------------------------------------------------------
describe("skill-creator: reference integrity", () => {
  it("all relative markdown links in SKILL.md resolve to existing files", () => {
    const content = fs.readFileSync(SKILL_MD_PATH, "utf8");

    // Match [label](target) where target is not an absolute URL and not an anchor
    const links = [...content.matchAll(/\[[^\]]*\]\(([^)]+)\)/g)]
      .map((m) => m[1])
      .filter((l) => !l.startsWith("http") && !l.startsWith("#"));

    const missing: string[] = [];
    for (const link of links) {
      const target = path.join(SKILL_DIR, link);
      if (!fs.existsSync(target)) missing.push(link);
    }

    expect(missing).toEqual([]);
  });

  it("every file in references/ is linked from SKILL.md", () => {
    const content = fs.readFileSync(SKILL_MD_PATH, "utf8");
    const refsDir = path.join(SKILL_DIR, "references");
    const refFiles = fs.readdirSync(refsDir).filter((f) => f.endsWith(".md"));

    const unlinked: string[] = [];
    for (const file of refFiles) {
      if (!content.includes(`references/${file}`)) {
        unlinked.push(file);
      }
    }

    expect(unlinked).toEqual([]);
  });
});
