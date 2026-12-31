import type { Hono } from "hono";
import {
  spaceActionInvokeRequestSchema,
  type SpaceActionListResponse,
  type SpaceDefinitionDto,
} from "@muse/shared";
import type { SpaceRuntimeService } from "../../artifacts/space-runtime.js";
import { readOptionalValidatedBody, type MuseAppEnv } from "../context.js";
import { registerNoStorePaths } from "../no-store.js";

export interface SpaceActionRouteDeps {
  spaceRuntime: SpaceRuntimeService;
}

function parseClampedLimit(raw: string | undefined): number {
  if (!raw || !raw.trim()) return 50;
  const value = Number(raw);
  if (!Number.isFinite(value)) return 50;
  return Math.max(1, Math.min(100, Math.floor(value)));
}

export function registerSpaceActionRoutes(
  app: Hono<MuseAppEnv>,
  deps: SpaceActionRouteDeps,
): void {
  const { spaceRuntime } = deps;
  registerNoStorePaths(app, [
    "/api/artifacts/:artifactId/actions",
    "/api/artifacts/:artifactId/actions/*",
    "/api/artifacts/:artifactId/definition",
  ]);

  app.get("/api/artifacts/:artifactId/definition", (c) => {
    const definition: SpaceDefinitionDto = spaceRuntime.getResolvedDefinition(
      c.req.param("artifactId"),
    );
    return c.json({ definition }, 200);
  });

  app.get("/api/artifacts/:artifactId/actions", (c) => {
    const limit = parseClampedLimit(c.req.query("limit"));
    const body: SpaceActionListResponse = spaceRuntime.listActions(
      c.req.param("artifactId"),
      { limit },
    );
    return c.json(body, 200);
  });

  app.post("/api/artifacts/:artifactId/actions/:actionName", async (c) => {
    const parsed = await readOptionalValidatedBody(
      c,
      spaceActionInvokeRequestSchema,
    );
    if (!parsed.ok) return parsed.response;

    const response = await spaceRuntime.invokeAction({
      artifactId: c.req.param("artifactId"),
      action: c.req.param("actionName"),
      ...(parsed.data.input !== undefined ? { input: parsed.data.input } : {}),
      caller: parsed.data.caller ?? "space_ui",
      signal: c.req.raw.signal,
    });
    return c.json(response, response.ok ? 200 : 422);
  });
}
