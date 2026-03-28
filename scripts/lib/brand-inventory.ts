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

export interface Inventory {
  version: number;
  fields: InventoryEntry[];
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

  return {
    version: doc["version"] as number,
    fields: fields as InventoryEntry[],
  };
}

/**
 * Return all inventory entries that map to the given brand profile field name.
 * Returns empty array if the field is not in the inventory.
 */
export function resolveFieldFiles(inventory: Inventory, fieldName: string): InventoryEntry[] {
  return inventory.fields.filter((e) => e.field === fieldName);
}
