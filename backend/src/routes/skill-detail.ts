import fs from "node:fs";
import { Router } from "express";
import { requireAuth } from "../middleware/auth.js";
import type { StorageService } from "../services/storage.js";

/**
 * GET /skills/:author/:name             — list versions        (FR-012)
 * GET /skills/:author/:name/:version    — version metadata     (FR-013)
 * GET /skills/:author/:name/:version/download — package stream (FR-014)
 */
export function createSkillDetailRouter(storage: StorageService): Router {
  const router = Router({ mergeParams: true });

  /** T015 — List all versions for a skill, sorted semver descending. */
  router.get("/:author/:name", async (req, res, next) => {
    try {
      const { author, name } = req.params;
      const versions = await storage.listVersions(author, name);
      if (!versions.length) {
        res.status(404).json({ error: "Skill not found" });
        return;
      }
      res.json({ name: `${author}/${name}`, versions });
    } catch (err) {
      next(err);
    }
  });

  /** T016 — Get metadata for a specific version. */
  router.get("/:author/:name/:version", async (req, res, next) => {
    try {
      const { author, name, version } = req.params;
      const exists = await storage.exists(author, name, version);
      if (!exists) {
        res.status(404).json({ error: "Version not found" });
        return;
      }
      const meta = await storage.getVersion(author, name, version);
      res.json(meta);
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code === "ENOENT") {
        res.status(404).json({ error: "Version not found" });
        return;
      }
      next(err);
    }
  });

  /** T017 — Stream the skill package. */
  router.get("/:author/:name/:version/download", async (req, res, next) => {
    try {
      const { author, name, version } = req.params;
      // Verify version exists before streaming
      const exists = await storage.exists(author, name, version);
      if (!exists) {
        res.status(404).json({ error: "Version not found" });
        return;
      }
      const tarballPath = await storage.getTarballPath(author, name, version);
      // Increment download count before streaming
      await storage.incrementDownloadCount(author, name, version).catch(() => {});
      res.setHeader("Content-Type", "application/octet-stream");
      res.setHeader("Content-Disposition", 'attachment; filename="skill.skill"');
      const readStream = fs.createReadStream(tarballPath);
      readStream.on("error", next);
      readStream.pipe(res);
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code === "ENOENT") {
        res.status(404).json({ error: "Version not found" });
        return;
      }
      next(err);
    }
  });

  /** Delete a specific version. Requires auth. */
  router.delete("/:author/:name/:version", requireAuth, async (req, res, next) => {
    try {
      const { author, name, version } = req.params;
      const exists = await storage.exists(author, name, version);
      if (!exists) {
        res.status(404).json({ error: "Version not found" });
        return;
      }
      await storage.deleteVersion(author, name, version);
      res.status(204).end();
    } catch (err) {
      next(err);
    }
  });

  return router;
}
