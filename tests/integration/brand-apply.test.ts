/**
 * Integration tests: brand profile activation and repository-wide field substitution.
 * RED phase — these tests must FAIL before implementation exists.
 */
import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { useTempDir } from '../helpers/fixtures.js';
import { buildBrandConfigYaml, buildInventoryYaml } from '../helpers/brand-fixtures.js';
import { applyBrand, ApplyOptions, ApplyResult } from '../../scripts/brand-apply.js';

const { getPath } = useTempDir();

function setupWorkspace(
  dir: string,
  active: string,
  profiles: Record<string, Parameters<typeof buildBrandConfigYaml>[1][string]>,
  inventoryFields: Array<{ field: string; files: string[] }>,
  fileContents: Record<string, string>,
): { configPath: string; inventoryPath: string } {
  const configPath = path.join(dir, 'brand.config.yaml');
  const inventoryPath = path.join(dir, 'brand-inventory.yaml');
  fs.writeFileSync(configPath, buildBrandConfigYaml(active, profiles), 'utf-8');
  fs.writeFileSync(inventoryPath, buildInventoryYaml(inventoryFields), 'utf-8');
  for (const [rel, content] of Object.entries(fileContents)) {
    const abs = path.join(dir, rel);
    fs.mkdirSync(path.dirname(abs), { recursive: true });
    fs.writeFileSync(abs, content, 'utf-8');
  }
  return { configPath, inventoryPath };
}

