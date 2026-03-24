import path from 'node:path';
import fs from 'node:fs';
import readline from 'node:readline';
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { Command } from 'commander';
import { registerUpload } from '../../cli/src/commands/upload.js';
import { startMockServer } from '../helpers/mock-server.js';
import { useTempDir, MOCK_SKILL_DIR } from '../helpers/fixtures.js';
import * as configLib from '../../cli/src/lib/config-file.js';

/**
 * User Story 3 — Publish a skill to the registry
 * Acceptance Criteria: spec-init.md User Story 3 (AC 1–5)
 */
describe('skillkit upload', () => {
  const { getPath } = useTempDir();

  let server: { baseUrl: string; close: () => Promise<void> };
  let envBackup: NodeJS.ProcessEnv;
  let storageDir: string;

  beforeEach(async () => {
    envBackup = { ...process.env };

    const tmpDir = getPath();
    storageDir = path.join(tmpDir, 'storage');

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
    vi.restoreAllMocks();
  });

  async function runUpload(args: string[]): Promise<void> {
    const program = new Command().exitOverride();
    registerUpload(program);
    await program.parseAsync(['node', 'skillkit', ...args]);
  }

  it('AC1: packages and uploads skill when valid token is configured', async () => {
    await runUpload(['upload', MOCK_SKILL_DIR]);
    expect(process.exitCode).toBeUndefined();
    const skillJsonPath = path.join(
      storageDir,
      'anthropics',
      'mock-skill',
      '0.1.0',
      'skill.json',
    );
    await expect(fs.promises.access(skillJsonPath)).resolves.toBeUndefined();
  });

  it('AC2: uploaded skill is downloadable by other users', async () => {
    await runUpload(['upload', MOCK_SKILL_DIR]);

    // Verify the skill appears in the list
    const listRes = await fetch(`${server.baseUrl}/skills`);
    expect(listRes.ok).toBe(true);
    const skills = (await listRes.json()) as Array<{ name: string }>;
    expect(skills.some((s) => s.name === 'anthropics/mock-skill')).toBe(true);

    // Verify the tarball can be downloaded
    const downloadRes = await fetch(
      `${server.baseUrl}/skills/anthropics/mock-skill/0.1.0/download`,
    );
    expect(downloadRes.ok).toBe(true);
    const contentType = downloadRes.headers.get('content-type') ?? '';
    expect(contentType).toMatch(/gzip|octet-stream/);
  });

  it('AC3: returns 409 Conflict on duplicate name+version upload', async () => {
    // First upload succeeds
    await runUpload(['upload', MOCK_SKILL_DIR]);
    process.exitCode = undefined;

    // Second upload of same version should fail with 409
    let stderrOutput = '';
    const stderrSpy = vi
      .spyOn(process.stderr, 'write')
      .mockImplementation((chunk: unknown) => {
        stderrOutput += String(chunk);
        return true;
      });
    try {
      await runUpload(['upload', MOCK_SKILL_DIR]);
    } finally {
      stderrSpy.mockRestore();
    }
    expect(process.exitCode).toBe(1);
    expect(stderrOutput).toMatch(/409|already exists/i);
  });

  it('AC4: errors with helpful message when no token is configured', async () => {
    // Mock readConfig to return no token (isolates test from real ~/.skillkitrc.json)
    vi.spyOn(configLib, 'readConfig').mockResolvedValue({
      token: '',
      registry: server.baseUrl,
    });

    let stderrOutput = '';
    const stderrSpy = vi
      .spyOn(process.stderr, 'write')
      .mockImplementation((chunk: unknown) => {
        stderrOutput += String(chunk);
        return true;
      });
    try {
      await runUpload(['upload', MOCK_SKILL_DIR]);
    } finally {
      stderrSpy.mockRestore();
      vi.restoreAllMocks();
    }
    expect(process.exitCode).toBe(1);
    expect(stderrOutput).toMatch(/token|set-token/i);
  });

  it('AC5: errors with 401 message when token is invalid', async () => {
    process.env.SKILLKIT_TOKEN = 'wrong-token';

    let stderrOutput = '';
    const stderrSpy = vi
      .spyOn(process.stderr, 'write')
      .mockImplementation((chunk: unknown) => {
        stderrOutput += String(chunk);
        return true;
      });
    try {
      await runUpload(['upload', MOCK_SKILL_DIR]);
    } finally {
      stderrSpy.mockRestore();
    }
    expect(process.exitCode).toBe(1);
    expect(stderrOutput).toMatch(/401|unauthorized/i);
  });

  it('AC6: allows upload with --no-auth flag even without token', async () => {
    // For this test, disable token requirement on backend (dev mode)
    process.env.REGISTRY_TOKEN = '';

    // Mock readConfig to return no token
    vi.spyOn(configLib, 'readConfig').mockResolvedValue({
      token: '',
      registry: server.baseUrl,
    });

    await runUpload(['upload', '--no-auth', MOCK_SKILL_DIR]);
    expect(process.exitCode).toBeUndefined();
    const skillJsonPath = path.join(
      storageDir,
      'anthropics',
      'mock-skill',
      '0.1.0',
      'skill.json',
    );
    await expect(fs.promises.access(skillJsonPath)).resolves.toBeUndefined();
  });

  it('draft: prompts when skill.json has draft:true and proceeds on confirm', async () => {
    const tmpDir = getPath();
    const skillDir = path.join(tmpDir, 'draft-skill-confirm');

    // Copy mock-skill to a tmp dir and mark as draft
    await fs.promises.cp(MOCK_SKILL_DIR, skillDir, { recursive: true });
    const manifestPath = path.join(skillDir, 'skill.json');
    const raw = await fs.promises.readFile(manifestPath, 'utf8');
    const manifest = JSON.parse(raw) as Record<string, unknown>;
    manifest.draft = true;
    await fs.promises.writeFile(manifestPath, JSON.stringify(manifest, null, 2) + '\n', 'utf8');

    // Simulate user answering 'y' (promote to formal)
    const mockRl = {
      question: vi.fn((_prompt: string, cb: (answer: string) => void) => cb('y')),
      close: vi.fn(),
    };
    vi.spyOn(readline, 'createInterface').mockReturnValue(mockRl as unknown as readline.Interface);

    await runUpload(['upload', skillDir]);

    expect(process.exitCode).toBeUndefined();

    // skill.json on disk should be rewritten with draft: false
    const updatedRaw = await fs.promises.readFile(manifestPath, 'utf8');
    const updatedManifest = JSON.parse(updatedRaw) as Record<string, unknown>;
    expect(updatedManifest.draft).toBe(false);

    // Skill should be published in registry storage
    const skillJsonPath = path.join(storageDir, 'anthropics', 'mock-skill', '0.1.0', 'skill.json');
    await expect(fs.promises.access(skillJsonPath)).resolves.toBeUndefined();
  });

  it('draft: aborts with exit code 0 and prints message when user declines', async () => {
    const tmpDir = getPath();
    const skillDir = path.join(tmpDir, 'draft-skill-decline');

    // Copy mock-skill to a tmp dir and mark as draft
    await fs.promises.cp(MOCK_SKILL_DIR, skillDir, { recursive: true });
    const manifestPath = path.join(skillDir, 'skill.json');
    const raw = await fs.promises.readFile(manifestPath, 'utf8');
    const manifest = JSON.parse(raw) as Record<string, unknown>;
    manifest.draft = true;
    await fs.promises.writeFile(manifestPath, JSON.stringify(manifest, null, 2) + '\n', 'utf8');

    // Simulate user answering 'n' (abort)
    const mockRl = {
      question: vi.fn((_prompt: string, cb: (answer: string) => void) => cb('n')),
      close: vi.fn(),
    };
    vi.spyOn(readline, 'createInterface').mockReturnValue(mockRl as unknown as readline.Interface);

    let stdoutOutput = '';
    const stdoutSpy = vi
      .spyOn(process.stdout, 'write')
      .mockImplementation((chunk: unknown) => {
        stdoutOutput += String(chunk);
        return true;
      });
    try {
      await runUpload(['upload', skillDir]);
    } finally {
      stdoutSpy.mockRestore();
    }

    // Exit code 0 — user intent, not an error
    expect(process.exitCode).toBeUndefined();

    // Abort message should be printed
    expect(stdoutOutput).toMatch(/aborted/i);

    // Nothing should be published
    const listRes = await fetch(`${server.baseUrl}/skills`);
    const skills = (await listRes.json()) as Array<{ name: string }>;
    expect(skills.some((s) => s.name === 'anthropics/mock-skill')).toBe(false);
  });
});
