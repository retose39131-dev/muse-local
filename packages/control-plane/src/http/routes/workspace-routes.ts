import type { Context, Hono } from "hono";
import {
  ARTIFACT_KINDS, artifactListQuerySchema,
  feedPostCreateRequestSchema, feedPostLikeRequestSchema, feedPostUpdateRequestSchema, feedSettingsUpdateRequestSchema,
  goalCreateRequestSchema, goalUpdateRequestSchema,
  ideaCreateRequestSchema, ideaGenerateRequestSchema, ideaStatusFilterSchema, ideaUpdateRequestSchema,
  memoryCreateRequestSchema, memoryImportRequestSchema, memorySettingsUpdateRequestSchema, memoryUpdateRequestSchema,
  routineCreateRequestSchema, routineUpdateRequestSchema,
  type ArtifactKind, type ArtifactListResponse, type ArtifactResponse,
  type FeedPostListResponse, type FeedPostProvenanceResponse, type FeedPostResponse, type FeedSettingsResponse,
  type GoalListResponse, type GoalResponse,
  type IdeaGenerateResponse, type IdeaListResponse, type IdeaResponse,
  type MemoryImportResponse, type MemoryListResponse, type MemoryResponse, type MemorySettingsResponse,
  type RoutineListResponse, type RoutineResponse, type RoutineRunResponse,
} from "@muse/shared";
import type { ArtifactService } from "../../artifacts/service.js";
import type { SpaceRuntimeService } from "../../artifacts/space-runtime.js";
import type { SpaceStateStore } from "../../artifacts/space-state-store.js";
import type { RealtimeHub } from "../../realtime/hub.js";
import type { FeedService } from "../../feed/service.js";
import type { GoalService } from "../../goals/service.js";
import type { IdeasService } from "../../ideas/service.js";
import type { MemoryService } from "../../memory/service.js";
import type { RoutineService } from "../../routines/service.js";
import { buildSafeDownloadHeaders } from "../content-headers.js";
import { apiError, readOptionalValidatedBody, readValidatedBody, type MuseAppEnv } from "../context.js";
import { registerNoStorePaths } from "../no-store.js";
import { registerSpaceStateRoutes } from "./space-state-routes.js";

export interface WorkspaceRouteDeps {
  goals: GoalService;
  feed: FeedService;
  ideas: IdeasService;
  artifacts: ArtifactService;
  memory: MemoryService;
  routines: RoutineService;
  spaceStates?: SpaceStateStore;
  spaceRuntime?: SpaceRuntimeService;
  realtime?: RealtimeHub;
}

