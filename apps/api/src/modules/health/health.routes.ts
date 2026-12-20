import { env } from "@mon/config";
import { pingDatabase } from "@mon/db";
import { Router } from "express";

import { pingRedis } from "../../lib/redis.js";
import { uploadsEnabled } from "../../lib/upload-storage.js";
import { asyncHandler } from "../../middleware/error-handler.js";

export const healthRouter: Router = Router();

/** Liveness: is the process up? Never touches dependencies. */
healthRouter.get("/health", (_req, res) => {
  // `environment` lets the test scripts refuse to run against production
  // (apps/api/qa/guard.mjs). It names the mode only, nothing secret.
  res.json({ status: "ok", uptime: Math.floor(process.uptime()), environment: env.NODE_ENV });
});

/**
 * Readiness: can this instance actually serve traffic?
 * Returns 503 when a dependency is down, so a load balancer stops routing here.
 */
healthRouter.get(
  "/health/ready",
  asyncHandler(async (_req, res) => {
    const [database, cache] = await Promise.all([pingDatabase(), pingRedis()]);
    const ready = database && cache;

    res.status(ready ? 200 : 503).json({
      status: ready ? "ready" : "degraded",
      // `uploads` is reported, not required: the site serves without photo
      // uploads, but a deploy check can see at once that S3 is not set up.
      checks: { database, cache, uploads: uploadsEnabled },
    });
  }),
);
