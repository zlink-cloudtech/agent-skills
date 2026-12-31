import crypto from "node:crypto";
import type { Request, Response, NextFunction } from "express";
import { readEnv } from "../config.js";

/**
 * Bearer token authentication middleware.
 * FR-015: POST /skills requires token (when configured).
 * FR-018: Read endpoints skip auth when SKILLREG_PUBLIC_READ=true.
 *
 * If SKILLREG_TOKEN is empty/not set, authentication is skipped (dev mode).
 */
export function requireAuth(req: Request, res: Response, next: NextFunction): void {
  const authHeader = req.headers.authorization;
  const registryToken = readEnv("TOKEN") ?? "";

  // If no token is configured, skip auth (dev mode)
  if (!registryToken) {
    next();
    return;
  }

  if (!authHeader || !authHeader.startsWith("Bearer ")) {
    res.status(401).json({ error: "Unauthorized" });
    return;
  }

  const provided = authHeader.slice(7);

  try {
    const a = Buffer.from(provided);
    const b = Buffer.from(registryToken);
    if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
      res.status(401).json({ error: "Unauthorized" });
      return;
    }
  } catch {
    res.status(401).json({ error: "Unauthorized" });
    return;
  }

  next();
}