export function registerWorkspaceRoutes(app: Hono<MuseAppEnv>, deps: WorkspaceRouteDeps): void {
  const { goals, feed, ideas, artifacts, memory, routines, spaceStates, spaceRuntime, realtime } = deps;
  registerNoStorePaths(app, ["/api/goals", "/api/goals/*", "/api/feed", "/api/feed/*", "/api/ideas", "/api/ideas/*", "/api/artifacts", "/api/artifacts/*", "/api/memories", "/api/memories/*", "/api/settings/memory", "/api/routines", "/api/routines/*"]);
  if (spaceStates) registerSpaceStateRoutes(app, { artifacts, spaceStates, spaceRuntime, realtime });
  app.get("/api/goals", (c) => {
    const body: GoalListResponse = { goals: goals.list() };
    return c.json(body, 200);
  });

  app.post("/api/goals", async (c) => {
    const parsed = await readValidatedBody(c, goalCreateRequestSchema);
    if (!parsed.ok) return parsed.response;
    return c.json<GoalResponse>({ goal: goals.create(parsed.data) }, 201);
  });

  app.patch("/api/goals/:goalId", async (c) => {
    const parsed = await readValidatedBody(c, goalUpdateRequestSchema);
    if (!parsed.ok) return parsed.response;
    const body: GoalResponse = {
      goal: goals.update(c.req.param("goalId"), parsed.data),
    };
    return c.json(body, 200);
  });

  app.delete("/api/goals/:goalId", (c) => {
    goals.delete(c.req.param("goalId"));
    return c.body(null, 204);
  });

  app.get("/api/feed", (c) => {
    const limitRaw = Number(c.req.query("limit") ?? "100");
    const body: FeedPostListResponse = {
      posts: feed.list(Number.isFinite(limitRaw) ? limitRaw : 100),
    };
    return c.json(body, 200);
  });

  app.post("/api/feed", async (c) => {
    const parsed = await readValidatedBody(c, feedPostCreateRequestSchema);
    if (!parsed.ok) return parsed.response;
    const body: FeedPostResponse = { post: feed.create(parsed.data) };
    return c.json(body, 201);
  });

  app.delete("/api/feed/:postId", (c) => {
    feed.delete(c.req.param("postId"));
    return c.body(null, 204);
  });

  app.get("/api/feed/settings", (c) => {
    const body: FeedSettingsResponse = { settings: feed.getSettings() };
    return c.json(body, 200);
  });

  app.put("/api/feed/settings", async (c) => {
    const parsed = await readValidatedBody(
      c,
      feedSettingsUpdateRequestSchema,
    );
    if (!parsed.ok) return parsed.response;
    const body: FeedSettingsResponse = {
      settings: feed.updateSettings(parsed.data),
    };
    return c.json(body, 200);
  });

  app.patch("/api/feed/:postId/like", async (c) => {
    const parsed = await readValidatedBody(c, feedPostLikeRequestSchema);
    if (!parsed.ok) return parsed.response;
    const body: FeedPostResponse = {
      post: feed.setLiked(c.req.param("postId"), parsed.data.liked),
    };
    return c.json(body, 200);
  });

  app.patch("/api/feed/:postId", async (c) => {
    const parsed = await readValidatedBody(c, feedPostUpdateRequestSchema);
    if (!parsed.ok) return parsed.response;
    const body: FeedPostResponse = {
      post: feed.update(c.req.param("postId"), parsed.data),
    };
    return c.json(body, 200);
  });

  app.get("/api/feed/:postId/provenance", (c) => {
    const body: FeedPostProvenanceResponse = {
      provenance: feed.provenance(c.req.param("postId")),
    };
    return c.json(body, 200);
  });

  app.get("/api/ideas", (c) => {
    const statusRaw = c.req.query("status");
    if (!statusRaw) {
      const body: IdeaListResponse = { ideas: ideas.list() };
      return c.json(body, 200);
    }
    const parsed = ideaStatusFilterSchema.safeParse(statusRaw);
    if (!parsed.success) {
      return apiError(
        c,
        400,
        "VALIDATION_ERROR",
        "status must be active, dismissed, started or all",
      );
    }
    const body: IdeaListResponse = {
      ideas: ideas.list({ status: parsed.data }),
    };
    return c.json(body, 200);
  });

  app.post("/api/ideas", async (c) => {
    const parsed = await readValidatedBody(c, ideaCreateRequestSchema);
    if (!parsed.ok) return parsed.response;
    const body: IdeaResponse = { idea: ideas.create(parsed.data) };
    return c.json(body, 201);
  });

  const generateIdeas = async (c: Context): Promise<Response> => {
    const parsed = await readOptionalValidatedBody(
      c,
      ideaGenerateRequestSchema,
    );
    if (!parsed.ok) return parsed.response;
    const body: IdeaGenerateResponse = await ideas.generate(parsed.data);
    return c.json(body, 201);
  };
  app.post("/api/ideas/generate", generateIdeas);

  app.patch("/api/ideas/:ideaId", async (c) => {
    const parsed = await readValidatedBody(c, ideaUpdateRequestSchema);
    if (!parsed.ok) return parsed.response;
    const body: IdeaResponse = {
      idea: ideas.update(c.req.param("ideaId"), parsed.data),
    };
    return c.json(body, 200);
  });

  app.delete("/api/ideas/:ideaId", (c) => {
    ideas.delete(c.req.param("ideaId"));
    return c.body(null, 204);
  });

  app.get("/api/artifacts", (c) => {
    const kindRaw = c.req.query("kind")?.trim();
    let kind: ArtifactKind | undefined;
    if (kindRaw) {
      if (!(ARTIFACT_KINDS as readonly string[]).includes(kindRaw)) {
        return apiError(c, 400, "VALIDATION_ERROR", `Unsupported Artifact kind: ${kindRaw}`);
      }
      kind = kindRaw as ArtifactKind;
    }
    const queryParsed = artifactListQuerySchema.safeParse({ kind: kindRaw, q: c.req.query("q") });
    if (!queryParsed.success) {
      return apiError(c, 400, "VALIDATION_ERROR", queryParsed.error.issues[0]?.message ?? "Invalid Artifact query");
    }
    const body: ArtifactListResponse = {
      artifacts: artifacts.list({ ...(kind ? { kind } : {}), ...(queryParsed.data.q ? { q: queryParsed.data.q } : {}) }),
    };
    return c.json(body, 200);
  });

  app.get("/api/artifacts/:artifactId", (c) => {
    const body: ArtifactResponse = { artifact: artifacts.get(c.req.param("artifactId")) };
    return c.json(body, 200);
  });

  app.get("/api/artifacts/:artifactId/content", async (c) => {
    const content = await artifacts.readContent(c.req.param("artifactId"));
    const download = ["1", "true"].includes((c.req.query("download") ?? "").toLowerCase());
    return c.body(
      new Uint8Array(content.bytes),
      200,
      buildSafeDownloadHeaders({
        fileName: content.artifact.fileName,
        mimeType: content.artifact.mimeType,
        byteLength: content.bytes.byteLength,
        download,
      }),
    );
  });

  app.delete("/api/artifacts/:artifactId", async (c) => {
    await artifacts.delete(c.req.param("artifactId"));
    return c.body(null, 204);
  });

  app.get("/api/memories", (c) => {
    const body: MemoryListResponse = {
      memories: memory.list({
        category: c.req.query("category") || undefined,
        q: c.req.query("q") || undefined,
      }),
    };
    return c.json(body, 200);
  });

  app.post("/api/memories", async (c) => {
    const parsed = await readValidatedBody(c, memoryCreateRequestSchema);
    if (!parsed.ok) return parsed.response;
    const body: MemoryResponse = { memory: memory.create(parsed.data) };
    return c.json(body, 201);
  });

  app.get("/api/memories/export", (c) => c.text(memory.exportMarkdown(), 200, {
    "cache-control": "no-store",
    "content-type": "text/markdown; charset=utf-8",
    "content-disposition": 'attachment; filename="muse-memory.md"',
  }));

  app.post("/api/memories/import", async (c) => {
    const contentType = c.req.header("content-type") ?? "";
    let payload: { markdown: string; replace?: boolean };
    if (contentType.includes("application/json")) {
      const parsed = await readValidatedBody(c, memoryImportRequestSchema);
      if (!parsed.ok) return parsed.response;
      payload = parsed.data;
    } else {
      const raw = await c.req.text();
      if (!raw.trim()) {
        return apiError(
          c,
          400,
          "VALIDATION_ERROR",
          "Markdown content is required",
        );
      }
      payload = { markdown: raw };
    }
    const body: MemoryImportResponse = memory.importMarkdown(payload.markdown, {
      replace: payload.replace,
    });
    return c.json(body, 200);
  });

  app.put("/api/memories/:memoryId", async (c) => {
    const id = Number(c.req.param("memoryId"));
    if (!Number.isInteger(id) || id < 1) {
      return apiError(c, 400, "VALIDATION_ERROR", "Invalid Memory id");
    }
    const parsed = await readValidatedBody(c, memoryUpdateRequestSchema);
    if (!parsed.ok) return parsed.response;
    const body: MemoryResponse = { memory: memory.update(id, parsed.data) };
    return c.json(body, 200);
  });

  app.delete("/api/memories/:memoryId", (c) => {
    const id = Number(c.req.param("memoryId"));
    if (!Number.isInteger(id) || id < 1) {
      return apiError(c, 400, "VALIDATION_ERROR", "Invalid Memory id");
    }
    memory.delete(id);
    return c.body(null, 204);
  });

  app.get("/api/settings/memory", (c) => {
    const body: MemorySettingsResponse = memory.getSettings();
    return c.json(body, 200);
  });

  app.put("/api/settings/memory", async (c) => {
    const parsed = await readValidatedBody(
      c,
      memorySettingsUpdateRequestSchema,
    );
    if (!parsed.ok) return parsed.response;
    const body: MemorySettingsResponse = memory.updateSettings(parsed.data);
    return c.json(body, 200);
  });

  app.get("/api/routines", (c) => {
    const body: RoutineListResponse = { routines: routines.list() };
    return c.json(body, 200);
  });

  app.post("/api/routines", async (c) => {
    const parsed = await readValidatedBody(c, routineCreateRequestSchema);
    if (!parsed.ok) return parsed.response;
    const body: RoutineResponse = {
      routine: routines.create(parsed.data),
    };
    return c.json(body, 201);
  });

  app.get("/api/routines/:routineId", (c) => {
    const routine = routines.get(c.req.param("routineId"));
    if (!routine) {
      return apiError(
        c,
        404,
        "ROUTINE_NOT_FOUND",
        `Routine ${c.req.param("routineId")} was not found`,
      );
    }
    const body: RoutineResponse = { routine };
    return c.json(body, 200);
  });

  const updateRoutine = async (c: Context): Promise<Response> => {
    const parsed = await readValidatedBody(c, routineUpdateRequestSchema);
    if (!parsed.ok) return parsed.response;
    const body: RoutineResponse = {
      routine: routines.update(c.req.param("routineId") ?? "", parsed.data),
    };
    return c.json(body, 200);
  };

  app.put("/api/routines/:routineId", updateRoutine);
  app.patch("/api/routines/:routineId", updateRoutine);

  app.delete("/api/routines/:routineId", (c) => {
    routines.delete(c.req.param("routineId"));
    return c.body(null, 204);
  });

  app.post("/api/routines/:routineId/enable", (c) => {
    const body: RoutineResponse = {
      routine: routines.enable(c.req.param("routineId")),
    };
    return c.json(body, 200);
  });

  app.post("/api/routines/:routineId/resume", (c) => {
    const body: RoutineResponse = {
      routine: routines.enable(c.req.param("routineId")),
    };
    return c.json(body, 200);
  });

  app.post("/api/routines/:routineId/pause", (c) => {
    const body: RoutineResponse = {
      routine: routines.pause(c.req.param("routineId"), "owner"),
    };
    return c.json(body, 200);
  });

  const runRoutineNow = (c: Context): Response => {
    const body: RoutineRunResponse = routines.runNow(
      c.req.param("routineId") ?? "",
    );
    return c.json(body, 201);
  };

  app.post("/api/routines/:routineId/run", runRoutineNow);
  app.post("/api/routines/:routineId/run-now", runRoutineNow);
  app.post("/api/routines/:routineId/trigger", runRoutineNow);
  app.post("/api/routines/:routineId/test-run", runRoutineNow);
  app.post("/api/routines/:routineId/test", runRoutineNow);
}
