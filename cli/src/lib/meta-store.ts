import fs from "node:fs";
import path from "node:path";

export interface MetaEntry {
  /** Original author/name ref used to download the skill */
  ref: string;
  /** Installed version (semver) */
  version: string;
  /** ISO 8601 timestamp of installation */
  installedAt: string;
  /** "registry" (default when absent) | "local" */
  source?: "registry" | "local";
  /** Relative path from project root to local skill directory (e.g. "skills.local/my-tool").
   *  Present only when source === "local". */
  localPath?: string;
}

export interface MetaStore {
  version: 1;
  skills: Record<string, MetaEntry>;
}

const META_FILENAME = ".skillkit-meta.json";

/** Returns the path to the meta file for a given skills base directory. */
export function resolveMetaPath(skillsBase: string): string {
  return path.join(skillsBase, META_FILENAME);
}

/** Read the meta store from disk. Returns an empty store if the file does not exist. */
export async function readMeta(skillsBase: string): Promise<MetaStore> {
  const metaPath = resolveMetaPath(skillsBase);
  try {
    const raw = await fs.promises.readFile(metaPath, "utf8");
    return JSON.parse(raw) as MetaStore;
  } catch {
    return { version: 1, skills: {} };
  }
}

/** Write the meta store to disk (creates parent dirs as needed). */
export async function writeMeta(skillsBase: string, store: MetaStore): Promise<void> {
  const metaPath = resolveMetaPath(skillsBase);
  await fs.promises.mkdir(skillsBase, { recursive: true });
  await fs.promises.writeFile(metaPath, JSON.stringify(store, null, 2) + "\n", "utf8");
}

/** Return the installed version for a skill name, or undefined if not tracked. */
export async function getInstalledVersion(
  skillsBase: string,
  name: string,
): Promise<string | undefined> {
  const store = await readMeta(skillsBase);
  return store.skills[name]?.version;
}

/** Upsert an entry in the meta store for the given skill name. */
export async function setInstalledEntry(
  skillsBase: string,
  name: string,
  entry: MetaEntry,
): Promise<void> {
  const store = await readMeta(skillsBase);
  store.skills[name] = entry;
  await writeMeta(skillsBase, store);
}
