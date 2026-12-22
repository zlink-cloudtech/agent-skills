import type { SkillManifest } from "../types/skill.js";

/** Skill name: plain slug. */
export const NAME_REGEX = /^[a-z0-9_-]+$/;

/**
 * Namespace (organization or author) of a stored skill. It becomes a directory name, so it
 * must be non-empty and contain no "/", "\\" or control characters. It must not contain ":"
 * (reserved for the `<upstreamId>:` prefix of mirrored skills) and must not start with "."
 * (reserved for registry-internal directories such as `.upstreams`).
 */
export function namespaceError(namespace: string): string | null {
  if (namespace.trim() === "") return "must not be empty";
  if (namespace.includes(":")) return 'must not contain ":" (reserved for upstream prefixes)';
  if (namespace.startsWith(".")) return 'must not start with "."';
  // eslint-disable-next-line no-control-regex
  if (/[/\\\u0000-\u001f]/.test(namespace))
    return 'must not contain "/", "\\" or control characters';
  return null;
}

/** Fields every stored manifest must carry, for uploads and upstream imports alike. */
export const REQUIRED_FIELDS = [
  "name",
  "version",
  "description",
  "author",
  "tags",
  "license",
  "homepage",
] as const;

/**
 * Return an error message for an invalid manifest, or null when it can be stored.
 * The namespace checked is `organization ?? author`.
 */
export function validateManifest(manifest: SkillManifest): string | null {
  for (const field of REQUIRED_FIELDS) {
    if (manifest[field] == null) {
      return `SKILL.md is missing required field: ${field}`;
    }
  }
  if (!NAME_REGEX.test(manifest.name)) {
    return "SKILL.md name must match ^[a-z0-9_-]+$";
  }
  const namespace = manifest.organization ?? manifest.author;
  const nsError = namespaceError(namespace);
  if (nsError) {
    return `SKILL.md namespace "${namespace}" (organization, or author when organization is absent) ${nsError}`;
  }
  return null;
}
