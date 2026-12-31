import type { Hono } from "hono";
import { z } from "zod";
import {
  artifactMetadataUpdateRequestSchema,
  MAX_ARTIFACT_TITLE_LENGTH,
  spaceStateUpdateRequestSchema,
  type ArtifactResponse,
} from "@muse/shared";
import type { ArtifactService } from "../../artifacts/service.js";
import type { SpaceRuntimeService } from "../../artifacts/space-runtime.js";
import type { SpaceStateStore } from "../../artifacts/space-state-store.js";
import type { RealtimeHub } from "../../realtime/hub.js";
import { readValidatedBody, type MuseAppEnv } from "../context.js";
import { registerNoStorePaths } from "../no-store.js";
import { registerSpaceActionRoutes } from "./space-action-routes.js";

const MAX_EDITABLE_ARTIFACT_CONTENT_CHARS = 1_048_576;

const artifactContentUpdateRequestSchema = z.object({
  content: z.string().min(1).max(MAX_EDITABLE_ARTIFACT_CONTENT_CHARS),
  title: z.string().trim().min(1).max(MAX_ARTIFACT_TITLE_LENGTH).optional(),
});

export function registerSpaceStateRoutes(
  app: Hono<MuseAppEnv>,
  deps: {
    artifacts: ArtifactService;
    spaceStates: SpaceStateStore;
    spaceRuntime?: SpaceRuntimeService;
    realtime?: RealtimeHub;
  },
): void {
  const { artifacts, spaceStates, spaceRuntime, realtime } = deps;
  registerNoStorePaths(app, ["/api/artifacts/*"]);
  if (spaceRuntime) registerSpaceActionRoutes(app, { spaceRuntime });

  app.patch("/api/artifacts/:artifactId", async (c) => {
    const parsed = await readValidatedBody(c, artifactMetadataUpdateRequestSchema);
    if (!parsed.ok) return parsed.response;
    const body: ArtifactResponse = {
      artifact: artifacts.updateMetadata(c.req.param("artifactId"), parsed.data),
    };
    return c.json(body, 200);
  });

  app.put("/api/artifacts/:artifactId/content", async (c) => {
    const parsed = await readValidatedBody(c, artifactContentUpdateRequestSchema);
    if (!parsed.ok) return parsed.response;
    const body: ArtifactResponse = {
      artifact: await artifacts.update(c.req.param("artifactId"), parsed.data),
    };
    return c.json(body, 200);
  });

  app.post("/api/artifacts/:artifactId/open", (c) => {
    const body: ArtifactResponse = {
      artifact: artifacts.recordOpen(c.req.param("artifactId")),
    };
    return c.json(body, 200);
  });

  app.get("/api/artifacts/:artifactId/state", async (c) => {
    const artifactId = c.req.param("artifactId");
    artifacts.get(artifactId);
    return c.json(await spaceStates.read(artifactId), 200);
  });

  app.put("/api/artifacts/:artifactId/state", async (c) => {
    const artifactId = c.req.param("artifactId");
    artifacts.get(artifactId);
    const parsed = await readValidatedBody(c, spaceStateUpdateRequestSchema);
    if (!parsed.ok) return parsed.response;
    const saved = await spaceStates.write(artifactId, parsed.data.state);
    realtime?.broadcast({
      type: "space.state.updated",
      artifactId,
      state: saved.state,
      updatedAt: saved.updatedAt ?? new Date().toISOString(),
    });
    return c.json(saved, 200);
  });
}
