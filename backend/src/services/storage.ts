import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import semver from "semver";
import {
  normalizeMetadata,
  parseFrontmatter,
  readSkillManifest,
} from "../lib/skill-frontmatter.js";
import type { SkillManifest, SkillSource, SkillSummary, SkillVersion } from "../types/skill.js";

/** On-disk manifest includes sha256 + publishedAt written at upload time. */
export type StoredManifest = SkillManifest & {
  sha256: string;
  publishedAt: string;
  /** Upstream origin; absent for locally published skills */
  source?: SkillSource;
};

/** Options for {@link StorageService.saveSkill}. */
export interface SaveSkillOptions {
  /**
   * Storage namespace. Defaults to `organization ?? author`. Upstream imports pass the
   * prefixed form `<upstreamId>:<namespace>`.
   */
  namespace?: string;
  /** Upstream origin recorded with the stored manifest. */
  source?: SkillSource;
}

/** Directory under SKILLREG_STORAGE_DIR that holds skills pulled from upstreams. */
export const UPSTREAMS_DIR = ".upstreams";

/** Separator between the upstream id and the namespace in a qualified namespace. */
export const UPSTREAM_SEPARATOR = ":";

/** Error raised for namespaces / names / versions that cannot map to a storage path. */
function notFound(what: string): NodeJS.ErrnoException {
  const err = new Error(`Invalid path segment: ${what}`) as NodeJS.ErrnoException;
  err.code = "ENOENT";
  return err;
}

/** A single directory name: non-empty, no separators, not hidden, no traversal. */
function isSafeSegment(segment: string): boolean {
  return (
    segment.length > 0 &&
    !segment.startsWith(".") &&
    !segment.includes("/") &&
    !segment.includes("\\") &&
    !segment.includes(UPSTREAM_SEPARATOR) &&
    !segment.includes("\0")
  );
}

/** Split `<id>:<ns>` into its parts, or return null for a plain namespace. */
export function splitQualifiedNamespace(
  namespace: string,
): { upstream: string; namespace: string } | null {
  const idx = namespace.indexOf(UPSTREAM_SEPARATOR);
  if (idx === -1) return null;
  return { upstream: namespace.slice(0, idx), namespace: namespace.slice(idx + 1) };
}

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
 *   <storageDir>/<namespace>/<name>/<version>/{SKILL.md,skill.tgz}          locally published
 *   <storageDir>/.upstreams/<id>/<namespace>/<name>/<version>/{...}          pulled from upstream <id>
 *
 * Upstream skills are addressed with the qualified namespace `<id>:<namespace>`.
 */
export class StorageService {
  private readonly storageDir: string;

  constructor(storageDir: string) {
    this.storageDir = storageDir;
  }

  /** Absolute directory of a namespace; throws ENOENT for unsafe input. */
  private namespaceDir(namespace: string): string {
    const qualified = splitQualifiedNamespace(namespace);
    if (qualified) {
      if (!isSafeSegment(qualified.upstream) || !isSafeSegment(qualified.namespace)) {
        throw notFound(namespace);
      }
      return path.join(this.storageDir, UPSTREAMS_DIR, qualified.upstream, qualified.namespace);
    }
    if (!isSafeSegment(namespace)) throw notFound(namespace);
    return path.join(this.storageDir, namespace);
  }

  private skillDir(author: string, name: string): string {
    if (!isSafeSegment(name)) throw notFound(name);
    return path.join(this.namespaceDir(author), name);
  }

  private versionDir(author: string, name: string, version: string): string {
    if (!isSafeSegment(version)) throw notFound(version);
    return path.join(this.skillDir(author, name), version);
  }

  /** Root directory of an upstream's mirrored skills (used for upstream state). */
  get upstreamsRoot(): string {
    return path.join(this.storageDir, UPSTREAMS_DIR);
  }

