import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { describe, it, expect, beforeAll } from 'vitest';
import yaml from 'js-yaml';

/**
 * Workflow Tests — publish.yml (Helm chart job)
 *
 * These tests verify:
 *   1. Chart.yaml is valid and has required fields (static analysis)
 *   2. Workflow YAML is parseable and has the expected structure for Helm job
 *   3. Version bump logic mirrors the workflow shell commands (unit-level)
 *   4. `helm package` produces a valid .tgz (requires helm in PATH)
 */

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(__dirname, '../..');
const CHART_DIR = path.join(REPO_ROOT, 'charts', 'skills-registry');
const CHART_YAML = path.join(CHART_DIR, 'Chart.yaml');
const WORKFLOW_FILE = path.join(REPO_ROOT, '.github', 'workflows', 'chart-publish.yml');

// ── helpers ────────────────────────────────────────────────────────────────────

function readChartYaml(): Record<string, unknown> {
  const raw = fs.readFileSync(CHART_YAML, 'utf8');
  return yaml.load(raw) as Record<string, unknown>;
}

function readWorkflowYaml(): Record<string, unknown> {
  const raw = fs.readFileSync(WORKFLOW_FILE, 'utf8');
  return yaml.load(raw) as Record<string, unknown>;
}

function isHelmAvailable(): boolean {
  try {
    execFileSync('helm', ['version', '--short'], { stdio: 'ignore' });
    return true;
  } catch {
    return false;
  }
}

function bumpPatch(version: string): string {
  const [major, minor, patch] = version.split('.').map(Number);
  return `${major}.${minor}.${patch + 1}`;
}

// ── Chart.yaml validation ──────────────────────────────────────────────────────

describe('Chart.yaml — static validation', () => {
  let chart: Record<string, unknown>;

  beforeAll(() => {
    chart = readChartYaml();
  });

  it('has apiVersion field', () => {
    expect(chart.apiVersion).toBeDefined();
  });

  it('apiVersion is v2', () => {
    expect(chart.apiVersion).toBe('v2');
  });

  it('has name field matching chart directory', () => {
    expect(chart.name).toBe('skills-registry');
  });

  it('has valid semver version', () => {
    const semver = /^\d+\.\d+\.\d+$/;
    expect(String(chart.version)).toMatch(semver);
  });

  it('has valid semver appVersion', () => {
    const semver = /^\d+\.\d+\.\d+$/;
    expect(String(chart.appVersion)).toMatch(semver);
  });

  it('has description', () => {
    expect(typeof chart.description).toBe('string');
    expect((chart.description as string).length).toBeGreaterThan(0);
  });

  it('type is application', () => {
    expect(chart.type).toBe('application');
  });
});

// ── Workflow YAML structure ────────────────────────────────────────────────────

