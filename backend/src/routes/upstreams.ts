import { Router } from "express";
import { requireAuth } from "../middleware/auth.js";
import type { UpstreamSyncService } from "../services/upstream-sync.js";

export function createUpstreamsRouter(sync: UpstreamSyncService): Router {
  const router = Router();
  router.use(requireAuth);
  router.get("/", async (_req, res, next) => {
    try {
      res.json({ upstreams: await sync.status() });
    } catch (err) {
      next(err);
    }
  });
  router.post("/:id/sync", (req, res) => {
    const { id } = req.params;
    if (!sync.has(id)) {
      res.status(404).json({ error: "Upstream not configured" });
      return;
    }
    void sync.runOnce(id);
    res.status(202).json({ id, running: true });
  });
  return router;
}
