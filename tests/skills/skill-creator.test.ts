import path from "node:path";
import fs from "node:fs";
import os from "node:os";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { describe, it, expect, beforeAll, afterEach } from "vitest";
import yaml from "js-yaml";
import {
  parseSkillMd as parseCliSkillMd,
  readSkillManifest,
  renderSkillMd as renderCliSkillMd,
} from "../../cli/src/lib/skill-frontmatter.js";
import { readSkillManifest as readBackendSkillManifest } from "../../backend/src/lib/skill-frontmatter.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const SKILL_DIR = path.resolve(__dirname, "../../skills/anthropics/skill-creator");
const SKILL_MD_PATH = path.join(SKILL_DIR, "SKILL.md");
const METADATA_CHECK_PATH = path.join(SKILL_DIR, "scripts/check_metadata.py");
const QUICK_VALIDATE_PATH = path.join(SKILL_DIR, "scripts/quick_validate.py");

interface Frontmatter {
  name?: unknown;
  description?: unknown;
  license?: unknown;
  metadata?: unknown;
  [key: string]: unknown;
}

/** Frontmatter keys that must stay at the top level. */
const TOP_LEVEL_KEYS = new Set(["name", "description", "license"]);

const tempDirs: string[] = [];

function parseSkillMd(content: string): { frontmatter: Frontmatter; body: string } {
  return parseCliSkillMd(content) as { frontmatter: Frontmatter; body: string };
}

function renderSkillMd(frontmatter: Frontmatter, body = "# Test Skill\n"): string {
  return `---\n${yaml.dump(frontmatter).trimEnd()}\n---\n${body}`;
}

/** Turn a flat test fixture into the canonical nested manifest shape. */
function canonicalManifest(fields: Frontmatter): Frontmatter {
  const metadata: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(fields)) {
    if (TOP_LEVEL_KEYS.has(key)) continue;
    if (key === "metadata") {
      Object.assign(metadata, value as Record<string, unknown>);
      continue;
    }
    metadata[key] = value;
  }
  return {
    name: fields.name,
    description: fields.description,
    license: fields.license,
    metadata,
  };
}

function makeTempSkillDir(frontmatter: Frontmatter): string {
  const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), "skill-creator-test-"));
  tempDirs.push(tempDir);
  fs.writeFileSync(path.join(tempDir, "SKILL.md"), renderSkillMd(canonicalManifest(frontmatter)));
  return tempDir;
}

function runQuickValidate(skillDir: string) {
  return spawnSync("python3", [QUICK_VALIDATE_PATH, skillDir], {
    encoding: "utf8",
  });
}

function runCheckMetadata(target: string) {
  return spawnSync("python3", [METADATA_CHECK_PATH, target], {
    encoding: "utf8",
  });
}

const REPO_ROOT = path.resolve(__dirname, "../..");

/** Write a literal SKILL.md into a temp skill directory. */
function writeSkillMd(lines: string[]): string {
  const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), "skill-creator-test-"));
  tempDirs.push(tempDir);
  fs.writeFileSync(path.join(tempDir, "SKILL.md"), `${lines.join("\n")}\n`);
  return tempDir;
}

/** Every skill directory in the repository, published and project-local. */
function listRepoSkillDirs(): string[] {
  const skillDirs: string[] = [];
  for (const root of ["skills", "skills.local"]) {
    const rootPath = path.join(REPO_ROOT, root);
    if (!fs.existsSync(rootPath)) continue;
    for (const entry of fs.readdirSync(rootPath, { withFileTypes: true })) {
      if (!entry.isDirectory()) continue;
      const entryPath = path.join(rootPath, entry.name);
      if (fs.existsSync(path.join(entryPath, "SKILL.md"))) {
        skillDirs.push(entryPath);
        continue;
      }
      for (const child of fs.readdirSync(entryPath, { withFileTypes: true })) {
        if (!child.isDirectory()) continue;
        const childPath = path.join(entryPath, child.name);
        if (fs.existsSync(path.join(childPath, "SKILL.md"))) skillDirs.push(childPath);
      }
    }
  }
  return skillDirs.sort();
}

