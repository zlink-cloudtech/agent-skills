import fs from "node:fs";
import path from "node:path";
import yaml from "js-yaml";
import type { SkillManifest } from "../types/skill.js";

const NAME_REGEX = /^[a-z0-9_-]+$/;
const ORGANIZATION_REGEX = /^[a-z0-9_-]+$/;
const SEMVER_LOOSE = /^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?(?:\+[0-9A-Za-z.-]+)?$/;

function isValidSemver(version: string): boolean {
  return SEMVER_LOOSE.test(version);
}

/**
 * YAML frontmatter parser for SKILL.md files.
 */

/** Extract the frontmatter block from a SKILL.md file */
function extractFrontmatter(content: string): string | null {
  const match = content.match(/^---\r?\n([\s\S]*?)\r?\n---(?:\s*\r?\n|$)/);
  return match?.[1]?.trim() ?? null;
}

/**
 * Read and parse the SKILL.md frontmatter from a directory.
 * Returns a SkillManifest object.
 */
export async function readSkillManifest(dir: string): Promise<SkillManifest> {
  const skillMdPath = path.join(dir, "SKILL.md");
  let content: string;
  try {
    content = await fs.promises.readFile(skillMdPath, "utf8");
  } catch {
    throw new Error(`Cannot read SKILL.md in ${dir}`);
  }

  const frontmatter = extractFrontmatter(content);
  if (!frontmatter) {
    throw new Error("SKILL.md does not contain valid YAML frontmatter");
  }

  let parsed: unknown;
  try {
    parsed = yaml.load(frontmatter, { schema: yaml.JSON_SCHEMA });
  } catch {
    throw new Error("SKILL.md does not contain valid YAML frontmatter");
  }
  if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) {
    throw new Error("SKILL.md does not contain valid YAML frontmatter");
  }

  const manifest = parsed as Record<string, unknown>;

  const name = manifest.name;
  const organization = manifest.organization;
  const version = manifest.version;
  const description = manifest.description;
  const author = manifest.author;
  const license = manifest.license;

  const required: Array<{ field: keyof SkillManifest; label: string }> = [
    { field: "name", label: "name" },
    { field: "version", label: "version" },
    { field: "description", label: "description" },
    { field: "author", label: "author" },
    { field: "license", label: "license" },
  ];

  for (const { field, label } of required) {
    const value = manifest[field];
    const isMissingDescription = field === "description" && typeof value !== "string";
    const isMissingRequiredText =
      field !== "description" && (typeof value !== "string" || value.trim() === "");
    if (isMissingDescription || isMissingRequiredText) {
      throw new Error(`SKILL.md frontmatter is missing required field: ${label}`);
    }
  }

  if (typeof name !== "string" || !NAME_REGEX.test(name)) {
    throw new Error(`SKILL.md name "${String(name)}" must match ^[a-z0-9_-]+$`);
  }

  if (
    organization != null &&
    (typeof organization !== "string" || !ORGANIZATION_REGEX.test(organization))
  ) {
    throw new Error(`SKILL.md organization "${String(organization)}" must match ^[a-z0-9_-]+$`);
  }

  let tags = manifest.tags;
  if (tags == null && manifest.metadata && typeof manifest.metadata === "object") {
    const metadata = manifest.metadata as Record<string, unknown>;
    if (metadata.hermes && typeof metadata.hermes === "object") {
      const hermes = metadata.hermes as Record<string, unknown>;
      tags = hermes.tags;
    }
  }

  if (
    tags != null &&
    (!Array.isArray(tags) || tags.some((tag) => typeof tag !== "string" || tag.trim() === ""))
  ) {
    throw new Error("SKILL.md tags must be an array of strings");
  }

  if (
    manifest.files != null &&
    (!Array.isArray(manifest.files) ||
      manifest.files.some((file) => typeof file !== "string" || file.trim() === ""))
  ) {
    throw new Error("SKILL.md files must be an array of strings");
  }

  if (manifest.draft != null && typeof manifest.draft !== "boolean") {
    throw new Error("SKILL.md draft must be a boolean");
  }

  if (typeof version !== "string" || !isValidSemver(version)) {
    throw new Error(`SKILL.md version "${String(version)}" is not valid semver`);
  }

  // Coerce to SkillManifest shape
  return {
    name,
    organization: typeof organization === "string" ? organization : undefined,
    version,
    description,
    author,
    tags: Array.isArray(tags) ? tags : [],
    license,
    draft: manifest.draft,
    files: Array.isArray(manifest.files) ? manifest.files : undefined,
  } as SkillManifest;
}
