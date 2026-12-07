import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import semver from "semver";
import {
  normalizeMetadata,
  parseFrontmatter,
  readSkillManifest,
} from "../lib/skill-frontmatter.js";
import type { SkillManifest, SkillSummary, SkillVersion } from "../types/skill.js";

/** On-disk manifest includes sha256 + publishedAt written at upload time. */
export type StoredManifest = SkillManifest & { sha256: string; publishedAt: string };

function getManifestCoordinates(manifest: SkillManifest): { namespace: string; name: string } {
  return {
    namespace: manifest.organization ?? manifest.author,
    name: manifest.name,
  };
}

/**
 * Local filesystem storage service.
 *
 * Layout:
 *   <storageDir>/<author>/<name>/<version>/SKILL.md
 *   <storageDir>/<author>/<name>/<version>/skill.tgz
 */
export class StorageService {
  private readonly storageDir: string;

  constructor(storageDir: string) {
    this.storageDir = storageDir;
  }

  private skillDir(author: string, name: string): string {
    return path.join(this.storageDir, author, name);
  }

  private versionDir(author: string, name: string, version: string): string {
    return path.join(this.storageDir, author, name, version);
  }

  private skillMdPath(author: string, name: string, version: string): string {
    return path.join(this.versionDir(author, name, version), "SKILL.md");
  }

  /** List all skills, optionally filtered by search term. FR-011 */
  async listSkills(search?: string): Promise<SkillSummary[]> {
    const results: SkillSummary[] = [];

    let authors: string[];
    try {
      authors = await fs.promises.readdir(this.storageDir);
    } catch (err: unknown) {
      if ((err as NodeJS.ErrnoException).code === "ENOENT") return [];
      throw err;
    }

    for (const author of authors) {
      const authorDir = path.join(this.storageDir, author);
      const authorStat = await fs.promises.stat(authorDir).catch(() => null);
      if (!authorStat?.isDirectory()) continue;

      let names: string[];
      try {
        names = await fs.promises.readdir(authorDir);
      } catch {
        continue;
      }

      for (const name of names) {
        const nameDir = path.join(authorDir, name);
        const nameStat = await fs.promises.stat(nameDir).catch(() => null);
        if (!nameStat?.isDirectory()) continue;

        const versions = await this.sortedVersions(author, name);
        if (versions.length === 0) continue;

        const latest = versions[0];
        const skillName = `${author}/${name}`;

        if (search) {
          const term = search.toLowerCase();
          const matchesName = skillName.toLowerCase().includes(term);
          const matchesTags = latest.tags.some((t) => t.toLowerCase().includes(term));
          if (!matchesName && !matchesTags) continue;
        }

        const totalDownloads = versions.reduce((sum, v) => sum + (v.downloads ?? 0), 0);

        results.push({
          name: skillName,
          latestVersion: latest.version,
          description: latest.description,
          author: latest.author,
          tags: latest.tags,
          homepage: latest.homepage,
          downloads: totalDownloads,
        });
      }
    }

    return results;
  }

  /** List all versions for a skill, semver descending. FR-012 */
  async listVersions(author: string, name: string): Promise<SkillVersion[]> {
    const dir = this.skillDir(author, name);
    try {
      await fs.promises.access(dir);
    } catch {
      return [];
    }
    return this.sortedVersions(author, name);
  }

  /** Get metadata for a specific version. FR-013 */
  async getVersion(
    author: string,
    name: string,
    version: string,
  ): Promise<StoredManifest & { downloads: number }> {
    const manifest = await readStoredManifest(this.versionDir(author, name, version));
    const downloads = await this.getDownloadCount(author, name, version);
    return { ...manifest, downloads };
  }

  /** Return the filesystem path to the tarball for a specific version. FR-014 */
  async getTarballPath(author: string, name: string, version: string): Promise<string> {
    return path.join(this.versionDir(author, name, version), "skill.tgz");
  }

  /** Increment the download count for a specific version. */
  async incrementDownloadCount(author: string, name: string, version: string): Promise<void> {
    const countsPath = path.join(this.skillDir(author, name), "downloads.json");
    let counts: Record<string, number> = {};
    try {
      const content = await fs.promises.readFile(countsPath, "utf8");
      counts = JSON.parse(content) as Record<string, number>;
    } catch {
      // file doesn't exist yet — start fresh
    }
    counts[version] = (counts[version] ?? 0) + 1;
    await fs.promises.writeFile(countsPath, JSON.stringify(counts, null, 2));
  }

  /** Get the download count for a specific version. */
  async getDownloadCount(author: string, name: string, version: string): Promise<number> {
    const countsPath = path.join(this.skillDir(author, name), "downloads.json");
    try {
      const content = await fs.promises.readFile(countsPath, "utf8");
      const counts = JSON.parse(content) as Record<string, number>;
      return counts[version] ?? 0;
    } catch {
      return 0;
    }
  }

  /** Persist an uploaded skill tarball + manifest. FR-015/FR-016 */
  async saveSkill(manifest: SkillManifest, tarballPath: string): Promise<void> {
    const { namespace, name } = getManifestCoordinates(manifest);
    const dir = this.versionDir(namespace, name, manifest.version);
    await fs.promises.mkdir(dir, { recursive: true });

    const sha256 = await computeFileSha256(tarballPath);
    const storedManifest: StoredManifest = {
      ...manifest,
      sha256,
      publishedAt: new Date().toISOString(),
    };

    await fs.promises.writeFile(
      this.skillMdPath(namespace, name, manifest.version),
      serializeStoredManifest(storedManifest),
    );
    await fs.promises.copyFile(tarballPath, path.join(dir, "skill.tgz"));
  }

