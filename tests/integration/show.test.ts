import path from 'node:path';
import fs from 'node:fs';
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { Command } from 'commander';
import { registerShow } from '../../cli/src/commands/show.js';
import { startMockServer } from '../helpers/mock-server.js';
import { useTempDir, MOCK_SKILL_DIR } from '../helpers/fixtures.js';
import { StorageService } from '../../backend/src/services/storage.js';
import { packSkill } from '../../cli/src/lib/packager.js';
import type { SkillManifest } from '../../backend/src/types/skill.js';

/**
 * User Story 2 — Browse and search available skills
 * Acceptance Criteria: spec-init.md User Story 2 show AC (3–4)
 */
describe('skillkit show', () => {
  const { getPath } = useTempDir();

  let server: { baseUrl: string; close: () => Promise<void> };
  let envBackup: NodeJS.ProcessEnv;

  beforeEach(async () => {
    envBackup = { ...process.env };

    const tmpDir = getPath();
    const storageDir = path.join(tmpDir, 'storage');

    // Seed storage: mock-skill with two versions
    const tarball = await packSkill(MOCK_SKILL_DIR);
    const storage = new StorageService(storageDir);
    const rawManifest = JSON.parse(
      await fs.promises.readFile(path.join(MOCK_SKILL_DIR, 'skill.json'), 'utf8'),
    ) as SkillManifest;
    await storage.saveSkill({ ...rawManifest, version: '1.0.0' }, tarball);
    await storage.saveSkill({ ...rawManifest, version: '2.0.0' }, tarball);
    // Note: tarball is in OS tmpdir — no explicit cleanup needed; useTempDir handles storageDir

    process.env.STORAGE_DIR = storageDir;
    process.env.REGISTRY_TOKEN = 'test-token';
    server = await startMockServer();
    process.env.SKILLKIT_REGISTRY = server.baseUrl;
    process.env.SKILLKIT_TOKEN = 'test-token';
  });

  afterEach(async () => {
    await server?.close();
    for (const key of Object.keys(process.env)) {
      if (!(key in envBackup)) delete process.env[key];
    }
    Object.assign(process.env, envBackup);
    process.exitCode = undefined;
  });

  async function runShow(args: string[]): Promise<string> {
    let output = '';
    const logSpy = vi.spyOn(console, 'log').mockImplementation((...a: unknown[]) => {
      output += a.join(' ') + '\n';
    });
    const writeSpy = vi.spyOn(process.stdout, 'write').mockImplementation((chunk) => {
      output += String(chunk);
      return true;
    });
    try {
      const program = new Command().exitOverride();
      registerShow(program);
      await program.parseAsync(['node', 'skillkit', ...args]);
    } finally {
      logSpy.mockRestore();
      writeSpy.mockRestore();
    }
    return output;
  }

  it('AC3: shows all versions, description, author, tags for a multi-version skill', async () => {
    const output = await runShow(['show', 'anthropics/mock-skill']);
    // Both versions must be listed
    expect(output).toMatch(/1\.0\.0/);
    expect(output).toMatch(/2\.0\.0/);
    // Description, author, and tags from manifest must appear
    expect(output).toMatch(/Mock skill for integration testing/);
    expect(output).toMatch(/anthropics/);
    expect(output).toMatch(/testing/); // tag from skill.json
  });

  it('AC4: shows specific version detail and SKILL.md preview when @version supplied', async () => {
    const output = await runShow(['show', 'anthropics/mock-skill@1.0.0']);
    // Version metadata
    expect(output).toMatch(/1\.0\.0/);
    expect(output).toMatch(/Mock skill for integration testing/);
    expect(output).toMatch(/anthropics/);
    // First 50 lines of SKILL.md content must appear in preview
    expect(output).toMatch(/Mock Skill|Mock skill used in integration tests/i);
  });
});