// ---------------------------------------------------------------------------
// Structure
// ---------------------------------------------------------------------------
describe("skill-creator: structure", () => {
  it("SKILL.md exists", () => {
    expect(fs.existsSync(SKILL_MD_PATH)).toBe(true);
  });

  it("SKILL.md has valid semver version", () => {
    const raw = fs.readFileSync(path.join(SKILL_DIR, "SKILL.md"), "utf8");
    const { frontmatter } = parseSkillMd(raw);
    const metadata = frontmatter.metadata as Record<string, unknown>;
    expect(metadata.version).toMatch(/^\d+\.\d+\.\d+$/);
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
  let metadata: Record<string, unknown>;

  beforeAll(() => {
    const content = fs.readFileSync(SKILL_MD_PATH, "utf8");
    ({ frontmatter } = parseSkillMd(content));
    metadata = frontmatter.metadata as Record<string, unknown>;
  });

  afterEach(() => {
    for (const tempDir of tempDirs.splice(0)) {
      fs.rmSync(tempDir, { recursive: true, force: true });
    }
  });

  it("has 'name' field", () => {
    expect(typeof frontmatter.name).toBe("string");
    expect((frontmatter.name as string).trim()).toBeTruthy();
  });

  it("parses a plain skill slug for 'name'", async () => {
    const tempDir = makeTempSkillDir({
      name: "skill-creator",
      organization: "anthropics",
      description: frontmatter.description,
      version: metadata.version,
      author: metadata.author,
      license: frontmatter.license,
    });

    await expect(readSkillManifest(tempDir)).resolves.toMatchObject({
      name: "skill-creator",
      organization: "anthropics",
    });
  });

  it("'organization' is optional but must be a slug when present", () => {
    if (metadata.organization != null) {
      expect(metadata.organization).toMatch(/^[a-z0-9_-]+$/);
    }
  });

  it("rejects an explicit empty-string organization during manifest parsing", async () => {
    const tempDir = makeTempSkillDir({
      name: "skill-creator",
      organization: "",
      description: frontmatter.description,
      version: metadata.version,
      author: metadata.author,
      license: frontmatter.license,
    });

    await expect(readSkillManifest(tempDir)).rejects.toThrow(
      'SKILL.md organization "" must match ^[a-z0-9_-]+$'
    );
  });

  it("rejects non-string name and organization values during manifest parsing", async () => {
    const tempDir = makeTempSkillDir({
      name: 123,
      organization: 456,
      description: frontmatter.description,
      version: metadata.version,
      author: metadata.author,
      license: frontmatter.license,
    });

    await expect(readSkillManifest(tempDir)).rejects.toThrow(
      "SKILL.md frontmatter is missing required field: name"
    );
  });

  it("rejects non-string tags and files elements", async () => {
    const tempDir = makeTempSkillDir({
      name: "skill-creator",
      organization: "anthropics",
      description: frontmatter.description,
      version: metadata.version,
      author: metadata.author,
      license: frontmatter.license,
      tags: ["workflow", 1],
      files: ["references/workflows.md", false],
    });

    await expect(readSkillManifest(tempDir)).rejects.toThrow(
      "SKILL.md tags must be an array of strings"
    );
    await expect(readBackendSkillManifest(tempDir)).rejects.toThrow(
      "SKILL.md tags must be an array of strings"
    );
  });

  it("rejects non-string required text fields", async () => {
    const tempDir = makeTempSkillDir({
      name: "skill-creator",
      organization: "anthropics",
      description: 123,
      version: metadata.version,
      author: false,
      license: frontmatter.license,
    });

    await expect(readSkillManifest(tempDir)).rejects.toThrow(
      "SKILL.md frontmatter is missing required field: description"
    );
    await expect(readBackendSkillManifest(tempDir)).rejects.toThrow(
      "SKILL.md frontmatter is missing required field: description"
    );
  });

  it("rejects malformed metadata tags even when hermes fallback exists", async () => {
    const tempDir = makeTempSkillDir({
      name: "skill-creator",
      organization: "anthropics",
      description: frontmatter.description,
      version: metadata.version,
      author: metadata.author,
      license: frontmatter.license,
      tags: "bad-tags",
      metadata: {
        hermes: {
          tags: ["workflow"],
        },
      },
    });

    await expect(readSkillManifest(tempDir)).rejects.toThrow(
      "SKILL.md tags must be an array of strings"
    );
    await expect(readBackendSkillManifest(tempDir)).rejects.toThrow(
      "SKILL.md tags must be an array of strings"
    );
  });

  it("rejects blank tags and files entries", async () => {
    const tempDir = makeTempSkillDir({
      name: "skill-creator",
      organization: "anthropics",
      description: frontmatter.description,
      version: metadata.version,
      author: metadata.author,
      license: frontmatter.license,
      tags: ["workflow", "   "],
      files: ["references/workflows.md", ""],
    });

    await expect(readSkillManifest(tempDir)).rejects.toThrow(
      "SKILL.md tags must be an array of strings"
    );
    await expect(readBackendSkillManifest(tempDir)).rejects.toThrow(
      "SKILL.md tags must be an array of strings"
    );
  });

  it("rejects malformed organization values explicitly", async () => {
    const tempDir = makeTempSkillDir({
      name: "skill-creator",
      organization: "Anthropics Inc",
      description: frontmatter.description,
      version: metadata.version,
      author: metadata.author,
      license: frontmatter.license,
    });

    await expect(readSkillManifest(tempDir)).rejects.toThrow(
      'SKILL.md organization "Anthropics Inc" must match ^[a-z0-9_-]+$'
    );
    await expect(readBackendSkillManifest(tempDir)).rejects.toThrow(
      'SKILL.md organization "Anthropics Inc" must match ^[a-z0-9_-]+$'
    );
  });

  it("rejects malformed files arrays explicitly", async () => {
    const tempDir = makeTempSkillDir({
      name: "skill-creator",
      organization: "anthropics",
      description: frontmatter.description,
      version: metadata.version,
      author: metadata.author,
      license: frontmatter.license,
      files: ["references/workflows.md", false],
    });

    await expect(readSkillManifest(tempDir)).rejects.toThrow(
      "SKILL.md files must be an array of strings"
    );
    await expect(readBackendSkillManifest(tempDir)).rejects.toThrow(
      "SKILL.md files must be an array of strings"
    );
  });

  it("rejects malformed author values explicitly", async () => {
    const tempDir = makeTempSkillDir({
      name: "skill-creator",
      organization: "anthropics",
      description: frontmatter.description,
      version: metadata.version,
      author: false,
      license: frontmatter.license,
    });

    await expect(readSkillManifest(tempDir)).rejects.toThrow(
      "SKILL.md frontmatter is missing required field: author"
    );
    await expect(readBackendSkillManifest(tempDir)).rejects.toThrow(
      "SKILL.md frontmatter is missing required field: author"
    );
  });

  it("rejects malformed draft values explicitly", async () => {
    const tempDir = makeTempSkillDir({
      name: "skill-creator",
      organization: "anthropics",
      description: frontmatter.description,
      version: metadata.version,
      author: metadata.author,
      license: frontmatter.license,
      draft: "yes",
    });

    await expect(readSkillManifest(tempDir)).rejects.toThrow(
      "SKILL.md draft must be a boolean"
    );
    await expect(readBackendSkillManifest(tempDir)).rejects.toThrow(
      "SKILL.md draft must be a boolean"
    );
  });

  it("backend parser accepts CRLF frontmatter delimiters", async () => {
    const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), "skill-creator-crlf-"));
    tempDirs.push(tempDir);
    fs.writeFileSync(
      path.join(tempDir, "SKILL.md"),
      [
        "---",
        "name: skill-creator",
        `description: ${frontmatter.description}`,
        `license: ${frontmatter.license}`,
        "metadata:",
        "  organization: anthropics",
        `  version: ${metadata.version}`,
        `  author: ${metadata.author}`,
        "---",
        "# Body",
      ].join("\r\n"),
    );

    await expect(readBackendSkillManifest(tempDir)).resolves.toMatchObject({
      name: "skill-creator",
      organization: "anthropics",
    });
  });

  it("round-trips body and metadata objects without corruption", () => {
    const content = [
      "---",
      'name: skill-creator',
      'description: test skill',
      'license: MIT',
      'metadata:',
      '  organization: anthropics',
      '  author: zlink-cloudtech',
      '  version: "1.0.0"',
      '  hermes:',
      '    tags: ["workflow"]',
      "---",
      "# Body",
      "line 2",
      "",
    ].join("\n");

    const parsed = parseCliSkillMd(content);
    const rendered = renderCliSkillMd(parsed.frontmatter, parsed.body);
    const reparsed = parseCliSkillMd(rendered);

    expect(reparsed.body).toBe(parsed.body);
    expect(reparsed.frontmatter.metadata).toEqual(parsed.frontmatter.metadata);
  });

  it("backend parser preserves block-list tags", async () => {
    const tempDir = makeTempSkillDir({
      name: "skill-creator",
      organization: "anthropics",
      description: frontmatter.description,
      version: metadata.version,
      author: metadata.author,
      license: frontmatter.license,
      tags: ["local", "tool"],
    });

    const manifest = await readBackendSkillManifest(tempDir);
    expect(manifest.tags).toEqual(["local", "tool"]);
  });

  it("backend parser falls back to metadata.hermes.tags", async () => {
    const tempDir = makeTempSkillDir({
      name: "skill-creator",
      organization: "anthropics",
      description: frontmatter.description,
      version: metadata.version,
      author: metadata.author,
      license: frontmatter.license,
      metadata: {
        hermes: {
          tags: ["workflow", "parser"],
        },
      },
    });

    const cliManifest = await readSkillManifest(tempDir);
    const backendManifest = await readBackendSkillManifest(tempDir);

    expect(cliManifest.tags).toEqual(["workflow", "parser"]);
    expect(backendManifest.tags).toEqual(["workflow", "parser"]);
  });

  it("rejects near-miss semver values", async () => {
    const tempDir = makeTempSkillDir({
      name: "skill-creator",
      organization: "anthropics",
      description: frontmatter.description,
      version: "1.2.3beta",
      author: metadata.author,
      license: frontmatter.license,
    });

    await expect(readSkillManifest(tempDir)).rejects.toThrow(
      'SKILL.md version "1.2.3beta" is not valid semver'
    );
    await expect(readBackendSkillManifest(tempDir)).rejects.toThrow(
      'SKILL.md version "1.2.3beta" is not valid semver'
    );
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

  it("keeps only name, description, license and metadata at the top level", () => {
    expect(Object.keys(frontmatter).sort()).toEqual(
      ["description", "license", "metadata", "name"].sort(),
    );
  });

  it("only contains allowed metadata keys", () => {
    const ALLOWED = new Set([
      "organization",
      "author",
      "version",
      "homepage",
      "files",
      "draft",
      "allowed-tools",
      "tags",
      "hermes",
    ]);
    const unexpected = Object.keys(metadata).filter((k) => !ALLOWED.has(k));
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

  it("requires collecting metadata before creating or updating a skill", () => {
    expect(body).toContain("If required metadata is missing or ambiguous, stop and collect it before creating, rewriting, or packaging the skill.");
    expect(body).toContain("This gate applies to both new skills and updates to existing, non-compliant skills.");
  });

  it("documents the minimum required metadata and skill intent fields", () => {
    expect(body).toContain("- `name` (top level) - plain skill slug, not `organization/name`");
    expect(body).toContain("- `description` (top level) - trigger conditions only");
    expect(body).toContain("- `metadata.organization` - owning namespace or organization");
    expect(body).toContain("- `metadata.author` - author or maintainer attribution");
    expect(body).toContain("- `metadata.version` - semver for the skill release");
    expect(body).toContain("- `license` (top level) - license string required by the manifest");
    expect(body).toContain("- `skill goal / scenario` - what problem the skill solves and when it should trigger");
  });

  it("references the metadata validation helper script", () => {
    expect(body).toContain("scripts/check_metadata.py");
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

describe("skill-creator: bundled scripts", () => {
  afterEach(() => {
    for (const tempDir of tempDirs.splice(0)) {
      fs.rmSync(tempDir, { recursive: true, force: true });
    }
  });

  it("includes a metadata validation helper script", () => {
    expect(fs.existsSync(METADATA_CHECK_PATH)).toBe(true);
  });

  it("includes the quick packaging validator script", () => {
    expect(fs.existsSync(QUICK_VALIDATE_PATH)).toBe(true);
  });

  it("check_metadata passes for skill-creator itself", () => {
    const result = runCheckMetadata(SKILL_DIR);

    expect(result.status).toBe(0);
    expect(result.stdout).toContain("Metadata gate: PASS");
  });

  it("check_metadata accepts the canonical nested layout", () => {
    const tempDir = makeTempSkillDir({
      name: "metadata-gate-skill",
      description: "Use when validating canonical metadata.",
      license: "MIT",
      organization: "anthropics",
      author: "zlink-cloudtech",
      version: "1.2.3",
      homepage: "https://example.com/metadata-gate-skill",
    });

    const result = runCheckMetadata(tempDir);

    expect(result.status).toBe(0);
    expect(result.stdout).toContain("Metadata gate: PASS");
  });

  it("check_metadata reports a missing metadata.version", () => {
    const tempDir = makeTempSkillDir({
      name: "metadata-gate-skill",
      description: "Use when validating canonical metadata.",
      license: "MIT",
      organization: "anthropics",
      author: "zlink-cloudtech",
      homepage: "https://example.com/metadata-gate-skill",
    });

    const result = runCheckMetadata(tempDir);

    expect(result.status).toBe(1);
    expect(result.stdout).toContain("missing `metadata.version`");
  });

  it("check_metadata suggests moving legacy flat fields under metadata", () => {
    const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), "skill-creator-legacy-"));
    tempDirs.push(tempDir);
    fs.writeFileSync(
      path.join(tempDir, "SKILL.md"),
      [
        "---",
        "name: legacy-skill",
        "description: Legacy flat manifest",
        "license: MIT",
        "organization: anthropics",
        "author: zlink-cloudtech",
        'version: "1.0.0"',
        "homepage: https://example.com/legacy-skill",
        "---",
        "# Body",
      ].join("\n"),
    );

    const result = runCheckMetadata(tempDir);

    expect(result.status).toBe(1);
    expect(result.stdout).toContain("missing `metadata.version`");
    expect(result.stdout).toContain("Move legacy top-level");
  });

  it("quick_validate accepts the current manifest metadata schema", () => {
    const tempDir = makeTempSkillDir({
      name: "skill-creator",
      organization: "anthropics",
      description: "Use when updating an existing skill and validating packaging metadata.",
      version: "1.2.3",
      author: "zlink-cloudtech",
      license: "MIT",
      homepage: "https://example.com/skill-creator",
      tags: ["workflow", "validation"],
      files: ["references/workflows.md"],
      draft: false,
    });

    const result = runQuickValidate(tempDir);

    expect(result.status).toBe(0);
    expect(result.stdout).toContain("Skill is valid!");
    expect(result.stderr).toBe("");
  });

  it("quick_validate rejects malformed tags arrays", () => {
    const tempDir = makeTempSkillDir({
      name: "skill-creator",
      organization: "anthropics",
      description: "Use when validating malformed skill metadata.",
      version: "1.2.3",
      author: "zlink-cloudtech",
      license: "MIT",
      homepage: "https://example.com/skill-creator",
      tags: ["workflow", 1],
    });

    const result = runQuickValidate(tempDir);

    expect(result.status).toBe(1);
    expect(result.stdout).toContain("Tags must be an array of non-empty strings");
  });

  it("quick_validate parses folded scalars, flow sequences, and comments without third-party YAML", () => {
    const tempDir = writeSkillMd([
      "---",
      "name: yaml-shapes",
      "description: >-",
      "  Use when the frontmatter mixes folded descriptions",
      "  and flow-style sequences.",
      "license: MIT",
      "metadata:  # canonical metadata block",
      "  organization: anthropics",
      "  author: zlink-cloudtech",
      '  version: "1.2.3"',
      "  homepage: https://example.com/yaml-shapes  # trailing comment",
      '  tags: [workflow, "validation"]',
      "  files:",
      "    - references/workflows.md",
      "  draft: false",
      "---",
      "# Body",
    ]);

    const result = runQuickValidate(tempDir);

    expect(result.stderr).toBe("");
    expect(result.status).toBe(0);
    expect(result.stdout).toContain("Skill is valid!");
  });

  it("quick_validate reads unquoted boolean tokens as booleans", () => {
    const tempDir = writeSkillMd([
      "---",
      "name: boolean-tokens",
      "description: Use when draft is written as a plain boolean token.",
      "license: MIT",
      "metadata:",
      "  organization: anthropics",
      "  author: zlink-cloudtech",
      '  version: "1.2.3"',
      "  homepage: https://example.com/boolean-tokens",
      "  draft: no",
      "---",
      "# Body",
    ]);

    const result = runQuickValidate(tempDir);

    expect(result.status).toBe(0);
    expect(result.stdout).toContain("Skill is valid!");
  });

  it("quick_validate rejects quoted draft values", () => {
    const tempDir = writeSkillMd([
      "---",
      "name: quoted-draft",
      "description: Use when draft is quoted and therefore a string.",
      "license: MIT",
      "metadata:",
      "  organization: anthropics",
      "  author: zlink-cloudtech",
      '  version: "1.2.3"',
      "  homepage: https://example.com/quoted-draft",
      '  draft: "true"',
      "---",
      "# Body",
    ]);

    const result = runQuickValidate(tempDir);

    expect(result.status).toBe(1);
    expect(result.stdout).toContain("Draft must be a boolean");
  });

  it("quick_validate reports unparseable frontmatter instead of crashing", () => {
    const tempDir = writeSkillMd([
      "---",
      "name: broken-frontmatter",
      "this line has no colon separator",
      "---",
      "# Body",
    ]);

    const result = runQuickValidate(tempDir);

    expect(result.status).toBe(1);
    expect(result.stdout).toContain("Invalid YAML in frontmatter");
    expect(result.stdout.trim().split("\n").length).toBe(1);
  });

  it("quick_validate accepts every skill manifest in the repository", () => {
    const failures = listRepoSkillDirs()
      .map((skillDir) => ({ skillDir, result: runQuickValidate(skillDir) }))
      .filter(({ result }) => result.status !== 0)
      .map(
        ({ skillDir, result }) =>
          `${path.relative(REPO_ROOT, skillDir)}: ${result.stdout.trim()}${result.stderr.trim()}`,
      );

    expect(failures).toEqual([]);
  });
});