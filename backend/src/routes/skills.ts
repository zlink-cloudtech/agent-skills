import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { Router } from "express";
import type multer from "multer";
import * as tar from "tar";
import { requireAuth } from "../middleware/auth.js";
import type { StorageService } from "../services/storage.js";
import type { SkillManifest } from "../types/skill.js";
import { readSkillManifest } from "../lib/skill-frontmatter.js";

const NAME_REGEX = /^[a-z0-9_-]+$/;

function getQualifiedSkillRef(manifest: SkillManifest): {
  namespace: string;
  name: string;
  ref: string;
} {
  const namespace = manifest.organization ?? manifest.author;
  return {
    namespace,
    name: manifest.name,
    ref: `${namespace}/${manifest.name}`,
  };
}

/**
 * GET  /skills        — list all skills, supports ?search=  (FR-011)
 * POST /skills        — upload a new skill tarball           (FR-015)
 */
export function createSkillsRouter(storage: StorageService, upload: multer.Multer): Router {
  const router = Router();

  /** T024 — List all skills, optional ?search= filtering. FR-011 */
  router.get("/", async (req, res, next) => {
    try {
      const search = req.query.search as string | undefined;
      const skills = await storage.listSkills(search);
      res.json(skills);
    } catch (err) {
      next(err);
    }
  });

  /** T031 — Upload a new skill version. Requires auth. FR-015/FR-016 */
  router.post("/", requireAuth, upload.single("tarball"), async (req, res, next) => {
    const extractDir = path.join(
      os.tmpdir(),
      `skillkit-extract-${crypto.randomBytes(4).toString("hex")}`,
    );
    try {
      if (!req.file) {
        res.status(400).json({ error: "Missing tarball" });
        return;
      }

      const tarballPath = req.file.path;

      // Extract SKILL.md from the tarball
      await fs.promises.mkdir(extractDir, { recursive: true });
      try {
        await tar.x({
          file: tarballPath,
          cwd: extractDir,
        });
      } catch {
        res.status(400).json({ error: "Invalid tarball: cannot extract" });
        return;
      }

      // Parse SKILL.md frontmatter
      let manifest: SkillManifest;
      try {
        manifest = await readSkillManifest(extractDir);
      } catch {
        res.status(400).json({ error: "Invalid tarball: SKILL.md not found or invalid" });
        return;
      }

      // Validate required fields
      const REQUIRED_FIELDS = [
        "name",
        "version",
        "description",
        "author",
        "tags",
        "license",
        "homepage",
      ] as const;
      for (const field of REQUIRED_FIELDS) {
        if (manifest[field] == null) {
          res.status(400).json({ error: `SKILL.md is missing required field: ${field}` });
          return;
        }
      }

      // Validate name format
      if (!NAME_REGEX.test(manifest.name)) {
        res.status(400).json({ error: "SKILL.md name must match ^[a-z0-9_-]+$" });
        return;
      }

      const { namespace, name, ref } = getQualifiedSkillRef(manifest);

      // Check for duplicate version
      if (await storage.exists(namespace, name, manifest.version)) {
        res.status(409).json({ error: "Version already exists" });
        return;
      }

      // Save the skill
      await storage.saveSkill(manifest, tarballPath);

      // Retrieve stored manifest for sha256
      const stored = await storage.getVersion(namespace, name, manifest.version);

      res.status(201).json({
        name: ref,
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
  });

  return router;
}
