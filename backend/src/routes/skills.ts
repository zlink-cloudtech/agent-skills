import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { Router } from 'express';
import type multer from 'multer';
import * as tar from 'tar';
import { requireAuth } from '../middleware/auth.js';
import type { StorageService } from '../services/storage.js';
import type { SkillManifest } from '../types/skill.js';

const NAME_REGEX = /^[a-z0-9_-]+\/[a-z0-9_-]+$/;
const REQUIRED_FIELDS = ['name', 'version', 'description', 'author', 'tags', 'license'] as const;

/**
 * GET  /skills        — list all skills, supports ?search=  (FR-011)
 * POST /skills        — upload a new skill tarball           (FR-015)
 */
export function createSkillsRouter(
  storage: StorageService,
  upload: multer.Multer,
): Router {
  const router = Router();

  /** T024 — List all skills, optional ?search= filtering. FR-011 */
  router.get('/', async (req, res, next) => {
    try {
      const search = req.query.search as string | undefined;
      const skills = await storage.listSkills(search);
      res.json(skills);
    } catch (err) {
      next(err);
    }
  });

  /** T031 — Upload a new skill version. Requires auth. FR-015/FR-016 */
  router.post(
    '/',
    requireAuth,
    upload.single('tarball'),
    async (req, res, next) => {
      const extractDir = path.join(
        os.tmpdir(),
        `skillkit-extract-${crypto.randomBytes(4).toString('hex')}`,
      );
      try {
        if (!req.file) {
          res.status(400).json({ error: 'Missing tarball' });
          return;
        }

        const tarballPath = req.file.path;

        // Extract only skill.json from the tarball
        await fs.promises.mkdir(extractDir, { recursive: true });
        try {
          await tar.x({
            file: tarballPath,
            cwd: extractDir,
            filter: (p: string) => path.basename(p) === 'skill.json',
          });
        } catch {
          res.status(400).json({ error: 'Invalid tarball: cannot extract' });
          return;
        }

        // Parse skill.json
        const manifestPath = path.join(extractDir, 'skill.json');
        let manifest: SkillManifest;
        try {
          const content = await fs.promises.readFile(manifestPath, 'utf8');
          manifest = JSON.parse(content) as SkillManifest;
        } catch {
          res.status(400).json({ error: 'Invalid tarball: skill.json not found or invalid' });
          return;
        }

        // Validate required fields
        for (const field of REQUIRED_FIELDS) {
          if (manifest[field] == null) {
            res.status(400).json({ error: `skill.json is missing required field: ${field}` });
            return;
          }
        }

        // Validate name format
        if (!NAME_REGEX.test(manifest.name)) {
          res
            .status(400)
            .json({ error: 'skill.json name must match ^[a-z0-9_-]+/[a-z0-9_-]+$' });
          return;
        }

        const [author, name] = manifest.name.split('/');

        // Check for duplicate version
        if (await storage.exists(author, name, manifest.version)) {
          res.status(409).json({ error: 'Version already exists' });
          return;
        }

        // Save the skill
        await storage.saveSkill(manifest, tarballPath);

        // Retrieve stored manifest for sha256
        const stored = await storage.getVersion(author, name, manifest.version);

        res.status(201).json({
          name: manifest.name,
          version: manifest.version,
          sha256: stored.sha256,
        });
      } catch (err) {
        next(err);
      } finally {
        // Clean up temp files
        await fs.promises.rm(extractDir, { recursive: true, force: true }).catch(() => {});
        if (req.file?.path) {
          await fs.promises.unlink(req.file.path).catch(() => {});
        }
      }
    },
  );

  return router;
}
