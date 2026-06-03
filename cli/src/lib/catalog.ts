import fs from "node:fs";
import path from "node:path";
import type { SkillSummary } from "../types/skill.js";
import type { RegistryClient } from "./registry-client.js";
import { getInstalledVersion } from "./meta-store.js";
import { scanLocalSkills } from "./local-scanner.js";

/** One selectable item in the interactive skill list (latest version only) */
export interface SkillCatalogEntry {
  /** Format: "<namespace>/<name>" for registry and local published refs */
  ref: string;
  name: string;
  author: string;
  latestVersion: string;
  /** Description text; guaranteed non-empty after fallback substitution */
  description: string;
  /** Formatted download count (e.g. "42") or "—" when no data is available */
  downloadCountDisplay: string;
  /** True when any version of the skill is tracked in .skillkit-meta.json */
  isInstalled: boolean;
  /** Source of the skill: registry or local skills.local/ directory */
  source: "registry" | "local";
  /** For local skills: relative path from CWD to the skill dir (e.g. "skills.local/my-tool") */
  localPath?: string;
  /** True when the local SKILL.md has draft: true */
  isDraft?: boolean;
}

const DESCRIPTION_FALLBACK = "No description available.";

/**
 * Build a SkillCatalogEntry from raw registry summary + local install state.
 * Pure function — does NOT perform async I/O (use buildCatalogEntries for that).
 */
export function buildCatalogEntry(
  summary: {
    author: string;
    name: string;
    latestVersion: string;
    description?: string;
    downloads?: number;
  },
  opts: { installedVersion: string | undefined },
): SkillCatalogEntry {
  return {
    ref: `${summary.author}/${summary.name}`,
    name: summary.name,
    author: summary.author,
    latestVersion: summary.latestVersion,
    description: summary.description?.trim() || DESCRIPTION_FALLBACK,
    downloadCountDisplay: summary.downloads != null ? String(summary.downloads) : "—",
    isInstalled: !!opts.installedVersion,
    source: "registry",
  };
}

/**
 * Fetch the full catalog from the registry, check local install state,
 * and return a sorted list of SkillCatalogEntry values.
 *
 * Local skills from `skills.local/` (relative to `cwd`) are merged in, sorted
 * first (FR-003), and deduplicated against registry entries by dirName (FR-006).
 *
 * Uses parallel `Promise.allSettled` for per-skill version metadata.
 * Falls back gracefully when individual skill metadata is unavailable.
 */
export async function buildCatalogEntries(
  client: RegistryClient,
  skillsBase: string,
  cwd: string = process.cwd(),
): Promise<SkillCatalogEntry[]> {
  // Fetch local skills + registry list in parallel; registry errors surfaced to caller
  const [localEntries, summaries] = await Promise.all([
    scanLocalSkills(cwd).catch(() => []),
    client.listSkills() as Promise<SkillSummary[]>,
  ]);

  // Build local catalog entries
  const localCatalog: SkillCatalogEntry[] = await Promise.all(
    localEntries.map(async (local): Promise<SkillCatalogEntry> => {
      const installedVersion = await getInstalledVersion(skillsBase, local.dirName).catch(
        () => undefined,
      );
      const namespace = local.manifest.organization ?? local.manifest.author ?? "local";
      return {
        ref: `${namespace}/${local.manifest.name}`,
        name: local.manifest.name,
        author: namespace,
        latestVersion: local.manifest.version,
        description:
          (local.manifest.description as string | undefined)?.trim() || DESCRIPTION_FALLBACK,
        downloadCountDisplay: "—",
        isInstalled: !!installedVersion,
        source: "local",
        localPath: local.localPath,
        isDraft: (local.manifest.draft as boolean | undefined) === true,
      };
    }),
  );

  // Build set of local dirNames for dedup (FR-006)
  const localSkillNames = new Set(localEntries.map((l) => l.manifest.name));

  // Fetch enriched description + check install state in parallel for registry skills
  const entries = await Promise.allSettled(
    summaries.map(async (summary): Promise<SkillCatalogEntry> => {
      const [author, name] = summary.name.split("/");

      // Skip registry entries whose name matches a local dirName (FR-006)
      if (localSkillNames.has(name)) {
        return null as unknown as SkillCatalogEntry;
      }

      // Try to get richer description from version metadata
      let description = summary.description;
      try {
        const versionMeta = await client.getVersion(author, name, summary.latestVersion);
        if (versionMeta.description?.trim()) {
          description = versionMeta.description;
        }
      } catch {
        // fall through to summary description
      }

      let installedVersion = await getInstalledVersion(skillsBase, name).catch(() => undefined);
      if (!installedVersion) {
        const skillDir = path.join(skillsBase, name);
        try {
          await fs.promises.access(skillDir);
          installedVersion = "(installed)";
        } catch {
          // not present on filesystem
        }
      }

      return buildCatalogEntry(
        {
          author,
          name,
          latestVersion: summary.latestVersion,
          description,
          downloads: summary.downloads,
        },
        { installedVersion },
      );
    }),
  );

  // Collect successful non-null results
  const registryCatalog: SkillCatalogEntry[] = [];
  for (const outcome of entries) {
    if (outcome.status === "fulfilled" && outcome.value !== null) {
      registryCatalog.push(outcome.value);
    }
  }

  // Sort each group alphabetically, then concat local-first (FR-003/FR-004a)
  localCatalog.sort((a, b) => a.name.localeCompare(b.name));
  registryCatalog.sort((a, b) => a.ref.localeCompare(b.ref));

  return [...localCatalog, ...registryCatalog];
}
