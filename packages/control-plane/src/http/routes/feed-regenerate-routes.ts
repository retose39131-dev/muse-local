import type { Hono } from "hono";
import {
  feedRegenerateRequestSchema,
  type FeedRegenerateResponse,
} from "@muse/shared";
import type { FeedRegenerateService } from "../../feed/feed-regenerate-service.js";
import { readOptionalValidatedBody, type MuseAppEnv } from "../context.js";
import { registerNoStorePaths } from "../no-store.js";

export interface FeedRegenerateRouteDeps {
  feedRegenerate: FeedRegenerateService;
}

export function registerFeedRegenerateRoutes(
  app: Hono<MuseAppEnv>,
  deps: FeedRegenerateRouteDeps,
): void {
  const { feedRegenerate } = deps;
  registerNoStorePaths(app, ["/api/feed/regenerate"]);

  app.post("/api/feed/regenerate", async (c) => {
    const parsed = await readOptionalValidatedBody(
      c,
      feedRegenerateRequestSchema,
    );
    if (!parsed.ok) return parsed.response;
    const body: FeedRegenerateResponse = await feedRegenerate.regenerate(
      parsed.data,
    );
    return c.json(body, 201);
  });
}
