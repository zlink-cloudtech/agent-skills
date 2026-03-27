/**
 * Integration tests: inventory loading and field mapping resolution
 * RED phase — these tests must FAIL before implementation exists.
 */
import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { useTempDir } from '../helpers/fixtures.js';
import { loadInventory, resolveFieldFiles } from '../../scripts/lib/brand-inventory.js';

const { getPath } = useTempDir();

const SAMPLE_INVENTORY = `version: 1
fields:
  - field: org_name
    files:
      - "README.md"
      - "package.json"
  - field: docker_image
    files:
      - "README.md"
    pattern: 'ghcr\.io/[^/]+/[^\\s]+'
`;

describe('loadInventory', () => {
  it('loads valid inventory YAML', async () => {
    const dir = getPath();
    const p = path.join(dir, 'brand-inventory.yaml');
    fs.writeFileSync(p, SAMPLE_INVENTORY, 'utf-8');
    const inv = await loadInventory(p);
    expect(inv.version).toBe(1);
    expect(inv.fields).toHaveLength(2);
  });

  it('throws when inventory file is missing', async () => {
    await expect(loadInventory('/non-existent/brand-inventory.yaml')).rejects.toThrow();
  });

  it('throws when version field is missing', async () => {
    const dir = getPath();
    const p = path.join(dir, 'brand-inventory.yaml');
    fs.writeFileSync(p, `fields:\n  - field: org_name\n    files: []\n`, 'utf-8');
    await expect(loadInventory(p)).rejects.toThrow(/version/i);
  });

  it('throws when fields is empty', async () => {
    const dir = getPath();
    const p = path.join(dir, 'brand-inventory.yaml');
    fs.writeFileSync(p, `version: 1\nfields: []\n`, 'utf-8');
    await expect(loadInventory(p)).rejects.toThrow(/field/i);
  });
});

describe('resolveFieldFiles', () => {
  it('returns field entries for a given field name', async () => {
    const dir = getPath();
    const p = path.join(dir, 'brand-inventory.yaml');
    fs.writeFileSync(p, SAMPLE_INVENTORY, 'utf-8');
    const inv = await loadInventory(p);
    const entries = resolveFieldFiles(inv, 'org_name');
    expect(entries).toHaveLength(1);
    expect(entries[0].files).toContain('README.md');
  });

  it('returns empty array for unknown field', async () => {
    const dir = getPath();
    const p = path.join(dir, 'brand-inventory.yaml');
    fs.writeFileSync(p, SAMPLE_INVENTORY, 'utf-8');
    const inv = await loadInventory(p);
    const entries = resolveFieldFiles(inv, 'nonexistent_field');
    expect(entries).toHaveLength(0);
  });

  it('includes pattern when defined for a field', async () => {
    const dir = getPath();
    const p = path.join(dir, 'brand-inventory.yaml');
    fs.writeFileSync(p, SAMPLE_INVENTORY, 'utf-8');
    const inv = await loadInventory(p);
    const entries = resolveFieldFiles(inv, 'docker_image');
    expect(entries[0].pattern).toBeDefined();
  });
});
