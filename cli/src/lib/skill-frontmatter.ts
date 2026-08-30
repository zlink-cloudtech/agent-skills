import fs from "node:fs";
import path from "node:path";
import yaml from "js-yaml";
import type { SkillManifest } from "../types/skill.js";

/**
 * Parse YAML frontmatter from a markdown string.
 * Parse the YAML frontmatter used in SKILL.md files.
 */
function parseYamlFrontmatter(content: string): [Record<string, unknown>, string] {
  const frontmatter: Record<string, unknown> = {};
  let body = content;

  if (!content.startsWith("---")) {
    return [frontmatter, body];
  }

  // Find the closing ---
  const endMatch = content.slice(3).match(/\r?\n---(?:\s*\r?\n|$)/);
  if (!endMatch) {
    return [frontmatter, body];
  }

  const endIndex = 3 + endMatch.index!;
  const yamlContent = content.slice(3, endIndex);
  body = content.slice(endIndex + endMatch[0].length);

  try {
    const parsed = yaml.load(yamlContent, { schema: yaml.JSON_SCHEMA });
    if (typeof parsed === "object" && parsed !== null && !Array.isArray(parsed)) {
      return [parsed as Record<string, unknown>, body];
    }
  } catch {
    throw new Error("SKILL.md does not contain valid YAML frontmatter");
  }

  return [frontmatter, body];
}

/** Skill name format: lowercase alphanumeric, hyphens, underscores */
const NAME_REGEX = /^[a-z0-9_-]+$/;
const ORGANIZATION_REGEX = /^[a-z0-9_-]+$/;

/** Loose semver check: major.minor.patch with optional pre-release/build metadata */
const SEMVER_LOOSE = /^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?(?:\+[0-9A-Za-z.-]+)?$/;

function isValidSemver(version: string): boolean {
  return SEMVER_LOOSE.test(version);
}

/**
 * Read a SKILL.md file and parse its YAML frontmatter into a SkillManifest.
 *
 * Hermes-compatible frontmatter fields:
 * - name (required): "<skill-name>"
 * - organization (optional): "<organization>"
 * - version (required): semver string
 * - description (required): string
 * - author (required): string
 * - license (required): string
 * - tags (optional): string[] — also reads from metadata.hermes.tags if tags is absent
 * - files (optional): string[] — explicit file inclusion list
 * - draft (optional): boolean
 * - platforms (optional): string[] — OS compatibility
 *
 * @param skillDir  Directory containing SKILL.md
 * @returns Parsed SkillManifest
 * @throws If SKILL.md is missing, has invalid frontmatter, or missing required fields
 */
export async function readSkillManifest(skillDir: string): Promise<SkillManifest> {
  const skillMdPath = path.join(skillDir, "SKILL.md");

  let raw: string;
  try {
    raw = await fs.promises.readFile(skillMdPath, "utf8");
  } catch {
    throw new Error(`Cannot read SKILL.md in ${skillDir}`);
  }

  const [frontmatter] = parseYamlFrontmatter(raw);
  if (Object.keys(frontmatter).length === 0) {
    throw new Error("SKILL.md does not contain valid YAML frontmatter");
  }

  // Extract fields from frontmatter
  const name = frontmatter.name as string | undefined;
  const organization = frontmatter.organization as string | undefined;
  const version = frontmatter.version as string | undefined;
  const description = frontmatter.description as string | undefined;
  const author = frontmatter.author as string | undefined;
  const license = frontmatter.license as string | undefined;

  // tags: prefer top-level, fall back to metadata.hermes.tags
  let tags: unknown = frontmatter.tags;
  if (tags == null && frontmatter.metadata) {
    const meta = frontmatter.metadata as Record<string, unknown> | undefined;
    if (meta?.hermes) {
      const hermesMeta = meta.hermes as Record<string, unknown> | undefined;
      tags = hermesMeta?.tags;
    }
  }

  const files = frontmatter.files;
  const draft = frontmatter.draft as boolean | undefined;

  // Validate required fields
  const required: { field: keyof SkillManifest; label: string }[] = [
    { field: "name", label: "name" },
    { field: "version", label: "version" },
    { field: "description", label: "description" },
    { field: "author", label: "author" },
    { field: "license", label: "license" },
  ];

  for (const { field, label } of required) {
    const value = (frontmatter as Record<string, unknown>)[field];
    const isMissingDescription = field === "description" && typeof value !== "string";
    const isMissingRequiredText =
      field !== "description" && (typeof value !== "string" || value.trim() === "");
    if (isMissingDescription || isMissingRequiredText) {
      throw new Error(`SKILL.md frontmatter is missing required field: ${label}`);
    }
  }

  // Validate name format
  if (typeof name !== "string" || !NAME_REGEX.test(name)) {
    throw new Error(`SKILL.md name "${String(name)}" must match ^[a-z0-9_-]+$`);
  }

  if (
    organization != null &&
    (typeof organization !== "string" || !ORGANIZATION_REGEX.test(organization))
  ) {
    throw new Error(`SKILL.md organization "${String(organization)}" must match ^[a-z0-9_-]+$`);
  }

  if (
    tags != null &&
    (!Array.isArray(tags) || tags.some((tag) => typeof tag !== "string" || tag.trim() === ""))
  ) {
    throw new Error("SKILL.md tags must be an array of strings");
  }

  if (
    files != null &&
    (!Array.isArray(files) || files.some((file) => typeof file !== "string" || file.trim() === ""))
  ) {
    throw new Error("SKILL.md files must be an array of strings");
  }

  if (draft != null && typeof draft !== "boolean") {
    throw new Error("SKILL.md draft must be a boolean");
  }

  // Validate semver
  if (typeof version !== "string" || !isValidSemver(version)) {
    throw new Error(`SKILL.md version "${String(version)}" is not valid semver`);
  }

  return {
    name,
    organization: typeof organization === "string" ? organization : undefined,
    version,
    description,
    author,
    tags: Array.isArray(tags) ? tags : [],
    license,
    files: Array.isArray(files) ? files : undefined,
    draft,
  } as SkillManifest;
}

/**
 * Check if a directory contains a valid SKILL.md with parseable frontmatter.
 * Returns the parsed manifest or null if invalid.
 */
export async function tryReadSkillManifest(skillDir: string): Promise<SkillManifest | null> {
  try {
    return await readSkillManifest(skillDir);
  } catch {
    return null;
  }
}

/**
 * Parse SKILL.md content into frontmatter and body.
 * Exported for use in upload command to rewrite draft status.
 */
export function parseSkillMd(content: string): {
  frontmatter: Record<string, unknown>;
  body: string;
} {
  const [fm, body] = parseYamlFrontmatter(content);
  return { frontmatter: fm, body };
}

/**
 * Render frontmatter and body back into SKILL.md format.
 */
export function renderSkillMd(frontmatter: Record<string, unknown>, body: string): string {
  return `---\n${yaml.dump(frontmatter, { lineWidth: -1 }).trimEnd()}\n---\n${body}`;
}
