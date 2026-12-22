import os from "node:os";
import type { ErrorRequestHandler } from "express";
import express from "express";
import multer from "multer";
import { loadConfig } from "./config.js";
import { StorageService } from "./services/storage.js";
import { createSkillsRouter } from "./routes/skills.js";
import { createSkillDetailRouter } from "./routes/skill-detail.js";
import { createUpstreamsRouter } from "./routes/upstreams.js";
import { loadUpstreams } from "./upstreams/config.js";
import { UpstreamSyncService } from "./services/upstream-sync.js";

/**
 * Assembles the Express application: middleware, routes.
 * Kept separate from index.ts so it can be imported in tests without binding a port.
 */
export function createApp(): import("express").Application {
  return createRegistry().app;
}

export function createRegistry(): {
  app: import("express").Application;
  upstreamSync: UpstreamSyncService;
} {
  const config = loadConfig();
  const storage = new StorageService(config.storageDir);
  const upstreamSync = new UpstreamSyncService(
    storage,
    loadUpstreams(config.upstreamsConfig),
    config.upstreamSyncIntervalMs,
    config.upstreamTimeoutMs,
  );
  const upload = multer({
    dest: os.tmpdir(),
    limits: { fileSize: 10 * 1024 * 1024 },
  });

  const app = express();
  app.use(express.json());

  app.use("/skills", createSkillsRouter(storage, upload));
  app.use("/skills", createSkillDetailRouter(storage));
  app.use("/upstreams", createUpstreamsRouter(upstreamSync));

  // Multer file-size error → 413
  const multerErrorHandler: ErrorRequestHandler = (err, _req, res, next) => {
    if (err instanceof multer.MulterError && err.code === "LIMIT_FILE_SIZE") {
      res.status(413).json({ error: "File too large" });
      return;
    }
    next(err);
  };

  // Global error handler → 500
  const globalErrorHandler: ErrorRequestHandler = (_err, _req, res, _next) => {
    res.status(500).json({ error: "Internal server error" });
  };

  app.use(multerErrorHandler);
  app.use(globalErrorHandler);

  return { app, upstreamSync };
}
