import fs from "node:fs";
import path from "node:path";
import yaml from "js-yaml";
import type { SkillManifest } from "../types/skill.js";

const NAME_REGEX = /^[a-z0-9_-]+$/;
const ORGANIZATION_REGEX = /^[a-z0-9_-]+$/;
const SEMVER_LOOSE = /^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?(?:\+[0-9A-Za-z.-]+)?$/;

/** Version recorded for skills whose upstream format does not declare one. */
export const UNKNOWN_VERSION = "unknown";

/** Stored version: semver, or "unknown" for upstream skills without one. */
export function isValidStoredVersion(version: unknown): version is string {
  return typeof version === "string" && (version === UNKNOWN_VERSION || SEMVER_LOOSE.test(version));
}

/** Fields that must remain at the top level of the frontmatter. */
const TOP_LEVEL_ONLY_FIELDS = ["name", "description", "license"] as const;

/** Fields that live under `metadata` in the canonical nested format. */
const METADATA_FIELDS = [
  "organization",
  "author",
  "version",
  "tags",
  "homepage",
  "files",
  "draft",
] as const;

type Frontmatter = Record<string, unknown>;

/** Homepage must be an absolute http(s) URL. */
function isValidHomepage(value: string): boolean {
  try {
    const parsed = new URL(value);
    return (parsed.protocol === "http:" || parsed.protocol === "https:") && parsed.hostname !== "";
  } catch {
    return false;
  }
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
 * Parse a SKILL.md document's frontmatter into a plain record.
 * Returns null when the document has no valid frontmatter block.
 */
export function parseFrontmatter(content: string): Frontmatter | null {
  const frontmatter = extractFrontmatter(content);
  if (!frontmatter) {
    return null;
  }

  try {
    const parsed = yaml.load(frontmatter, { schema: yaml.JSON_SCHEMA });
    if (typeof parsed === "object" && parsed !== null && !Array.isArray(parsed)) {
      return parsed as Frontmatter;
    }
  } catch {
    return null;
  }

  return null;
}

/**
 * Normalize the SKILL.md `metadata` block into a plain record.
 *
 * The canonical form is a mapping. A YAML sequence of single-key mappings is
 * tolerated for hand-written manifests and merged (a later key wins).
 */
export function normalizeMetadata(raw: unknown): Frontmatter {
  if (raw == null) {
    return {};
  }

  if (Array.isArray(raw)) {
    const merged: Frontmatter = {};
    for (const entry of raw) {
      if (typeof entry !== "object" || entry === null || Array.isArray(entry)) {
        throw new Error("SKILL.md metadata entries must be single-key mappings");
      }
      const keys = Object.keys(entry as Frontmatter);
      if (keys.length !== 1) {
        throw new Error("SKILL.md metadata entries must be single-key mappings");
      }
      merged[keys[0]] = (entry as Frontmatter)[keys[0]];
    }
    return merged;
  }

  if (typeof raw === "object") {
    return raw as Frontmatter;
  }

  throw new Error("SKILL.md metadata must be a mapping");
}

/** Read a field from `metadata`, falling back to legacy top-level frontmatter. */
function pick(frontmatter: Frontmatter, metadata: Frontmatter, field: string): unknown {
  return metadata[field] ?? frontmatter[field];
}

/** True when a manifest still places metadata fields at the top level. */
export function detectLegacyFrontmatter(frontmatter: Frontmatter): boolean {
  return METADATA_FIELDS.some((field) => frontmatter[field] !== undefined);
}

/**
 * Read and parse the SKILL.md frontmatter from a directory.
 * Returns a SkillManifest object.
 */
export interface ManifestMergeOptions {
  defaults?: Partial<SkillManifest>;
  overrides?: Partial<SkillManifest>;
}

export async function readSkillManifest(
  dir: string,
  merge: ManifestMergeOptions = {},
): Promise<SkillManifest> {
  const skillMdPath = path.join(dir, "SKILL.md");
  let content: string;
  try {
    content = await fs.promises.readFile(skillMdPath, "utf8");
  } catch {
    throw new Error(`Cannot read SKILL.md in ${dir}`);
  }

  const frontmatter = parseFrontmatter(content);
  if (!frontmatter) {
    throw new Error("SKILL.md does not contain valid YAML frontmatter");
  }

  const metadata = normalizeMetadata(frontmatter.metadata);

  for (const field of TOP_LEVEL_ONLY_FIELDS) {
    if (metadata[field] !== undefined) {
      throw new Error(`SKILL.md field "${field}" must be top-level, not under metadata`);
    }
  }

  // Merge explicitly before validation: adapters may fill missing required fields or
  // choose authoritative values (e.g. npm's version).
  const resolved = (field: keyof SkillManifest, value: unknown): unknown =>
    merge.overrides?.[field] ?? value ?? merge.defaults?.[field];

  // Required fields that stay at the top level
  const name = resolved("name", frontmatter.name);
  const description = resolved("description", frontmatter.description);
  const license = resolved("license", frontmatter.license);

  // Fields stored under `metadata` (with legacy top-level fallback)
  const organization = resolved("organization", pick(frontmatter, metadata, "organization"));
  const version = resolved("version", pick(frontmatter, metadata, "version"));
  const author = resolved("author", pick(frontmatter, metadata, "author"));
  const homepage = resolved("homepage", pick(frontmatter, metadata, "homepage"));
  const files = resolved("files", pick(frontmatter, metadata, "files"));
  const draft = resolved("draft", pick(frontmatter, metadata, "draft"));

  // tags: metadata.tags, then legacy top-level tags, then metadata.hermes.tags
  let tags: unknown = pick(frontmatter, metadata, "tags");
  if (tags == null && typeof metadata.hermes === "object" && metadata.hermes !== null) {
    const hermes = metadata.hermes as Frontmatter;
    tags = hermes.tags;
  }

  tags = resolved("tags", tags);

  const required = { name, version, description, author, license };
  for (const [field, value] of Object.entries(required)) {
    const isMissingDescription = field === "description" && typeof value !== "string";
    const isMissingRequiredText =
      field !== "description" && (typeof value !== "string" || value.trim() === "");
    if (isMissingDescription || isMissingRequiredText) {
      throw new Error(`SKILL.md frontmatter is missing required field: ${field}`);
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

  if (
    homepage != null &&
    (typeof homepage !== "string" || homepage.trim() === "" || !isValidHomepage(homepage))
  ) {
    throw new Error(`SKILL.md homepage "${String(homepage)}" must be a valid http(s) URL`);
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

  if (!isValidStoredVersion(version)) {
    throw new Error(`SKILL.md version "${String(version)}" is not valid semver`);
  }

  // Coerce to SkillManifest shape
  return {
    name,
    organization: typeof organization === "string" ? organization : undefined,
    version,
    description,
    homepage: typeof homepage === "string" ? homepage : undefined,
    author,
    tags: Array.isArray(tags) ? tags : [],
    license,
    draft,
    files: Array.isArray(files) ? files : undefined,
  } as SkillManifest;
}
