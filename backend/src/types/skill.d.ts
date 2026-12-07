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
}
//# sourceMappingURL=skill.d.ts.map
