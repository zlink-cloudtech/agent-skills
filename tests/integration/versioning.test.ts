import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, it, expect } from 'vitest';
import yaml from 'js-yaml';

/**
 * Tests for the unified versioning strategy (docs/ci-cd.md).
 *
 * VERSION is the single source of truth. All four manifests must match it:
 *   backend/package.json  →  version
 *   cli/package.json      →  version
 *   Chart.yaml            →  appVersion (and version must be valid semver)
 *
 * Also unit-tests the patch bump arithmetic mirrored in version-bump.sh.
 */

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(__dirname, '../..');
const VERSION_FILE = path.join(REPO_ROOT, 'VERSION');
const CHART_YAML = path.join(REPO_ROOT, 'charts', 'skills-registry', 'Chart.yaml');

function readVersion(): string {
  return fs.readFileSync(VERSION_FILE, 'utf8').trim();
}

function bumpPatch(version: string): string {
  const [major, minor, patch] = version.split('.').map(Number);
  return `${major}.${minor}.${patch + 1}`;
}

// ── VERSION file ──────────────────────────────────────────────────────────────

describe('VERSION file', () => {
  it('exists at repo root', () => {
    expect(fs.existsSync(VERSION_FILE)).toBe(true);
  });

  it('contains a valid semver string (x.y.z)', () => {
    expect(readVersion()).toMatch(/^\d+\.\d+\.\d+$/);
  });
});

// ── Cross-manifest consistency ────────────────────────────────────────────────

describe('version consistency across manifests', () => {
  it('backend/package.json matches VERSION', () => {
    const version = readVersion();
    const { version: pkgVersion } = JSON.parse(
      fs.readFileSync(path.join(REPO_ROOT, 'backend', 'package.json'), 'utf8'),
    ) as { version: string };
    expect(pkgVersion).toBe(version);
  });

  it('cli/package.json matches VERSION', () => {
    const version = readVersion();
    const { version: pkgVersion } = JSON.parse(
      fs.readFileSync(path.join(REPO_ROOT, 'cli', 'package.json'), 'utf8'),
    ) as { version: string };
    expect(pkgVersion).toBe(version);
  });

  it('Chart.yaml appVersion matches VERSION', () => {
    const version = readVersion();
    const chart = yaml.load(fs.readFileSync(CHART_YAML, 'utf8')) as Record<string, unknown>;
    expect(String(chart.appVersion)).toBe(version);
  });

  it('Chart.yaml version is valid semver', () => {
    const chart = yaml.load(fs.readFileSync(CHART_YAML, 'utf8')) as Record<string, unknown>;
    expect(String(chart.version)).toMatch(/^\d+\.\d+\.\d+$/);
  });
});

// ── Patch bump arithmetic (mirrors version-bump.sh logic) ─────────────────────

describe('patch version bump', () => {
  it('0.2.0 → 0.2.1', () => {
    expect(bumpPatch('0.2.0')).toBe('0.2.1');
  });

  it('1.9.9 → 1.9.10', () => {
    expect(bumpPatch('1.9.9')).toBe('1.9.10');
  });

  it('0.0.0 → 0.0.1', () => {
    expect(bumpPatch('0.0.0')).toBe('0.0.1');
  });

  it('current VERSION produces a valid semver after bump', () => {
    expect(bumpPatch(readVersion())).toMatch(/^\d+\.\d+\.\d+$/);
  });
});