describe('applyBrand', () => {
  it('replaces org_name in mapped files when switching from source to target profile', async () => {
    const dir = getPath();
    const { configPath, inventoryPath } = setupWorkspace(
      dir,
      'source',  // active = source (has 'old-org' values currently in files)
      {
        source: {
          orgName: 'old-org',
          projectName: 'Old Platform',
          npmCliPackage: '@old-org/skillkit',
          npmRegistryPackage: '@old-org/registry',
          npmTestsPackage: '@old-org/tests',
          repoUrl: 'https://github.com/old-org/repo',
          dockerImage: 'ghcr.io/old-org/registry',
        },
        acme: {
          orgName: 'acme',
          projectName: 'Acme Platform',
          npmCliPackage: '@acme/skillkit',
          npmRegistryPackage: '@acme/registry',
          npmTestsPackage: '@acme/tests',
          repoUrl: 'https://github.com/acme/repo',
          dockerImage: 'ghcr.io/acme/registry',
        },
      },
      [{ field: 'org_name', files: ['README.md'] }],
      { 'README.md': 'old-org is the organization' },
    );
    const opts: ApplyOptions = { configPath, inventoryPath, repoRoot: dir, profile: 'acme' };
    const result: ApplyResult = await applyBrand(opts);
    expect(result.totalReplacements).toBeGreaterThan(0);
    const content = fs.readFileSync(path.join(dir, 'README.md'), 'utf-8');
    expect(content).toContain('acme');
    expect(content).not.toContain('old-org');
  });

  it('replaces multiple fields in multiple files', async () => {
    const dir = getPath();
    const { configPath, inventoryPath } = setupWorkspace(
      dir,
      'source',
      {
        source: {
          orgName: 'old-org',
          projectName: 'Old Platform',
          npmCliPackage: '@old-org/skillkit',
          npmRegistryPackage: '@old-org/registry',
          npmTestsPackage: '@old-org/tests',
          repoUrl: 'https://github.com/old-org/repo',
          dockerImage: 'ghcr.io/old-org/registry',
        },
        acme: {
          orgName: 'acme',
          projectName: 'Acme Platform',
          npmCliPackage: '@acme/skillkit',
          npmRegistryPackage: '@acme/registry',
          npmTestsPackage: '@acme/tests',
          repoUrl: 'https://github.com/acme/repo',
          dockerImage: 'ghcr.io/acme/registry',
        },
      },
      [
        { field: 'org_name', files: ['README.md', 'AGENTS.md'] },
        { field: 'project_name', files: ['README.md'] },
      ],
      {
        'README.md': 'old-org and Old Platform here',
        'AGENTS.md': 'old-org reference here',
      },
    );
    const result = await applyBrand({ configPath, inventoryPath, repoRoot: dir, profile: 'acme' });
    expect(result.totalReplacements).toBeGreaterThan(0);
    const readme = fs.readFileSync(path.join(dir, 'README.md'), 'utf-8');
    expect(readme).toContain('acme');
    expect(readme).toContain('Acme Platform');
    const agents = fs.readFileSync(path.join(dir, 'AGENTS.md'), 'utf-8');
    expect(agents).toContain('acme');
  });

  it('supports profile override via --profile option', async () => {
    const dir = getPath();
    const { configPath, inventoryPath } = setupWorkspace(
      dir,
      'acme',
      {
        acme: {
          orgName: 'acme',
          projectName: 'Acme Platform',
          npmCliPackage: '@acme/skillkit',
          npmRegistryPackage: '@acme/registry',
          npmTestsPackage: '@acme/tests',
          repoUrl: 'https://github.com/acme/repo',
          dockerImage: 'ghcr.io/acme/registry',
        },
        beta: {
          orgName: 'beta-org',
          projectName: 'Beta Platform',
          npmCliPackage: '@beta-org/skillkit',
          npmRegistryPackage: '@beta-org/registry',
          npmTestsPackage: '@beta-org/tests',
          repoUrl: 'https://github.com/beta-org/repo',
          dockerImage: 'ghcr.io/beta-org/registry',
        },
      },
      [{ field: 'org_name', files: ['README.md'] }],
      { 'README.md': 'acme text here' },
    );
    await applyBrand({ configPath, inventoryPath, repoRoot: dir, profile: 'beta' });
    const content = fs.readFileSync(path.join(dir, 'README.md'), 'utf-8');
    expect(content).toContain('beta-org');
  });

  it('skips substitution for optional fields that are blank/null (FR-010)', async () => {
    const dir = getPath();
    const { configPath, inventoryPath } = setupWorkspace(
      dir,
      'source',
      {
        source: {
          orgName: 'old-org',
          projectName: 'Old Platform',
          npmCliPackage: '@old-org/skillkit',
          npmRegistryPackage: '@old-org/registry',
          npmTestsPackage: '@old-org/tests',
          repoUrl: 'https://github.com/old-org/repo',
          dockerImage: 'ghcr.io/old-org/registry',
          wikiUrl: 'https://old-wiki.example.com',
        },
        acme: {
          orgName: 'acme',
          projectName: 'Acme Platform',
          npmCliPackage: '@acme/skillkit',
          npmRegistryPackage: '@acme/registry',
          npmTestsPackage: '@acme/tests',
          repoUrl: 'https://github.com/acme/repo',
          dockerImage: 'ghcr.io/acme/registry',
          // wiki_url intentionally omitted → blank in acme profile
        },
      },
      [
        { field: 'org_name', files: ['README.md'] },
        { field: 'wiki_url', files: ['README.md'] },
      ],
      { 'README.md': 'old-org and https://old-wiki.example.com docs' },
    );
    await applyBrand({ configPath, inventoryPath, repoRoot: dir, profile: 'acme' });
    const content = fs.readFileSync(path.join(dir, 'README.md'), 'utf-8');
    // org_name replaced, wiki_url skipped (blank in acme profile → FR-010)
    expect(content).toContain('acme');
    expect(content).toContain('https://old-wiki.example.com'); // original preserved
  });

  it('updates the active profile in brand.config.yaml when --activate is used', async () => {
    const dir = getPath();
    const { configPath, inventoryPath } = setupWorkspace(
      dir,
      'acme',
      {
        acme: {
          orgName: 'acme',
          projectName: 'Acme Platform',
          npmCliPackage: '@acme/skillkit',
          npmRegistryPackage: '@acme/registry',
          npmTestsPackage: '@acme/tests',
          repoUrl: 'https://github.com/acme/repo',
          dockerImage: 'ghcr.io/acme/registry',
        },
        beta: {
          orgName: 'beta-org',
          projectName: 'Beta Platform',
          npmCliPackage: '@beta-org/skillkit',
          npmRegistryPackage: '@beta-org/registry',
          npmTestsPackage: '@beta-org/tests',
          repoUrl: 'https://github.com/beta-org/repo',
          dockerImage: 'ghcr.io/beta-org/registry',
        },
      },
      [{ field: 'org_name', files: ['README.md'] }],
      { 'README.md': 'acme text here' },
    );
    await applyBrand({ configPath, inventoryPath, repoRoot: dir, profile: 'beta', activate: true });
    const updated = fs.readFileSync(configPath, 'utf-8');
    expect(updated).toMatch(/^active:\s*beta/m);
  });

  it('returns a summary with changedFiles and totalReplacements', async () => {
    const dir = getPath();
    const { configPath, inventoryPath } = setupWorkspace(
      dir,
      'source',
      {
        source: {
          orgName: 'old-org',
          projectName: 'Old Platform',
          npmCliPackage: '@old-org/skillkit',
          npmRegistryPackage: '@old-org/registry',
          npmTestsPackage: '@old-org/tests',
          repoUrl: 'https://github.com/old-org/repo',
          dockerImage: 'ghcr.io/old-org/registry',
        },
        acme: {
          orgName: 'acme',
          projectName: 'Acme Platform',
          npmCliPackage: '@acme/skillkit',
          npmRegistryPackage: '@acme/registry',
          npmTestsPackage: '@acme/tests',
          repoUrl: 'https://github.com/acme/repo',
          dockerImage: 'ghcr.io/acme/registry',
        },
      },
      [{ field: 'org_name', files: ['file1.txt', 'file2.txt'] }],
      { 'file1.txt': 'old-org here', 'file2.txt': 'no match here' },
    );
    const result = await applyBrand({ configPath, inventoryPath, repoRoot: dir, profile: 'acme' });
    expect(result.changedFiles).toBe(1);
    expect(result.totalReplacements).toBe(1);
  });
});
