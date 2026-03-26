import path from 'node:path';
import fs from 'node:fs';
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { Command } from 'commander';
import { registerDownload } from '../../cli/src/commands/download.js';
import { startMockServer } from '../helpers/mock-server.js';
import { useTempDir, MOCK_SKILL_DIR } from '../helpers/fixtures.js';
import { StorageService } from '../../backend/src/services/storage.js';
import { packSkill } from '../../cli/src/lib/packager.js';
import type { SkillManifest } from '../../backend/src/types/skill.js';

/**
 * User Story 1 — Download and install a skill
 * Acceptance Criteria: spec-init.md User Story 1 (AC 1–6)
 */
describe('skillkit download', () => {
  const { getPath } = useTempDir();

  let server: { baseUrl: string; close: () => Promise<void> };
  let envBackup: NodeJS.ProcessEnv;

  beforeEach(async () => {
    envBackup = { ...process.env };

    const tmpDir = getPath();
    const storageDir = path.join(tmpDir, 'storage');

    // Seed the storage with mock skill (two versions)
    const tarball = await packSkill(MOCK_SKILL_DIR);
    const storage = new StorageService(storageDir);
    const rawManifest = JSON.parse(
      await fs.promises.readFile(path.join(MOCK_SKILL_DIR, 'skill.json'), 'utf8'),
    ) as SkillManifest;
    await storage.saveSkill({ ...rawManifest, version: '1.0.0' }, tarball);
    await storage.saveSkill({ ...rawManifest, version: '2.0.0' }, tarball);
    await fs.promises.unlink(tarball);

    process.env.STORAGE_DIR = storageDir;
    process.env.REGISTRY_TOKEN = 'test-token';
    server = await startMockServer();
    process.env.SKILLKIT_REGISTRY = server.baseUrl;
    process.env.SKILLKIT_TOKEN = 'test-token';
  });

  afterEach(async () => {
    await server?.close();
    // Restore env vars
    for (const key of Object.keys(process.env)) {
      if (!(key in envBackup)) delete process.env[key];
    }
    Object.assign(process.env, envBackup);
    process.exitCode = undefined;
  });

  async function runDownload(args: string[]): Promise<void> {
    const program = new Command().exitOverride();
    registerDownload(program);
    await program.parseAsync(['node', 'skillkit', ...args]);
  }

  it('AC1: installs to .github/skills/<name>/ for --agent copilot', async () => {
    const tmpDir = getPath();
    const originalCwd = process.cwd();
    process.chdir(tmpDir);
    try {
      await runDownload(['download', 'anthropics/mock-skill', '--agent', 'copilot']);
    } finally {
      process.chdir(originalCwd);
    }
    const skillsBase = path.join(tmpDir, '.github', 'skills');
    const installPath = path.join(skillsBase, 'mock-skill');
    await expect(fs.promises.access(installPath)).resolves.toBeUndefined();
    // skill.json must NOT be extracted into the install dir
    await expect(fs.promises.access(path.join(installPath, 'skill.json'))).rejects.toThrow();
    // meta store must be written at the skills base
    await expect(
      fs.promises.access(path.join(skillsBase, '.skillkit-meta.json')),
    ).resolves.toBeUndefined();
  });

  it('AC2: installs to .claude/skills/<name>/ for --agent claude', async () => {
    const tmpDir = getPath();
    const originalCwd = process.cwd();
    process.chdir(tmpDir);
    try {
      await runDownload(['download', 'anthropics/mock-skill', '--agent', 'claude']);
    } finally {
      process.chdir(originalCwd);
    }
    const installPath = path.join(tmpDir, '.claude', 'skills', 'mock-skill');
    await expect(fs.promises.access(installPath)).resolves.toBeUndefined();
  });

  it('AC3: installs to .roo/skills/<name>/ for --agent roo', async () => {
    const tmpDir = getPath();
    const originalCwd = process.cwd();
    process.chdir(tmpDir);
    try {
      await runDownload(['download', 'anthropics/mock-skill', '--agent', 'roo']);
    } finally {
      process.chdir(originalCwd);
    }
    const installPath = path.join(tmpDir, '.roo', 'skills', 'mock-skill');
    await expect(fs.promises.access(installPath)).resolves.toBeUndefined();
  });

  it('AC4: installs to custom path when --output is specified', async () => {
    const tmpDir = getPath();
    const outputPath = path.join(tmpDir, 'custom-skills');
    await runDownload(['download', 'anthropics/mock-skill', '--output', outputPath]);
    const installPath = path.join(outputPath, 'mock-skill');
    await expect(fs.promises.access(installPath)).resolves.toBeUndefined();
    // skill.json must NOT be extracted into the install dir
    await expect(fs.promises.access(path.join(installPath, 'skill.json'))).rejects.toThrow();
    // meta store must be written at the output base
    await expect(
      fs.promises.access(path.join(outputPath, '.skillkit-meta.json')),
    ).resolves.toBeUndefined();
  });

  it('AC5: downloads specified version when @version is provided', async () => {
    const tmpDir = getPath();
    const outputPath = path.join(tmpDir, 'skills-versioned');
    await runDownload(['download', 'anthropics/mock-skill@1.0.0', '--output', outputPath]);
    const installPath = path.join(outputPath, 'mock-skill');
    await expect(fs.promises.access(installPath)).resolves.toBeUndefined();
    // skill.json must NOT be extracted
    await expect(fs.promises.access(path.join(installPath, 'skill.json'))).rejects.toThrow();
    // meta store records the pinned version
    const meta = JSON.parse(
      await fs.promises.readFile(path.join(outputPath, '.skillkit-meta.json'), 'utf8'),
    ) as { skills: Record<string, { version: string }> };
    expect(meta.skills['mock-skill']?.version).toBe('1.0.0');
  });

  it('AC6: errors with available versions when specified version does not exist', async () => {
    const tmpDir = getPath();
    const outputPath = path.join(tmpDir, 'skills-missing');
    // Capture stderr output before mockRestore clears mock.calls
    let stderrOutput = '';
    const stderrSpy = vi.spyOn(process.stderr, 'write').mockImplementation((chunk) => {
      stderrOutput += String(chunk);
      return true;
    });
    try {
      await runDownload(['download', 'anthropics/mock-skill@99.0.0', '--output', outputPath]);
    } finally {
      stderrSpy.mockRestore();
    }
    expect(process.exitCode).toBe(1);
    expect(stderrOutput).toMatch(/1\.0\.0|2\.0\.0/);
  });
});
