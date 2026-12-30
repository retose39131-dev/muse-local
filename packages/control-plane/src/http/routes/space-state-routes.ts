import type { Hono } from "hono";
import { spaceStateUpdateRequestSchema } from "@muse/shared";
import type { ArtifactService } from "../../artifacts/service.js";
import type { SpaceStateStore } from "../../artifacts/space-state-store.js";
import { readValidatedBody, type MuseAppEnv } from "../context.js";
import { registerNoStorePaths } from "../no-store.js";

export function registerSpaceStateRoutes(
  app: Hono<MuseAppEnv>,
  deps: { artifacts: ArtifactService; spaceStates: SpaceStateStore },
): void {
  const { artifacts, spaceStates } = deps;
  registerNoStorePaths(app, ["/api/artifacts/*"]);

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
    return c.json(
      await spaceStates.write(artifactId, parsed.data.state),
      200,
    );
  });
}
