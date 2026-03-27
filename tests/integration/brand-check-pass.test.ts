/**
 * Integration tests: brand-check passes when all identifiers are mapped in inventory.
 * RED phase — these tests must FAIL before implementation exists.
 */
import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { useTempDir } from '../helpers/fixtures.js';
import { buildInventoryYaml } from '../helpers/brand-fixtures.js';
import { checkBrand } from '../../scripts/brand-check.js';

const { getPath } = useTempDir();

describe('checkBrand (pass cases)', () => {
  it('passes when all brand identifiers in scanned files are registered in inventory', async () => {
    const dir = getPath();
    const inventoryPath = path.join(dir, 'brand-inventory.yaml');
    // README.md is mapped in inventory for org_name
    fs.writeFileSync(
      inventoryPath,
      buildInventoryYaml([{ field: 'org_name', files: ['README.md'] }]),
      'utf-8',
    );
    fs.writeFileSync(path.join(dir, 'README.md'), 'zlink-cloudtech org name here\n', 'utf-8');

    const result = await checkBrand({
      inventoryPath,
      repoRoot: dir,
      filesToScan: ['README.md'],
      knownOrgValues: ['zlink-cloudtech'],
    });
    expect(result.passed).toBe(true);
    expect(result.violations).toHaveLength(0);
  });

  it('passes when no brand identifiers appear in scanned files', async () => {
    const dir = getPath();
    const inventoryPath = path.join(dir, 'brand-inventory.yaml');
    fs.writeFileSync(
      inventoryPath,
      buildInventoryYaml([{ field: 'org_name', files: ['README.md'] }]),
      'utf-8',
    );
    fs.writeFileSync(path.join(dir, 'clean.md'), 'This file has no brand identifiers.\n', 'utf-8');

    const result = await checkBrand({
      inventoryPath,
      repoRoot: dir,
      filesToScan: ['clean.md'],
      knownOrgValues: ['zlink-cloudtech'],
    });
    expect(result.passed).toBe(true);
  });

  it('passes when scanned file list is empty', async () => {
    const dir = getPath();
    const inventoryPath = path.join(dir, 'brand-inventory.yaml');
    fs.writeFileSync(
      inventoryPath,
      buildInventoryYaml([{ field: 'org_name', files: ['README.md'] }]),
      'utf-8',
    );

    const result = await checkBrand({
      inventoryPath,
      repoRoot: dir,
      filesToScan: [],
      knownOrgValues: ['zlink-cloudtech'],
    });
    expect(result.passed).toBe(true);
  });
});