  /** Check if a version already exists. FR-016 */
  async exists(author: string, name: string, version: string): Promise<boolean> {
    try {
      const manifest = await readSkillManifest(this.versionDir(author, name, version));
      return manifest.version === version;
    } catch {
      return false;
    }
  }

  /** Delete a specific version and clean up empty parent directories. */
  async deleteVersion(author: string, name: string, version: string): Promise<void> {
    const dir = this.versionDir(author, name, version);
    await fs.promises.rm(dir, { recursive: true, force: false });

    // Remove the version entry from downloads.json
    const countsPath = path.join(this.skillDir(author, name), "downloads.json");
    try {
      const content = await fs.promises.readFile(countsPath, "utf8");
      const counts = JSON.parse(content) as Record<string, number>;
      delete counts[version];
      await fs.promises.writeFile(countsPath, JSON.stringify(counts, null, 2));
    } catch {
      // downloads.json may not exist — ignore
    }

    // Remove <author>/<name>/ dir if no version subdirs remain
    const skillDir = this.skillDir(author, name);
    const remaining = await fs.promises.readdir(skillDir).catch(() => [] as string[]);
    const versionDirs = remaining.filter((f) => f !== "downloads.json");
    if (versionDirs.length === 0) {
      await fs.promises.rm(skillDir, { recursive: true, force: true });

      // Remove <author>/ dir if now empty
      const authorDir = path.join(this.storageDir, author);
      const authorContents = await fs.promises.readdir(authorDir).catch(() => [] as string[]);
      if (authorContents.length === 0) {
        await fs.promises.rm(authorDir, { recursive: true, force: true });
      }
    }
  }

  /** Read and sort versions for author/name semver-descending. */
  private async sortedVersions(author: string, name: string): Promise<SkillVersion[]> {
    const dir = this.skillDir(author, name);
    let versionDirs: string[];
    try {
      versionDirs = await fs.promises.readdir(dir);
    } catch {
      return [];
    }

    // Load download counts once for this skill
    const countsPath = path.join(dir, "downloads.json");
    let counts: Record<string, number> = {};
    try {
      const content = await fs.promises.readFile(countsPath, "utf8");
      counts = JSON.parse(content) as Record<string, number>;
    } catch {
      // no downloads yet
    }

    const versions: SkillVersion[] = [];
    for (const v of versionDirs) {
      try {
        const m = await readStoredManifest(path.join(dir, v));
        versions.push({
          version: m.version,
          description: m.description,
          author: m.author,
          tags: m.tags ?? [],
          license: m.license,
          homepage: m.homepage,
          publishedAt: m.publishedAt ?? new Date().toISOString(),
          downloads: counts[m.version] ?? 0,
        });
      } catch {
        // skip corrupt or incomplete version directories
      }
    }

    versions.sort((a, b) => semver.compare(b.version, a.version));
    return versions;
  }
}

async function computeFileSha256(filePath: string): Promise<string> {
  const hash = crypto.createHash("sha256");
  const stream = fs.createReadStream(filePath);
  return new Promise<string>((resolve, reject) => {
    stream.on("data", (chunk) => hash.update(chunk));
    stream.on("end", () => resolve(hash.digest("hex")));
    stream.on("error", reject);
  });
}

async function readStoredManifest(dir: string): Promise<StoredManifest> {
  const manifest = await readSkillManifest(dir);
  const raw = await fs.promises.readFile(path.join(dir, "SKILL.md"), "utf8");
  const frontmatter = parseFrontmatter(raw);
  if (!frontmatter) {
    throw new Error("SKILL.md does not contain valid YAML frontmatter");
  }
  const metadata = normalizeMetadata(frontmatter.metadata);

  return {
    ...manifest,
    sha256: requireStoredField(metadata.sha256 ?? frontmatter.sha256, "sha256"),
    publishedAt: requireStoredField(metadata.publishedAt ?? frontmatter.publishedAt, "publishedAt"),
  };
}

/** Read a registry-managed field, preferring the canonical nested location. */
function requireStoredField(value: unknown, field: string): string {
  if (typeof value !== "string" || value.trim() === "") {
    throw new Error(`SKILL.md is missing required stored field: ${field}`);
  }
  return value;
}

function serializeStoredManifest(manifest: StoredManifest): string {
  const lines = [
    "---",
    `name: ${JSON.stringify(manifest.name)}`,
    `description: ${JSON.stringify(manifest.description)}`,
    `license: ${JSON.stringify(manifest.license)}`,
    "metadata:",
  ];

  if (manifest.organization) {
    lines.push(`  organization: ${JSON.stringify(manifest.organization)}`);
  }

  lines.push(
    `  author: ${JSON.stringify(manifest.author)}`,
    `  version: ${JSON.stringify(manifest.version)}`,
  );

  if (manifest.homepage) {
    lines.push(`  homepage: ${JSON.stringify(manifest.homepage)}`);
  }

  lines.push(`  tags: ${JSON.stringify(manifest.tags)}`);

  if (manifest.files) {
    lines.push(`  files: ${JSON.stringify(manifest.files)}`);
  }

  if (manifest.draft !== undefined) {
    lines.push(`  draft: ${String(manifest.draft)}`);
  }

  lines.push(
    `  sha256: ${JSON.stringify(manifest.sha256)}`,
    `  publishedAt: ${JSON.stringify(manifest.publishedAt)}`,
    "---",
    "",
  );

  return `${lines.join("\n")}\n`;
}
