import fs from "node:fs";
import path from "node:path";
import type { SkillSummary } from "../types/skill.js";
import type { RegistryClient } from "./registry-client.js";
import { getInstalledVersion } from "./meta-store.js";

/** One selectable item in the interactive skill list (latest version only) */
export interface SkillCatalogEntry {
  /** Format: "<author>/<name>" */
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
  };
}

/**
 * Fetch the full catalog from the registry, check local install state,
 * and return a sorted list of SkillCatalogEntry values.
 *
 * Uses parallel `Promise.allSettled` for per-skill version metadata.
 * Falls back gracefully when individual skill metadata is unavailable.
 */
export async function buildCatalogEntries(
  client: RegistryClient,
  skillsBase: string,
): Promise<SkillCatalogEntry[]> {
  const summaries: SkillSummary[] = await client.listSkills();

  // Fetch enriched description + check install state in parallel
  const entries = await Promise.allSettled(
    summaries.map(async (summary): Promise<SkillCatalogEntry> => {
      const [author, name] = summary.name.split("/");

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

      // Check meta store first; fall back to filesystem existence for skills
      // installed outside of skillkit (e.g. manually, or older versions that
      // did not write meta entries).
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

  // Collect successful results; silently skip entries that errored
  const result: SkillCatalogEntry[] = [];
  for (const outcome of entries) {
    if (outcome.status === "fulfilled") {
      result.push(outcome.value);
    }
  }

  return result.sort((a, b) => a.ref.localeCompare(b.ref));
}