describe('publish.yml — Helm chart job structure', () => {
  let workflow: Record<string, unknown>;

  beforeAll(() => {
    workflow = readWorkflowYaml();
  });

  it('workflow file exists', () => {
    expect(fs.existsSync(WORKFLOW_FILE)).toBe(true);
  });

  it('workflow YAML is parseable', () => {
    expect(workflow).toBeTruthy();
    expect(typeof workflow).toBe('object');
  });

  it('has a name', () => {
    expect(typeof workflow.name).toBe('string');
  });

  it('triggers on push to main', () => {
    const on = workflow.on as Record<string, unknown>;
    const push = on.push as Record<string, unknown>;
    const branches = push.branches as string[];
    expect(branches).toContain('main');
  });

  it('triggers on semver tags (v*.*.*)', () => {
    const on = workflow.on as Record<string, unknown>;
    const push = on.push as Record<string, unknown>;
    const tags = push.tags as string[];
    expect(tags.some((t) => t.includes('v*.*.*'))).toBe(true);
  });

  it('triggers on pull_request to main', () => {
    const on = workflow.on as Record<string, unknown>;
    expect(on.pull_request).toBeDefined();
    const pr = on.pull_request as Record<string, unknown>;
    const branches = pr.branches as string[];
    expect(branches).toContain('main');
  });

  it('filters paths to charts/** and the workflow file', () => {
    const on = workflow.on as Record<string, unknown>;
    const push = on.push as Record<string, unknown>;
    const paths = push.paths as string[];
    expect(paths.some((p) => p.startsWith('charts/'))).toBe(true);
    expect(paths.some((p) => p.includes('chart-publish.yml'))).toBe(true);
  });

  it('has publish-chart job', () => {
    const jobs = workflow.jobs as Record<string, unknown>;
    expect(jobs['publish-chart']).toBeDefined();
  });

  it('job has contents:write and packages:write permissions', () => {
    const jobs = workflow.jobs as Record<string, unknown>;
    const job = jobs['publish-chart'] as Record<string, unknown>;
    const perms = job.permissions as Record<string, string>;
    expect(perms.contents).toBe('write');
    expect(perms.packages).toBe('write');
  });

  it('job uses ubuntu-latest runner', () => {
    const jobs = workflow.jobs as Record<string, unknown>;
    const job = jobs['publish-chart'] as Record<string, unknown>;
    expect(job['runs-on']).toBe('ubuntu-latest');
  });

  it('has Checkout, Install Helm, Lint, Package, Login, Push, Logout steps', () => {
    const jobs = workflow.jobs as Record<string, unknown>;
    const job = jobs['publish-chart'] as Record<string, unknown>;
    const steps = job.steps as Array<Record<string, unknown>>;
    const names = steps.map((s) => String(s.name ?? ''));

    expect(names.some((n) => /checkout/i.test(n))).toBe(true);
    expect(names.some((n) => /helm/i.test(n))).toBe(true);
    expect(names.some((n) => /lint/i.test(n))).toBe(true);
    expect(names.some((n) => /package/i.test(n))).toBe(true);
    expect(names.some((n) => /log.?in/i.test(n))).toBe(true);
    expect(names.some((n) => /push/i.test(n))).toBe(true);
    expect(names.some((n) => /log.?out/i.test(n))).toBe(true);
  });

  it('push step is skipped on pull_request', () => {
    const jobs = workflow.jobs as Record<string, unknown>;
    const job = jobs['publish-chart'] as Record<string, unknown>;
    const steps = job.steps as Array<Record<string, unknown>>;
    const pushStep = steps.find((s) => /push chart/i.test(String(s.name ?? '')));
    expect(pushStep).toBeDefined();
    expect(String(pushStep!.if ?? '')).toContain('pull_request');
  });
});

// ── Version bump logic ─────────────────────────────────────────────────────────

describe('chart version bump logic', () => {
  it('bumps patch: 0.2.0 → 0.2.1', () => {
    expect(bumpPatch('0.2.0')).toBe('0.2.1');
  });

  it('bumps patch: 1.9.9 → 1.9.10', () => {
    expect(bumpPatch('1.9.9')).toBe('1.9.10');
  });

  it('bumps patch: 0.0.0 → 0.0.1', () => {
    expect(bumpPatch('0.0.0')).toBe('0.0.1');
  });

  it('current Chart.yaml version is bump-able', () => {
    const chart = readChartYaml();
    const bumped = bumpPatch(String(chart.version));
    const semver = /^\d+\.\d+\.\d+$/;
    expect(bumped).toMatch(semver);
  });

  it('bumped version is greater than current', () => {
    const chart = readChartYaml();
    const current = String(chart.version).split('.').map(Number);
    const bumped = bumpPatch(String(chart.version)).split('.').map(Number);
    const currentPatch = current[2];
    const bumpedPatch = bumped[2];
    expect(bumpedPatch).toBe(currentPatch + 1);
  });
});

// ── helm package integration ───────────────────────────────────────────────────

describe('helm package — local packaging', () => {
  it.skipIf(!isHelmAvailable())('helm lint passes for charts/skills-registry', () => {
    expect(() => {
      execFileSync('helm', ['lint', CHART_DIR], { stdio: 'pipe' });
    }).not.toThrow();
  });

  it.skipIf(!isHelmAvailable())('helm package produces a .tgz in a temp directory', () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'chart-pkg-'));
    try {
      execFileSync('helm', ['package', CHART_DIR, '--destination', tmpDir], { stdio: 'pipe' });
      const files = fs.readdirSync(tmpDir);
      const tgz = files.find((f) => f.startsWith('skills-registry-') && f.endsWith('.tgz'));
      expect(tgz).toBeDefined();
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  it.skipIf(!isHelmAvailable())('packaged .tgz filename matches Chart.yaml version', () => {
    const chart = readChartYaml();
    const expectedName = `skills-registry-${chart.version}.tgz`;
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'chart-pkg-'));
    try {
      execFileSync('helm', ['package', CHART_DIR, '--destination', tmpDir], { stdio: 'pipe' });
      const files = fs.readdirSync(tmpDir);
      expect(files).toContain(expectedName);
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });
});