  /** List all skills, optionally filtered by search term. FR-011 */
  async listSkills(search?: string): Promise<SkillSummary[]> {
    const results: SkillSummary[] = [];

    for (const { namespace, dir } of await this.namespaceDirs()) {
      let names: string[];
      try {
        names = await fs.promises.readdir(dir);
      } catch {
        continue;
      }

      for (const name of names) {
        if (!isSafeSegment(name)) continue;
        const nameStat = await fs.promises.stat(path.join(dir, name)).catch(() => null);
        if (!nameStat?.isDirectory()) continue;

        const versions = await this.sortedVersions(namespace, name);
        if (versions.length === 0) continue;

        const latest = versions[0];
        const skillName = `${namespace}/${name}`;

        if (search) {
          const term = search.toLowerCase();
          const matchesName = skillName.toLowerCase().includes(term);
          const matchesTags = latest.tags.some((t) => t.toLowerCase().includes(term));
          if (!matchesName && !matchesTags) continue;
        }

        const totalDownloads = versions.reduce((sum, v) => sum + (v.downloads ?? 0), 0);

        const summary: SkillSummary = {
          name: skillName,
          latestVersion: latest.version,
          description: latest.description,
          author: latest.author,
          tags: latest.tags,
          homepage: latest.homepage,
          downloads: totalDownloads,
        };
        if (latest.source) summary.source = latest.source;
        results.push(summary);
      }
    }
    return results;
  }

  /**
   * Every namespace directory with its addressable namespace: local namespaces first,
   * then `<id>:<ns>` entries under `.upstreams/`. Hidden and unsafe entries are skipped.
   */
  private async namespaceDirs(): Promise<Array<{ namespace: string; dir: string }>> {
    const out: Array<{ namespace: string; dir: string }> = [];
    for (const ns of await listSubdirs(this.storageDir)) {
      out.push({ namespace: ns, dir: path.join(this.storageDir, ns) });
    }
    for (const id of await listSubdirs(this.upstreamsRoot)) {
      const idDir = path.join(this.upstreamsRoot, id);
      for (const ns of await listSubdirs(idDir)) {
        out.push({ namespace: `${id}${UPSTREAM_SEPARATOR}${ns}`, dir: path.join(idDir, ns) });
      }
    }
    return out;
  }

  /** List all versions for a skill, semver descending. FR-012 */
  async listVersions(author: string, name: string): Promise<SkillVersion[]> {
    let dir: string;
    try {
      dir = this.skillDir(author, name);
    } catch {
      return [];
    }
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
  async saveSkill(
    manifest: SkillManifest,
    tarballPath: string,
    options: SaveSkillOptions = {},
  ): Promise<void> {
    const { name } = getManifestCoordinates(manifest);
    const namespace = options.namespace ?? getManifestCoordinates(manifest).namespace;
    const dir = this.versionDir(namespace, name, manifest.version);
    await fs.promises.mkdir(path.dirname(dir), { recursive: true });

    const sha256 = await computeFileSha256(tarballPath);
    const storedManifest: StoredManifest = {
      ...manifest,
      sha256,
      publishedAt: new Date().toISOString(),
    };
    if (options.source) storedManifest.source = options.source;

    // Publish the manifest and tarball together. Readers cannot see a half-written version.
    const staging = await fs.promises.mkdtemp(path.join(path.dirname(dir), ".incoming-"));
    try {
      await fs.promises.writeFile(
        path.join(staging, "SKILL.md"),
        serializeStoredManifest(storedManifest),
      );
      await fs.promises.copyFile(tarballPath, path.join(staging, "skill.tgz"));
      await fs.promises.rename(staging, dir);
    } finally {
      await fs.promises.rm(staging, { recursive: true, force: true });
    }
  }

  /** Check if a version already exists. FR-016 */
  async exists(author: string, name: string, version: string): Promise<boolean> {
    try {
      const dir = this.versionDir(author, name, version);
      const manifest = await readStoredManifest(dir);
      return (
        manifest.version === version &&
        (await fs.promises.stat(path.join(dir, "skill.tgz"))).isFile()
      );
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

      // Remove the namespace dir if now empty
      const authorDir = this.namespaceDir(author);
      const authorContents = await fs.promises.readdir(authorDir).catch(() => [] as string[]);
      if (authorContents.length === 0) {
        await fs.promises.rm(authorDir, { recursive: true, force: true });
      }
    }
  }

  /** Read and sort versions for author/name semver-descending. */
  private async sortedVersions(author: string, name: string): Promise<SkillVersion[]> {
    let dir: string;
    let versionDirs: string[];
    try {
      dir = this.skillDir(author, name);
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
        if (!isSafeSegment(v)) continue;
        const m = await readStoredManifest(path.join(dir, v));
        const entry: SkillVersion = {
          version: m.version,
          description: m.description,
          author: m.author,
          tags: m.tags ?? [],
          license: m.license,
          homepage: m.homepage,
          publishedAt: m.publishedAt ?? new Date().toISOString(),
          downloads: counts[m.version] ?? 0,
        };
        if (m.source) entry.source = m.source;
        versions.push(entry);
      } catch {
        // skip corrupt or incomplete version directories
      }
    }

    // Semver descending; "unknown" and any non-semver label sorts after concrete versions.
    versions.sort((a, b) => {
      const ab = semver.parse(b.version);
      const aa = semver.parse(a.version);
      if (ab && aa) return semver.compare(ab, aa);
      if (ab) return -1;
      if (aa) return 1;
      return b.version.localeCompare(a.version);
    });
    return versions;
  }
}

