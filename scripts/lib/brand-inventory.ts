/**
 * Brand inventory parser and profile-field resolver.
 * Reads brand-inventory.yaml and provides field → file mapping.
 */
import fs from "node:fs";
import yaml from "js-yaml";

export interface InventoryEntry {
  field: string;
  files: string[];
  pattern?: string;
  literal?: boolean;
}

export interface SymlinkEntry {
  /** Symlink path (relative to repo root) that will point to a profile-specific target. */
  file: string;
  /**
   * Template for the target file name. Use `{profile}` as placeholder for the
   * active profile name.  Example: `"README.md.{profile}"`.
   */
  target: string;
}

export interface Inventory {
  version: number;
  fields: InventoryEntry[];
  symlinks?: SymlinkEntry[];
}

/** Load and validate brand-inventory.yaml from the given path. */
export async function loadInventory(inventoryPath: string): Promise<Inventory> {
  let raw: string;
  try {
    raw = await fs.promises.readFile(inventoryPath, "utf-8");
  } catch {
    throw new Error(`Cannot read inventory file: ${inventoryPath}`);
  }

  const doc = yaml.load(raw) as Record<string, unknown>;

  if (!doc || typeof doc !== "object") {
    throw new Error("brand-inventory.yaml must be a YAML mapping");
  }

  if (typeof doc["version"] !== "number") {
    throw new Error('brand-inventory.yaml: "version" must be a number');
  }

  const fields = doc["fields"];
  if (!Array.isArray(fields) || fields.length === 0) {
    throw new Error('brand-inventory.yaml: "fields" must be a non-empty array');
  }

  // Optional symlinks section
  const symlinks = doc["symlinks"];
  const parsedSymlinks: SymlinkEntry[] = [];
  if (symlinks != null) {
    if (!Array.isArray(symlinks)) {
      throw new Error('brand-inventory.yaml: "symlinks" must be an array');
    }
    for (const entry of symlinks) {
      if (
        !entry ||
        typeof entry !== "object" ||
        typeof entry.file !== "string" ||
        typeof entry.target !== "string"
      ) {
        throw new Error(
          'brand-inventory.yaml: each symlinks entry must have "file" and "target" strings',
        );
      }
      parsedSymlinks.push({ file: entry.file, target: entry.target });
    }
  }

  return {
    version: doc["version"] as number,
    fields: fields as InventoryEntry[],
    symlinks: parsedSymlinks.length > 0 ? parsedSymlinks : undefined,
  };
}

/**
 * Return all inventory entries that map to the given brand profile field name.
 * Returns empty array if the field is not in the inventory.
 */
export function resolveFieldFiles(inventory: Inventory, fieldName: string): InventoryEntry[] {
  return inventory.fields.filter((e) => e.field === fieldName);
}

export interface ResolvedSymlink {
  /** The symlink path (relative to repo root). */
  link: string;
  /** The resolved target file name (profile placeholder expanded). */
  target: string;
}

/**
 * Expand `{profile}` placeholders in symlink entries and return the resolved
 * link → target pairs for the given profile name.
 */
export function resolveSymlinks(
  inventory: Inventory,
  profileName: string,
): ResolvedSymlink[] {
  if (!inventory.symlinks) return [];
  return inventory.symlinks.map((entry) => ({
    link: entry.file,
    target: entry.target.replace(/\{profile\}/g, profileName),
  }));
}
