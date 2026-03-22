/** Skill manifest — mirrors skill.json on disk */
export interface SkillManifest {
    /** Format: "<author>/<skill-name>" */
    name: string;
    version: string;
    description: string;
    author: string;
    tags: string[];
    license: string;
    /** Optional explicit file list for packaging */
    files?: string[];
}
/** A single published version entry returned by list/show endpoints */
export interface SkillVersion {
    version: string;
    description: string;
    author: string;
    tags: string[];
    license: string;
    publishedAt: string;
}
/** Response shape for GET /skills */
export interface SkillSummary {
    name: string;
    latestVersion: string;
    description: string;
    author: string;
    tags: string[];
}
//# sourceMappingURL=skill.d.ts.map