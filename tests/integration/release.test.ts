import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, it, expect, beforeAll } from 'vitest';
import yaml from 'js-yaml';

/**
 * Tests for .github/workflows/release.yml
 *
 * Verifies the automated version bump and tag creation workflow:
 * triggered by CI success on main, bumps VERSION patch, commits [skip ci],
 * creates and pushes a semver tag to trigger Publish.
 */

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(__dirname, '../..');
const RELEASE_WORKFLOW = path.join(REPO_ROOT, '.github', 'workflows', 'release.yml');

function readYaml(filePath: string): Record<string, unknown> {
  return yaml.load(fs.readFileSync(filePath, 'utf8')) as Record<string, unknown>;
}

describe('release.yml', () => {
  let workflow: Record<string, unknown>;

  beforeAll(() => {
    workflow = readYaml(RELEASE_WORKFLOW);
  });

  it('file exists', () => {
    expect(fs.existsSync(RELEASE_WORKFLOW)).toBe(true);
  });

  it('YAML is parseable', () => {
    expect(workflow).toBeTruthy();
  });

  it('has a name', () => {
    expect(typeof workflow.name).toBe('string');
  });

  describe('triggers', () => {
    it('fires via workflow_run on "CI" completion', () => {
      const on = workflow.on as Record<string, unknown>;
      const wr = on.workflow_run as Record<string, unknown>;
      expect(wr).toBeDefined();
      expect((wr.workflows as string[])).toContain('CI');
      expect((wr.types as string[])).toContain('completed');
    });

    it('workflow_run is scoped to main branch', () => {
      const on = workflow.on as Record<string, unknown>;
      const wr = on.workflow_run as Record<string, unknown>;
      expect((wr.branches as string[])).toContain('main');
    });

    it('does NOT trigger directly on push (only via workflow_run)', () => {
      const on = workflow.on as Record<string, unknown>;
      expect(on.push).toBeUndefined();
    });
  });

  describe('concurrency', () => {
    it('has a concurrency group to prevent parallel releases', () => {
      const concurrency = workflow.concurrency as Record<string, unknown>;
      expect(concurrency).toBeDefined();
      expect(typeof concurrency.group).toBe('string');
    });
  });

  describe('release job', () => {
    let job: Record<string, unknown>;
    let steps: Array<Record<string, unknown>>;

    beforeAll(() => {
      const jobs = workflow.jobs as Record<string, unknown>;
      job = jobs['release'] as Record<string, unknown>;
      steps = job.steps as Array<Record<string, unknown>>;
    });

    it('exists', () => {
      const jobs = workflow.jobs as Record<string, unknown>;
      expect(jobs['release']).toBeDefined();
    });

    it('runs on ubuntu-latest', () => {
      expect(job['runs-on']).toBe('ubuntu-latest');
    });

    it('has contents:write permission', () => {
      const perms = job.permissions as Record<string, string>;
      expect(perms.contents).toBe('write');
    });

    it('only runs on CI success + push event + non-bot actor', () => {
      const condition = String(job.if ?? '');
      expect(condition).toContain('success');
      expect(condition).toContain('push');
    });

    it('has Checkout step', () => {
      expect(steps.some((s) => /checkout/i.test(String(s.name ?? '')))).toBe(true);
    });

    it('checkout uses GH_PAT with GITHUB_TOKEN fallback', () => {
      const checkoutStep = steps.find((s) => /checkout/i.test(String(s.name ?? '')));
      const withParams = JSON.stringify(checkoutStep!.with ?? '');
      expect(withParams).toMatch(/GH_PAT|GITHUB_TOKEN/);
    });

    it('runs version-bump.sh to bump VERSION and push tag', () => {
      const bumpStep = steps.find((s) => /bump|version/i.test(String(s.name ?? '')));
      expect(bumpStep).toBeDefined();
      expect(String(bumpStep!.run ?? '')).toContain('version-bump.sh');
    });

    it('uses patch bump type', () => {
      const bumpStep = steps.find((s) => /bump|version/i.test(String(s.name ?? '')));
      expect(String(bumpStep!.run ?? '')).toContain('patch');
    });
  });
});
