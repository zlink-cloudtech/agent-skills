/** Skill manifest — mirrors SKILL.md frontmatter on disk */
export interface SkillManifest {
  /** Format: "<skill-name>" */
  name: string;
  /** Optional owner namespace used to derive a qualified skill identifier */
  organization?: string;
  version: string;
  description: string;
  /** Canonical http(s) project homepage. Required for newly published skills. */
  homepage?: string;
  author: string;
  tags: string[];
  license: string;
  /** Optional explicit file list for packaging */
  files?: string[];
  /** When true, the skill is a draft and will not be published without confirmation */
  draft?: boolean;
}

/**
 * Where a stored skill came from. Absent for skills published directly to this registry;
 * present for skills pulled from a configured upstream (see backend/src/upstreams/).
 */
export interface SkillSource {
  /** Upstream id from the upstreams config; also the `<id>:` prefix of the namespace */
  upstream: string;
  /** Adapter type, e.g. "github" or "npm" */
  type: string;
  /** Human-facing link to the skill at the upstream, when known */
  url?: string;
}

/** A single published version entry returned by list/show endpoints */
export interface SkillVersion {
  version: string;
  description: string;
  author: string;
  tags: string[];
  license: string;
  /** Canonical http(s) project homepage, when recorded */
  homepage?: string;
  publishedAt: string;
  /** Number of times this version has been downloaded */
  downloads?: number;
  /** Upstream origin; absent for locally published versions */
  source?: SkillSource;
}

/** Response shape for GET /skills */
export interface SkillSummary {
  name: string;
  latestVersion: string;
  description: string;
  author: string;
  tags: string[];
  /** Canonical http(s) project homepage of the latest version, when recorded */
  homepage?: string;
  /** Total number of downloads across all versions */
  downloads?: number;
  /** Upstream origin of the latest version; absent for locally published skills */
  source?: SkillSource;
}
