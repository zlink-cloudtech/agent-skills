import path from 'node:path';
import fs from 'node:fs';
import os from 'node:os';
import { Command } from 'commander';
import { registerDownload } from '../cli/src/commands/download.js';
import { startMockServer } from './helpers/mock-server.js';
import { StorageService } from '../backend/src/services/storage.js';
import { packSkill } from '../cli/src/lib/packager.js';
import type { SkillManifest } from '../backend/src/types/skill.js';

const MOCK_SKILL_DIR = path.join(import.meta.dirname, 'fixtures/mock-skill');

async function main() {
  const tmpDir = await fs.promises.mkdtemp(path.join(os.tmpdir(), 'debug-'));
  const storageDir = path.join(tmpDir, 'storage');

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
  const server = await startMockServer();
  process.env.SKILLKIT_REGISTRY = server.baseUrl;
  process.env.SKILLKIT_TOKEN = 'test-token';

  console.log('Server started at', server.baseUrl);
  console.log('Storage dir:', storageDir);

  const originalCwd = process.cwd();
  process.chdir(tmpDir);
  console.log('CWD after chdir:', process.cwd());

  const program = new Command().exitOverride();
  registerDownload(program);

  // Patch stderr to capture
  const origWrite = process.stderr.write.bind(process.stderr);
  const stderrOutput: string[] = [];
  process.stderr.write = (
    chunk: string | Uint8Array,
    encoding?: BufferEncoding | ((err?: Error | null) => void),
    cb?: (err?: Error | null) => void,
  ): boolean => {
    stderrOutput.push(String(chunk));
    return origWrite(chunk, encoding as BufferEncoding, cb);
  };

  try {
    await program.parseAsync([
      'node',
      'skillkit',
      'download',
      'anthropics/mock-skill',
      '--agent',
      'copilot',
    ]);
  } catch (e) {
    console.log('Command threw:', e);
  }

  process.chdir(originalCwd);
  process.stderr.write = origWrite;

  console.log('exitCode:', process.exitCode);
  console.log('stderr:', stderrOutput.join(''));

  const installPath = path.join(tmpDir, '.github', 'skills', 'mock-skill');
  console.log('Install path:', installPath);
  try {
    await fs.promises.access(installPath);
    console.log('✓ Install path exists');
    const files = await fs.promises.readdir(installPath);
    console.log('Files:', files);
  } catch (e) {
    console.log('✗ Install path does NOT exist:', (e as Error).message);
  }

  await server.close();
  await fs.promises.rm(tmpDir, { recursive: true, force: true });
}

main().catch(console.error);