/** Names of non-hidden subdirectories of dir; [] when dir does not exist. */
async function listSubdirs(dir: string): Promise<string[]> {
  let entries: fs.Dirent[];
  try {
    entries = await fs.promises.readdir(dir, { withFileTypes: true });
  } catch (err: unknown) {
    if ((err as NodeJS.ErrnoException).code === "ENOENT") return [];
    throw err;
  }
  return entries.filter((e) => e.isDirectory() && isSafeSegment(e.name)).map((e) => e.name);
}

export async function computeFileSha256(filePath: string): Promise<string> {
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

  const stored: StoredManifest = {
    ...manifest,
    sha256: requireStoredField(metadata.sha256 ?? frontmatter.sha256, "sha256"),
    publishedAt: requireStoredField(metadata.publishedAt ?? frontmatter.publishedAt, "publishedAt"),
  };
  if (typeof metadata.upstream === "string" && typeof metadata.upstreamType === "string") {
    stored.source = { upstream: metadata.upstream, type: metadata.upstreamType };
    if (typeof metadata.upstreamUrl === "string") stored.source.url = metadata.upstreamUrl;
  }
  return stored;
}

/** Read a registry-managed field, preferring the canonical nested location. */
function requireStoredField(value: unknown, field: string): string {
  if (typeof value !== "string" || value.trim() === "") {
    throw new Error(`SKILL.md is missing required stored field: ${field}`);
  }
  return value;
}

function serializeStoredManifest(manifest: StoredManifest): string {
  const extra: Record<string, string> = {};
  if (manifest.source) {
    extra.upstream = manifest.source.upstream;
    extra.upstreamType = manifest.source.type;
    if (manifest.source.url) extra.upstreamUrl = manifest.source.url;
  }
  extra.sha256 = manifest.sha256;
  extra.publishedAt = manifest.publishedAt;
  return `${renderManifestFrontmatter(manifest, extra)}\n`;
}

/**
 * Render a manifest as canonical nested SKILL.md frontmatter (including the closing
 * `---` and a trailing newline). `extra` adds registry-managed string fields under
 * `metadata`. Shared by storage and upstream imports so both emit the same shape.
 */
export function renderManifestFrontmatter(
  manifest: SkillManifest,
  extra: Record<string, string> = {},
): string {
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

  for (const [key, value] of Object.entries(extra)) {
    lines.push(`  ${key}: ${JSON.stringify(value)}`);
  }

  lines.push("---", "");

  return lines.join("\n");
}
