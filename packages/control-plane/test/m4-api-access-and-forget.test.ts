import { randomBytes } from "node:crypto";
import { eq } from "drizzle-orm";
import { Hono } from "hono";
import { describe, expect, it } from "vitest";
import {
  FORGET_DOMAINS, MAIN_THREAD_ID,
  apiAccessFulfillRequestSchema, apiAccessRequestCreateSchema,
  type ApiAccessCheckResponse,
  type ApiAccessFulfillResponse, type ApiAccessRequestListResponse,
  type ApiAccessRequestResponse, type ForgetPlanListResponse,
  type ForgetPlanResponse, type RealtimeServerEvent,
} from "@muse/shared";
import { AgentToolRegistry, ToolExecutionError, type AgentToolContext } from "../src/agent/tools.js";
import { ArtifactService } from "../src/artifacts/service.js";
import { ApiAccessService } from "../src/credentials/api-access-service.js";
import { API_ACCESS_TOOL_NAMES, createApiAccessAgentTools } from "../src/credentials/api-access-tools.js";
import { ForgetService } from "../src/data-controls/forget-service.js";
import { FORGET_TOOL_NAMES, createForgetAgentTools } from "../src/data-controls/forget-tools.js";
import { openDatabase } from "../src/db/client.js";
import {
  apiAccessRequests, artifacts, eventHooks, ideas, messages,
  routines, runs, systemFiles, threadContextState, threads,
} from "../src/db/schema.js";
import { AppError } from "../src/errors.js";
import { FeedService } from "../src/feed/service.js";
import { GoalService } from "../src/goals/service.js";
import { apiError, type ApiErrorStatus, type MuseAppEnv } from "../src/http/context.js";
import { registerApiAccessRoutes } from "../src/http/routes/api-access-routes.js";
import { registerForgetRoutes } from "../src/http/routes/forget-routes.js";
import { IdeasService } from "../src/ideas/service.js";
import type { LlmGateway } from "../src/llm/gateway.js";
import { ModelSettingsService } from "../src/llm/settings.js";
import { MemoryService } from "../src/memory/service.js";
import type { RealtimeHub } from "../src/realtime/hub.js";
import type { SandboxClientLike } from "../src/sandbox/client.js";
import { evaluatePolicy } from "../src/sentinel/policy.js";
import { classifyActionRisk } from "../src/sentinel/policy-risk.js";
import { isUntrustedOutputTool } from "../src/sentinel/prompt-injection.js";
import { SentinelService } from "../src/sentinel/service.js";
import { classifyTaintSource } from "../src/sentinel/taint.js";
import { substituteStandInTokens } from "../src/sentinel/proxy-standin.js";
import { StandInTokenService } from "../src/sentinel/standin-service.js";
import { SystemFilesService } from "../src/system-files/service.js";
import { Vault } from "../src/vault/vault.js";

const BASE_TIME = Date.parse("2026-04-01T10:00:00.000Z");

function createHonoApp(): Hono<MuseAppEnv> {
  const app = new Hono<MuseAppEnv>();
  app.onError((error, c) => {
    if (error instanceof AppError) {
      return apiError(c, error.status as ApiErrorStatus, error.code, error.message, error.details);
    }
    throw error;
  });
  return app;
}

function createToolContext(overrides: Partial<AgentToolContext> = {}): AgentToolContext {
  return { runId: "run-m4-1", threadId: MAIN_THREAD_ID, toolCallId: "call-m4-1", signal: new AbortController().signal, ...overrides };
}

function createApiAccessFixture() {
  let now = BASE_TIME;
  const clock = () => new Date(now);
  const handle = openDatabase({ dbPath: ":memory:" });
  const vault = new Vault(handle.db, randomBytes(32), { clock });
  const standInTokens = new StandInTokenService(handle.db, { clock });
  const events: RealtimeServerEvent[] = [];
  const realtime = { broadcast: (event: RealtimeServerEvent) => { events.push(event); } };
  handle.db.insert(threads).values({ id: MAIN_THREAD_ID, kind: "main", title: "Main Chat", pinned: false, titleManuallySet: false, archived: false, createdAt: now, updatedAt: now }).run();
  const service = new ApiAccessService({ db: handle.db, vault, standInTokens, realtime, clock });
  return { handle, vault, standInTokens, events, service, advanceMs: (ms: number) => { now += ms; }, close: () => handle.close() };
}

function createForgetFixture(options: { planTtlMs?: number } = {}) {
  let now = BASE_TIME;
  const clock = () => new Date(now);
  const handle = openDatabase({ dbPath: ":memory:" });
  const vault = new Vault(handle.db, randomBytes(32), { clock });
  const events: RealtimeServerEvent[] = [];
  const realtime = { broadcast: (e: RealtimeServerEvent) => { events.push(e); } } as unknown as RealtimeHub;
  const models = new ModelSettingsService(handle.db, vault, { clock });
  const gateway = { complete: async () => ({ content: "", inputTokens: 0, outputTokens: 0 }) } as unknown as LlmGateway;
  const deletedSandboxArtifacts: string[] = [];
  const sandboxClient = {
    isConfigured: () => true,
    deleteArtifact: async (storagePath: string) => { deletedSandboxArtifacts.push(storagePath); },
  } as unknown as SandboxClientLike;

  const memory = new MemoryService({ db: handle.db, sqlite: handle.sqlite, models, gateway, realtime, clock });
  const goalsService = new GoalService({ db: handle.db, realtime, clock });
  const feedService = new FeedService({ db: handle.db, realtime, clock });
  const ideasService = new IdeasService({ db: handle.db, realtime, clock });
  const artifactsService = new ArtifactService({ db: handle.db, sandboxClient, realtime, clock });
  const systemFilesService = new SystemFilesService({ db: handle.db, clock, realtime });
  const deletedRoutines: string[] = [];
  const deletedHooks: string[] = [];
  const deletedThreads: string[] = [];

  handle.db.insert(threads).values({ id: MAIN_THREAD_ID, kind: "main", title: "Project Helios Main Chat", pinned: false, titleManuallySet: false, archived: false, createdAt: now, updatedAt: now }).run();

  const forget = new ForgetService({
    db: handle.db, memory, goals: goalsService, feed: feedService, ideas: ideasService,
    routines: { delete: (id) => { deletedRoutines.push(id); if (handle.db.delete(routines).where(eq(routines.id, id)).run().changes === 0) throw new AppError(404, "ROUTINE_NOT_FOUND", "Not found"); } },
    eventHooks: { delete: (id) => { deletedHooks.push(id); if (handle.db.delete(eventHooks).where(eq(eventHooks.id, id)).run().changes === 0) throw new AppError(404, "EVENT_HOOK_NOT_FOUND", "Not found"); } },
    artifacts: artifactsService, systemFiles: systemFilesService,
    chat: {
      deleteThread: (id) => {
        if (id === MAIN_THREAD_ID) throw new AppError(409, "MAIN_THREAD_IMMUTABLE", "Cannot delete main");
        deletedThreads.push(id);
        if (handle.db.delete(threads).where(eq(threads.id, id)).run().changes === 0) throw new AppError(404, "THREAD_NOT_FOUND", "Not found");
      },
    },
    realtime, clock, ...(options.planTtlMs !== undefined ? { planTtlMs: options.planTtlMs } : {}),
  });

  const seedAllTenDomains = () => {
    const matchMem = memory.create({ content: "Owner leads Project Helios" });
    const keepMem = memory.create({ content: "Owner likes matcha tea" });
    handle.db.insert(threads).values([
      { id: "side-helios-title", kind: "side", title: "Project Helios Roadmap", pinned: false, titleManuallySet: true, archived: false, createdAt: now, updatedAt: now },
      { id: "side-helios-summary", kind: "side", title: "Q3 Sync", pinned: false, titleManuallySet: true, archived: false, createdAt: now, updatedAt: now },
      { id: "side-keep", kind: "side", title: "Cooking Notes", pinned: false, titleManuallySet: true, archived: false, createdAt: now, updatedAt: now },
    ]).run();
    handle.db.insert(threadContextState).values({ threadId: "side-helios-summary", summary: "Reviewed project helios staffing and budget", updatedAt: now }).run();
    const msgMatchMain = handle.db.insert(messages).values({ threadId: MAIN_THREAD_ID, role: "owner", content: "Summarize Project Helios risks", status: "complete", createdAt: now, updatedAt: now }).returning().get();
    const msgKeepMain = handle.db.insert(messages).values({ threadId: MAIN_THREAD_ID, role: "owner", content: "Good morning", status: "complete", createdAt: now, updatedAt: now }).returning().get();
    for (const coreName of ["SOUL.md", "MEMORY.md", "USER.md", "HEARTBEAT.md"]) {
      handle.db.update(systemFiles).set({ content: `Core file mentioning Project Helios (${coreName})` }).where(eq(systemFiles.path, coreName)).run();
    }
    handle.db.insert(systemFiles).values([
      { path: "notes/helios-brief.md", content: "Custom notes for Project Helios", createdAt: now, updatedAt: now },
      { path: "notes/recipes.md", content: "Sourdough hydration chart", createdAt: now, updatedAt: now },
    ]).run();
    handle.db.insert(artifacts).values([
      { id: "art-helios", title: "Project Helios Spec", fileName: "helios-spec.md", sourcePath: "helios-spec.md", storagePath: "art-helios", kind: "document", mimeType: "text/markdown", size: 42, threadId: MAIN_THREAD_ID, runId: null, createdAt: now },
      { id: "art-keep", title: "Travel Checklist", fileName: "travel.md", sourcePath: "travel.md", storagePath: "art-keep", kind: "document", mimeType: "text/markdown", size: 10, threadId: MAIN_THREAD_ID, runId: null, createdAt: now },
    ]).run();
    const matchGoal = goalsService.create({ title: "Launch Project Helios" });
    const keepGoal = goalsService.create({ title: "Run a 10K" });
    const matchFeed = feedService.create({ title: "Project Helios Briefing", content: "Milestone updates" });
    const keepFeed = feedService.create({ title: "Daily Weather", content: "Sunny" });
    const matchIdea = ideasService.create({ title: "Project Helios Demo", prompt: "Draft a demo script" });
    const keepIdea = ideasService.create({ title: "Weekend Hike", prompt: "Find trails" });
    handle.db.insert(routines).values([
      { id: "rt-helios", name: "Project Helios Standup", scheduleType: "cron", cronExpression: "0 9 * * 1-5", instruction: "Check Project Helios status", threadId: MAIN_THREAD_ID, enabled: true, createdAt: now, updatedAt: now },
      { id: "rt-keep", name: "Morning News", scheduleType: "cron", cronExpression: "0 8 * * *", instruction: "Summarize headlines", threadId: MAIN_THREAD_ID, enabled: true, createdAt: now, updatedAt: now },
    ]).run();
    handle.db.insert(eventHooks).values([
      { id: "hook-helios", name: "Project Helios Releases", kind: "http", url: "https://helios.example.com/releases.json", method: "GET", cronExpression: "*/15 * * * *", instruction: "Alert on new releases", threadId: MAIN_THREAD_ID, createdAt: now, updatedAt: now },
      { id: "hook-keep", name: "HN Frontpage", kind: "http", url: "https://news.ycombinator.com/rss", method: "GET", cronExpression: "*/30 * * * *", instruction: "Summarize top links", threadId: MAIN_THREAD_ID, createdAt: now, updatedAt: now },
    ]).run();
    return { matchMem, keepMem, msgMatchMain, msgKeepMain, matchGoal, keepGoal, matchFeed, keepFeed, matchIdea, keepIdea };
  };

  return {
    handle, memory, goalsService, feedService, ideasService, events, forget,
    deletedSandboxArtifacts, deletedRoutines, deletedHooks, deletedThreads,
    advanceMs: (ms: number) => { now += ms; },
    seedAllTenDomains,
    close: () => { memory.close(); handle.close(); },
  };
}

describe("M4 Slice 1: ApiAccessService (Vault + Stand-in Token flow)", () => {
  it("creates, normalizes, fulfills with Vault + Stand-in Token, checks placeholder only, and revokes cleanly", () => {
    const fixture = createApiAccessFixture();
    const realSecret = "ghp_super_secret_real_api_key_9988776655";
    try {
      const created = fixture.service.createRequest({
        serviceName: "GitHub API", providerKind: "bearer_token",
        allowedHosts: ["API.GitHub.COM.", "*.github.com", "api.github.com"],
        allowedMethods: ["get", "post", "GET"], headerName: "Authorization", headerPrefix: "Bearer ",
        description: "Read repository issues", docsUrl: "https://docs.github.com/en/rest",
        threadId: MAIN_THREAD_ID, runId: "run-gh-1",
      });
      expect(created).toMatchObject({
        status: "pending", allowedHosts: ["api.github.com", "*.github.com"],
        allowedMethods: ["GET", "POST"], vaultScope: "api_access", vaultName: `api_access_${created.id}`,
      });
      expect(created.id).toMatch(/^api_req_/);
      expect(fixture.service.checkAccess(created.id)).toMatchObject({ ready: false, standInToken: null });

      fixture.advanceMs(5_000);
      const fulfilled = fixture.service.fulfill(created.id, { secret: realSecret, allowedHosts: ["API.GITHUB.COM"], allowedMethods: ["get"] });
      expect(fulfilled.request).toMatchObject({ status: "fulfilled", allowedHosts: ["api.github.com"], allowedMethods: ["GET"] });
      expect(fulfilled.tokenPrefix).toMatch(/^muse_st_/);
      expect(JSON.stringify(fulfilled)).not.toContain(realSecret);

      const rawRow = fixture.handle.db.select().from(apiAccessRequests).where(eq(apiAccessRequests.id, created.id)).get();
      expect(JSON.stringify(rawRow)).not.toContain(realSecret);
      expect(fixture.vault.getSecret(created.vaultScope, created.vaultName)).toBe(realSecret);

      const readyCheck = fixture.service.checkAccess(created.id);
      expect(readyCheck.ready).toBe(true);
      expect(readyCheck.standInToken).toMatch(/^muse_st_/);
      expect(JSON.stringify(readyCheck)).not.toContain(realSecret);
      expect(readyCheck.usageHint).toContain("Authorization: Bearer ");
      expect(readyCheck.usageHint).toContain("api.github.com");

      const subDeps = { tokens: fixture.standInTokens, getSecret: (s: string, n: string) => fixture.vault.getSecret(s, n) };
      const substituted = substituteStandInTokens({ Authorization: `Bearer ${readyCheck.standInToken}` }, "api.github.com", "GET", subDeps);
      expect(substituted.ok).toBe(true);
      if (substituted.ok) expect(substituted.headers.Authorization).toBe(`Bearer ${realSecret}`);
      expect(substituteStandInTokens({ Authorization: `Bearer ${readyCheck.standInToken}` }, "evil.example.com", "GET", subDeps).ok).toBe(false);

      expect(() => fixture.service.fulfill(created.id, { secret: "x" })).toThrowError(
        expect.objectContaining({ status: 409, code: "API_ACCESS_REQUEST_NOT_PENDING" }),
      );

      const revoked = fixture.service.revoke(created.id);
      expect(revoked.status).toBe("revoked");
      expect(fixture.vault.getSecret(created.vaultScope, created.vaultName)).toBeNull();
      expect(fixture.vault.getSecret("api_access_placeholder", created.id)).toBeNull();
      expect(fixture.standInTokens.get(fulfilled.standInTokenId)).toBeNull();
      expect(fixture.service.checkAccess(created.id)).toMatchObject({ ready: false, standInToken: null });
      expect(fixture.events.filter((e) => e.type === "api_access_request.updated")).toHaveLength(3);
    } finally {
      fixture.close();
    }
  });

  it("validates hosts, docsUrl, methods, rejection flow, status filters, and 404 errors", () => {
    const fixture = createApiAccessFixture();
    try {
      expect(() => fixture.service.createRequest({
        serviceName: "Bad", providerKind: "api_key", allowedHosts: ["https://api.example.com/v1"],
        headerName: "X-API-Key", description: "Bad host",
      })).toThrowError(expect.objectContaining({ status: 400, code: "INVALID_API_ACCESS_HOST" }));
      expect(() => fixture.service.createRequest({
        serviceName: "Bad", providerKind: "api_key", allowedHosts: ["api.example.com"],
        headerName: "X-API-Key", description: "Bad docs", docsUrl: "javascript:alert(1)",
      })).toThrowError(expect.objectContaining({ status: 400 }));
      expect(() => fixture.service.createRequest({
        serviceName: "Bad", providerKind: "api_key", allowedHosts: ["api.example.com"],
        allowedMethods: ["POST-1"], headerName: "X-API-Key", description: "Bad method",
      })).toThrowError(expect.objectContaining({ status: 400 }));

      const req = fixture.service.createRequest({
        serviceName: "Stripe", providerKind: "bearer_token", allowedHosts: ["api.stripe.com"],
        headerName: "Authorization", description: "Check invoices",
      });
      expect(() => fixture.service.fulfill(req.id, { secret: "   " })).toThrowError(expect.objectContaining({ status: 400 }));
      expect(fixture.service.reject(req.id, "Not needed")).toMatchObject({ status: "rejected", rejectionReason: "Not needed" });
      expect(fixture.service.list({ status: "rejected" })).toHaveLength(1);
      expect(fixture.service.list({ status: "pending" })).toHaveLength(0);
      expect(() => fixture.service.get("api_req_missing")).toThrowError(
        expect.objectContaining({ status: 404, code: "API_ACCESS_REQUEST_NOT_FOUND" }),
      );
    } finally {
      fixture.close();
    }
  });
});

describe("M4 Slice 1: API access tools & HTTP routes", () => {
  it("runs Agent request -> Owner HTTP fulfill -> Agent check placeholder -> HTTP revoke with no-store headers", async () => {
    const fixture = createApiAccessFixture();
    const realSecret = "sk_live_never_expose_to_agent_or_sqlite_4455";
    try {
      const tools = createApiAccessAgentTools(fixture.service);
      const descriptors = new AgentToolRegistry(tools).descriptors();
      expect(descriptors.every((d) => d.inputSchema !== undefined)).toBe(true);
      const requestTool = tools.find((t) => t.name === API_ACCESS_TOOL_NAMES.request)!;
      const listTool = tools.find((t) => t.name === API_ACCESS_TOOL_NAMES.list)!;
      const checkTool = tools.find((t) => t.name === API_ACCESS_TOOL_NAMES.check)!;

      expect(evaluatePolicy(requestTool.buildAction({ serviceName: "Linear" }), []).effect).toBe("allow");
      expect(evaluatePolicy(listTool.buildAction({}), []).effect).toBe("allow");
      expect(evaluatePolicy(checkTool.buildAction({ requestId: "api_req_1" }), []).effect).toBe("allow");
      await expect(requestTool.execute({ serviceName: "" }, createToolContext())).rejects.toThrowError(ToolExecutionError);
      await expect(checkTool.execute({}, createToolContext())).rejects.toThrowError(/INVALID_ARGUMENTS:/);

      const requested = (await requestTool.execute({
        serviceName: "Linear", providerKind: "bearer_token", allowedHosts: ["api.linear.app"],
        allowedMethods: ["POST"], headerName: "Authorization", headerPrefix: "Bearer ", description: "Query issues",
      }, createToolContext())) as { request: ApiAccessRequestResponse["request"]; summary: string };
      expect(requested.request.status).toBe("pending");

      const app = createHonoApp();
      registerApiAccessRoutes(app, { apiAccess: fixture.service });

      const badStatusRes = await app.request("/api/credentials/api-access-requests?status=bogus");
      expect(badStatusRes.status).toBe(400);
      expect(badStatusRes.headers.get("cache-control")).toBe("no-store");

      const listRes = await app.request("/api/credentials/api-access-requests?status=pending");
      expect(listRes.status).toBe(200);
      expect(listRes.headers.get("cache-control")).toBe("no-store");
      expect(((await listRes.json()) as ApiAccessRequestListResponse).requests).toHaveLength(1);

      const fulfillRes = await app.request(`/api/credentials/api-access-requests/${requested.request.id}/fulfill`, {
        method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ secret: realSecret }),
      });
      expect(fulfillRes.status).toBe(200);
      expect(fulfillRes.headers.get("cache-control")).toBe("no-store");
      const fulfillText = await fulfillRes.text();
      expect(fulfillText).not.toContain(realSecret);
      const fulfillBody = JSON.parse(fulfillText) as ApiAccessFulfillResponse;

      const checked = (await checkTool.execute({ requestId: requested.request.id }, createToolContext())) as ApiAccessCheckResponse;
      expect(checked.ready).toBe(true);
      expect(checked.standInToken).toMatch(/^muse_st_/);
      expect(JSON.stringify(checked)).not.toContain(realSecret);

      const httpCreateRes = await app.request("/api/credentials/api-access-requests", {
        method: "POST", headers: { "content-type": "application/json" },
        body: JSON.stringify({ serviceName: "Notion", allowedHosts: ["api.notion.com"], description: "Read pages" }),
      });
      expect(httpCreateRes.status).toBe(201);
      const createdHttp = (await httpCreateRes.json()) as ApiAccessRequestResponse;

      const rejectRes = await app.request(`/api/credentials/api-access-requests/${createdHttp.request.id}/reject`, {
        method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ reason: "Use MCP" }),
      });
      expect(rejectRes.status).toBe(200);
      expect(rejectRes.headers.get("cache-control")).toBe("no-store");
      expect(((await rejectRes.json()) as ApiAccessRequestResponse).request).toMatchObject({ status: "rejected", rejectionReason: "Use MCP" });

      const revokeRes = await app.request(`/api/credentials/api-access-requests/${requested.request.id}`, { method: "DELETE" });
      expect(revokeRes.status).toBe(200);
      expect(revokeRes.headers.get("cache-control")).toBe("no-store");
      expect(((await revokeRes.json()) as ApiAccessRequestResponse).request.status).toBe("revoked");
      expect(fixture.vault.getSecret(requested.request.vaultScope, requested.request.vaultName)).toBeNull();
      expect(fixture.vault.getSecret("api_access_placeholder", requested.request.id)).toBeNull();
      expect(fixture.standInTokens.get(fulfillBody.standInTokenId)).toBeNull();
    } finally {
      fixture.close();
    }
  });
});

describe("M4 Slice 1: ForgetService (two-phase cross-domain deletion)", () => {
  it("scans read-only across all 10 domains, protects main thread & core system files, and deletes ONLY pinned IDs on confirm", async () => {
    const fixture = createForgetFixture();
    try {
      const seeded = fixture.seedAllTenDomains();
      const plan = await fixture.forget.createPlan({ query: "project helios", threadId: MAIN_THREAD_ID, runId: "run-forget-1" });
      expect(plan.id).toMatch(/^forget_/);
      expect(plan.domains).toEqual([...FORGET_DOMAINS]);
      expect(plan.counts).toEqual({
        memories: 1, threads: 2, messages: 1, system_files: 1, artifacts: 1,
        goals: 1, feed: 1, ideas: 1, routines: 1, event_hooks: 1,
      });
      expect(plan.totalCount).toBe(11);
      expect(plan.targets.some((t) => t.domain === "threads" && t.id === MAIN_THREAD_ID)).toBe(false);
      expect(plan.targets.some((t) => t.domain === "system_files" && ["SOUL.md", "MEMORY.md", "USER.md", "HEARTBEAT.md"].includes(t.id))).toBe(false);
      expect(plan.targets.some((t) => t.domain === "system_files" && t.id === "notes/helios-brief.md")).toBe(true);
      expect(fixture.handle.db.select().from(ideas).all()).toHaveLength(2);

      // Post-plan matching record MUST survive confirm (pinned-ID guarantee)
      const lateMem = fixture.memory.create({ content: "Late Project Helios note added after plan" });
      await expect(fixture.forget.confirmPlan(plan.id, { expectedTotalCount: 999 })).rejects.toThrowError(
        expect.objectContaining({ status: 409, code: "FORGET_PLAN_COUNT_MISMATCH" }),
      );

      const confirmed = await fixture.forget.confirmPlan(plan.id, { expectedTotalCount: plan.totalCount });
      expect(confirmed).toMatchObject({ status: "confirmed", totalDeleted: 11 });
      expect(fixture.memory.get(seeded.matchMem.id)).toBeNull();
      expect(fixture.memory.get(seeded.keepMem.id)).not.toBeNull();
      expect(fixture.memory.get(lateMem.id)).not.toBeNull();

      const remainingThreads = fixture.handle.db.select({ id: threads.id }).from(threads).all().map((r) => r.id);
      expect(remainingThreads).toEqual(expect.arrayContaining([MAIN_THREAD_ID, "side-keep"]));
      expect(fixture.deletedThreads.sort()).toEqual(["side-helios-summary", "side-helios-title"]);
      expect(fixture.handle.db.select({ id: messages.id }).from(messages).all().map((r) => r.id)).toEqual([seeded.msgKeepMain.id]);

      const remainingSysPaths = fixture.handle.db.select({ path: systemFiles.path }).from(systemFiles).all().map((r) => r.path);
      expect(remainingSysPaths).toEqual(expect.arrayContaining(["SOUL.md", "MEMORY.md", "USER.md", "HEARTBEAT.md", "notes/recipes.md"]));
      expect(remainingSysPaths).not.toContain("notes/helios-brief.md");

      expect(fixture.deletedSandboxArtifacts).toEqual(["art-helios"]);
      expect(fixture.handle.db.select().from(artifacts).all()).toHaveLength(1);
      expect(fixture.goalsService.list().map((g) => g.id)).toEqual([seeded.keepGoal.id]);
      expect(fixture.feedService.list().map((p) => p.id)).toEqual([seeded.keepFeed.id]);
      expect(fixture.handle.db.select().from(ideas).all().map((i) => i.id)).toEqual([seeded.keepIdea.id]);
      expect(fixture.deletedRoutines).toEqual(["rt-helios"]);
      expect(fixture.deletedHooks).toEqual(["hook-helios"]);
      await expect(fixture.forget.confirmPlan(plan.id)).rejects.toThrowError(
        expect.objectContaining({ status: 409, code: "FORGET_PLAN_NOT_PENDING" }),
      );
    } finally {
      fixture.close();
    }
  });

  it("enforces expiry on read/confirm, maxPerDomain cap, and cancellation", async () => {
    const fixture = createForgetFixture({ planTtlMs: 60_000 });
    try {
      for (let i = 1; i <= 4; i += 1) fixture.memory.create({ content: `Acme note #${i}` });
      const capped = await fixture.forget.createPlan({ query: "acme", domains: ["memories"], maxPerDomain: 2 });
      expect(capped.counts.memories).toBe(2);
      expect(fixture.forget.cancelPlan(capped.id).status).toBe("cancelled");
      await expect(fixture.forget.confirmPlan(capped.id)).rejects.toThrowError(
        expect.objectContaining({ status: 409, code: "FORGET_PLAN_NOT_PENDING" }),
      );

      fixture.advanceMs(1_000);
      const expiring = await fixture.forget.createPlan({ query: "acme", domains: ["memories"] });
      fixture.advanceMs(1_000);
      const expiringRead = await fixture.forget.createPlan({ query: "acme", domains: ["memories"] });
      fixture.advanceMs(60_001);
      expect(fixture.forget.getPlan(expiringRead.id).status).toBe("expired");
      await expect(fixture.forget.confirmPlan(expiring.id)).rejects.toThrowError(
        expect.objectContaining({ status: 409, code: "FORGET_PLAN_EXPIRED" }),
      );
      expect(fixture.forget.listPlans(10).map((p) => p.status)).toEqual(["expired", "expired", "cancelled"]);
      expect(fixture.memory.list()).toHaveLength(4);
    } finally {
      fixture.close();
    }
  });
});

describe("M4 Slice 1: Forget tools & HTTP routes", () => {
  it("gates forget_confirm as Sentinel ask while allowing forget_plan/forget_cancel, and exposes no-store HTTP routes", async () => {
    const fixture = createForgetFixture();
    try {
      const m1 = fixture.memory.create({ content: "Forgettable beta secret" });
      const m2 = fixture.memory.create({ content: "Forgettable gamma secret" });
      const m3 = fixture.memory.create({ content: "Keep this memory" });

      const tools = createForgetAgentTools(fixture.forget);
      expect(new AgentToolRegistry(tools).descriptors().every((d) => d.inputSchema !== undefined)).toBe(true);
      const planTool = tools.find((t) => t.name === FORGET_TOOL_NAMES.plan)!;
      const confirmTool = tools.find((t) => t.name === FORGET_TOOL_NAMES.confirm)!;
      const cancelTool = tools.find((t) => t.name === FORGET_TOOL_NAMES.cancel)!;

      expect(evaluatePolicy(planTool.buildAction({ query: "beta" }), []).effect).toBe("allow");
      expect(evaluatePolicy(confirmTool.buildAction({ planId: "forget_1" }), []).effect).toBe("ask");
      expect(evaluatePolicy(cancelTool.buildAction({ planId: "forget_1" }), []).effect).toBe("allow");
      await expect(planTool.execute({ query: "" }, createToolContext())).rejects.toThrowError(ToolExecutionError);
      await expect(confirmTool.execute({}, createToolContext())).rejects.toThrowError(/INVALID_ARGUMENTS:/);

      const plannedCancel = (await planTool.execute({ query: "beta", domains: ["memories"] }, createToolContext())) as { plan: ForgetPlanResponse["plan"] };
      expect(((await cancelTool.execute({ planId: plannedCancel.plan.id }, createToolContext())) as { plan: ForgetPlanResponse["plan"] }).plan.status).toBe("cancelled");

      const plannedConfirm = (await planTool.execute({ query: "gamma", domains: ["memories"] }, createToolContext())) as { plan: ForgetPlanResponse["plan"] };
      const toolConfirmed = (await confirmTool.execute({ planId: plannedConfirm.plan.id, expectedTotalCount: 1 }, createToolContext())) as { plan: ForgetPlanResponse["plan"] };
      expect(toolConfirmed.plan).toMatchObject({ status: "confirmed", totalDeleted: 1 });
      expect(fixture.memory.get(m2.id)).toBeNull();

      const app = createHonoApp();
      registerForgetRoutes(app, { forget: fixture.forget });

      const createRes = await app.request("/api/forget/plans", {
        method: "POST", headers: { "content-type": "application/json" },
        body: JSON.stringify({ query: "beta", domains: ["memories"] }),
      });
      expect(createRes.status).toBe(201);
      expect(createRes.headers.get("cache-control")).toBe("no-store");
      const createdBody = (await createRes.json()) as ForgetPlanResponse;

      const listRes = await app.request("/api/forget/plans?limit=10");
      expect(listRes.status).toBe(200);
      expect(listRes.headers.get("cache-control")).toBe("no-store");
      expect(((await listRes.json()) as ForgetPlanListResponse).plans.length).toBeGreaterThanOrEqual(3);

      const badLimitRes = await app.request("/api/forget/plans?limit=0");
      expect(badLimitRes.status).toBe(400);
      expect(badLimitRes.headers.get("cache-control")).toBe("no-store");

      const getRes = await app.request(`/api/forget/plans/${createdBody.plan.id}`);
      expect(getRes.status).toBe(200);
      expect(getRes.headers.get("cache-control")).toBe("no-store");

      const mismatchRes = await app.request(`/api/forget/plans/${createdBody.plan.id}/confirm`, {
        method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ expectedTotalCount: 99 }),
      });
      expect(mismatchRes.status).toBe(409);
      expect(mismatchRes.headers.get("cache-control")).toBe("no-store");

      const confirmRes = await app.request(`/api/forget/plans/${createdBody.plan.id}/confirm`, {
        method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ expectedTotalCount: 1 }),
      });
      expect(confirmRes.status).toBe(200);
      expect(confirmRes.headers.get("cache-control")).toBe("no-store");
      expect(((await confirmRes.json()) as ForgetPlanResponse).plan).toMatchObject({ status: "confirmed", totalDeleted: 1 });
      expect(fixture.memory.get(m1.id)).toBeNull();
      expect(fixture.memory.get(m3.id)).not.toBeNull();

      const secondRes = await app.request("/api/forget/plans", {
        method: "POST", headers: { "content-type": "application/json" },
        body: JSON.stringify({ query: "keep", domains: ["memories"] }),
      });
      const secondPlan = (await secondRes.json()) as ForgetPlanResponse;
      const cancelRes = await app.request(`/api/forget/plans/${secondPlan.plan.id}/cancel`, { method: "POST" });
      expect(cancelRes.status).toBe(200);
      expect(cancelRes.headers.get("cache-control")).toBe("no-store");
      expect(((await cancelRes.json()) as ForgetPlanResponse).plan.status).toBe("cancelled");
    } finally {
      fixture.close();
    }
  });
});

describe("M4 Security Fixes — Slice A: Sentinel forget_confirm hard-lock, domain targets, copy & credentials escalation", () => {
  it("classifies forget_confirm as sensitive_write destructive_delete, hard-locks against Allow rules, binds path to planId, and formats Owner copy", () => {
    const fixture = createForgetFixture();
    try {
      const sentinel = new SentinelService(fixture.handle.db, {
        clock: () => new Date(BASE_TIME),
      });
      const tools = createForgetAgentTools(fixture.forget);
      const confirmTool = tools.find((t) => t.name === FORGET_TOOL_NAMES.confirm)!;
      const cancelTool = tools.find((t) => t.name === FORGET_TOOL_NAMES.cancel)!;

      // Accurate domain targets (no "agent" spoofing)
      expect(cancelTool.buildAction({ planId: "forget_plan_1" }).target).toBe("forget");
      expect(evaluatePolicy(cancelTool.buildAction({ planId: "forget_plan_1" }), []).effect).toBe("allow");

      const apiFixture = createApiAccessFixture();
      try {
        const apiTools = createApiAccessAgentTools(apiFixture.service);
        const reqTool = apiTools.find((t) => t.name === API_ACCESS_TOOL_NAMES.request)!;
        const checkTool = apiTools.find((t) => t.name === API_ACCESS_TOOL_NAMES.check)!;

        expect(reqTool.buildAction({ serviceName: "GitHub" }).target).toBe("credentials");
        expect(evaluatePolicy(reqTool.buildAction({ serviceName: "GitHub" }), []).effect).toBe("allow");

        // credentials_check_api_access escalates to ask when Run has prompt_injection_detected taint
        const checkAction = checkTool.buildAction({ requestId: "api_req_1" });
        expect(evaluatePolicy(checkAction, [], { runTainted: true, runTaintSources: ["private_memory"] }).effect).toBe("allow");
        expect(
          evaluatePolicy(checkAction, [], {
            runTainted: true,
            runTaintSources: ["prompt_injection_detected"],
          }),
        ).toMatchObject({
          effect: "ask",
          reasonCode: "prompt_injection_egress_requires_approval",
        });
        expect(
          evaluatePolicy(checkAction, [], {
            runTainted: true,
            runTaintSources: ["private_memory", "prompt_injection_detected"],
          }).effect,
        ).toBe("ask");
      } finally {
        apiFixture.close();
      }

      // forget_confirm risk classification & per-plan path binding
      const confirmPlanA = confirmTool.buildAction({ planId: "forget_plan_A", expectedTotalCount: 3 });
      const confirmPlanB = confirmTool.buildAction({ planId: "forget_plan_B", expectedTotalCount: 2 });
      expect(confirmPlanA.path).toBe("forget_plan_A");
      expect(confirmPlanB.path).toBe("forget_plan_B");
      expect(classifyActionRisk(confirmPlanA)).toEqual({
        riskLevel: "sensitive_write",
        category: "destructive_delete",
      });

      // Explicit Allow policy CANNOT permanently bypass forget_confirm
      const allowAllForget = sentinel.policies.create({
        name: "Allow forget confirm",
        effect: "allow",
        target: "forget",
        action: "forget_confirm",
      });
      expect(evaluatePolicy(confirmPlanA, [allowAllForget])).toMatchObject({
        effect: "ask",
        source: "default",
        reasonCode: "sensitive_write_always_requires_approval",
        reasonParams: { category: "destructive_delete" },
      });

      // Explicit Deny policy STILL wins over ask
      const denyForget = sentinel.policies.create({
        name: "Deny forget confirm",
        effect: "deny",
        target: "forget",
        action: "forget_confirm",
      });
      expect(evaluatePolicy(confirmPlanA, [allowAllForget, denyForget]).effect).toBe("deny");
      sentinel.policies.delete(denyForget.id);

      // Approval DTO has canAlwaysAllow: false + clear Owner copy with planId
      fixture.handle.db
        .insert(runs)
        .values({
          id: "run-forget-lock",
          threadId: MAIN_THREAD_ID,
          status: "running",
          title: "Forget lock run",
          runKind: "chat",
          inputTokens: 0,
          outputTokens: 0,
          createdAt: BASE_TIME,
          startedAt: BASE_TIME,
        })
        .run();
      const approval = sentinel.approvals.create({
        runId: "run-forget-lock",
        threadId: MAIN_THREAD_ID,
        toolCallId: "tc-forget-A",
        toolName: FORGET_TOOL_NAMES.confirm,
        action: confirmPlanA,
        createdAt: BASE_TIME,
        expiresAt: BASE_TIME + 60_000,
      });
      expect(approval.riskLevel).toBe("sensitive_write");
      expect(approval.riskCategory).toBe("destructive_delete");
      expect(approval.canAlwaysAllow).toBe(false);
      expect(approval.humanTitle).toContain("forget_plan_A");
      expect(approval.humanDescription).toContain("forget_plan_A");
      expect(approval.humanDescription).toContain("3");

      // Task-scoped approval for plan A MUST NOT auto-approve plan B in the same Run
      sentinel.approvals.decide(approval.id, {
        status: "approved",
        decisionScope: "task",
        remember: true,
        decidedAt: BASE_TIME + 1_000,
      });
      expect(sentinel.evaluate(confirmPlanA, { runId: "run-forget-lock" }).effect).toBe("allow");
      expect(sentinel.evaluate(confirmPlanB, { runId: "run-forget-lock" }).effect).toBe("ask");
    } finally {
      fixture.close();
    }
  });
});

describe("M4 Security Fixes — Slice B: Sentinel taint propagation & prompt-injection coverage", () => {
  it("marks private_memory taint for forget_plan (unless memories excluded), feed_regenerate, and muse_db queries referencing forget_plans", () => {
    expect(
      classifyTaintSource({
        kind: "tool",
        target: "forget",
        method: "forget_plan",
        access: "read",
        params: { query: "secret" },
      }),
    ).toBe("private_memory");

    expect(
      classifyTaintSource({
        kind: "tool",
        target: "forget",
        method: "forget_plan",
        access: "read",
        params: { query: "secret", domains: ["goals", "memories"] },
      }),
    ).toBe("private_memory");

    expect(
      classifyTaintSource({
        kind: "tool",
        target: "forget",
        method: "forget_plan",
        access: "read",
        params: { query: "secret", domains: ["goals", "ideas"] },
      }),
    ).toBeNull();

    expect(
      classifyTaintSource({
        kind: "tool",
        target: "feed",
        method: "feed_regenerate",
        access: "write",
        params: { count: 2 },
      }),
    ).toBe("private_memory");

    expect(
      classifyTaintSource({
        kind: "tool",
        target: "agent",
        method: "muse_db",
        access: "read",
        params: { sql: "SELECT id, targets_json FROM forget_plans LIMIT 5" },
      }),
    ).toBe("private_memory");

    expect(
      classifyTaintSource({
        kind: "tool",
        target: "agent",
        method: "muse_db",
        access: "read",
        params: { sql: 'SELECT id FROM main."forget_plans" LIMIT 5' },
      }),
    ).toBe("private_memory");

    expect(
      classifyTaintSource({
        kind: "tool",
        target: "agent",
        method: "muse_db",
        access: "read",
        params: { sql: "SELECT 'forget_plans' AS note FROM threads LIMIT 1" },
      }),
    ).toBeNull();

    expect(
      classifyTaintSource({
        kind: "tool",
        target: "agent",
        method: "muse_db",
        access: "read",
        params: { sql: "SELECT path FROM system_files JOIN forget_plans LIMIT 1" },
      }),
    ).toBe("protected_system_file");
  });

  it("includes self_improvement_run, self_improvement_status, and feed_regenerate in UNTRUSTED_OUTPUT_TOOLS", () => {
    expect(isUntrustedOutputTool("self_improvement_run")).toBe(true);
    expect(isUntrustedOutputTool("self_improvement_status")).toBe(true);
    expect(isUntrustedOutputTool("feed_regenerate")).toBe(true);
  });
});

describe("M4 Security Fixes — Slice C: ForgetService TOCTOU lock, streaming messages, partial persistence & Sandbox files", () => {
  it("guards against concurrent confirmPlan/cancelPlan with 409 FORGET_PLAN_IN_PROGRESS and releases lock in finally", async () => {
    const fixture = createForgetFixture();
    try {
      let releaseFirstDelete!: () => void;
      const firstDeleteGate = new Promise<void>((resolve) => {
        releaseFirstDelete = resolve;
      });
      let deleteStarted!: () => void;
      const deleteStartedPromise = new Promise<void>((resolve) => {
        deleteStarted = resolve;
      });

      const now = BASE_TIME;
      fixture.handle.db.insert(artifacts).values({
        id: "art-lock-1",
        title: "Lock target artifact",
        fileName: "lock.md",
        sourcePath: "lock.md",
        storagePath: "art-lock-1",
        kind: "document",
        mimeType: "text/markdown",
        size: 12,
        threadId: MAIN_THREAD_ID,
        runId: null,
        createdAt: now,
      }).run();

      const gatedForget = new ForgetService({
        db: fixture.handle.db,
        memory: fixture.memory,
        goals: fixture.goalsService,
        feed: fixture.feedService,
        ideas: fixture.ideasService,
        routines: { delete: () => {} },
        artifacts: {
          delete: async (id) => {
            deleteStarted();
            await firstDeleteGate;
            fixture.handle.db.delete(artifacts).where(eq(artifacts.id, id)).run();
          },
        },
        clock: () => new Date(now),
      });

      const plan = await gatedForget.createPlan({ query: "lock target", domains: ["artifacts"] });
      expect(plan.totalCount).toBe(1);

      const firstConfirm = gatedForget.confirmPlan(plan.id);
      await deleteStartedPromise;

      await expect(gatedForget.confirmPlan(plan.id)).rejects.toThrowError(
        expect.objectContaining({ status: 409, code: "FORGET_PLAN_IN_PROGRESS" }),
      );
      expect(() => gatedForget.cancelPlan(plan.id)).toThrowError(
        expect.objectContaining({ status: 409, code: "FORGET_PLAN_IN_PROGRESS" }),
      );

      releaseFirstDelete();
      const confirmed = await firstConfirm;
      expect(confirmed).toMatchObject({ status: "confirmed", totalDeleted: 1 });
    } finally {
      fixture.close();
    }
  });

  it("excludes streaming messages on scan and gracefully skips MESSAGE_STREAMING during confirmPlan", async () => {
    const fixture = createForgetFixture();
    try {
      const now = BASE_TIME;
      const streamingMsg = fixture.handle.db
        .insert(messages)
        .values({ threadId: MAIN_THREAD_ID, role: "assistant", content: "Streaming Zephyr draft", status: "streaming", createdAt: now, updatedAt: now })
        .returning()
        .get();
      const completeMsg1 = fixture.handle.db
        .insert(messages)
        .values({ threadId: MAIN_THREAD_ID, role: "owner", content: "Complete Zephyr note 1", status: "complete", createdAt: now + 1, updatedAt: now + 1 })
        .returning()
        .get();
      const completeMsg2 = fixture.handle.db
        .insert(messages)
        .values({ threadId: MAIN_THREAD_ID, role: "owner", content: "Complete Zephyr note 2", status: "complete", createdAt: now + 2, updatedAt: now + 2 })
        .returning()
        .get();

      const forget = new ForgetService({
        db: fixture.handle.db,
        memory: fixture.memory,
        goals: fixture.goalsService,
        feed: fixture.feedService,
        ideas: fixture.ideasService,
        routines: { delete: () => {} },
        artifacts: { delete: async () => {} },
        chat: {
          deleteThread: () => {},
          deleteMessage: (_threadId, messageId) => {
            if (messageId === completeMsg1.id) {
              throw new AppError(409, "MESSAGE_STREAMING", "Streaming now");
            }
            fixture.handle.db.delete(messages).where(eq(messages.id, messageId)).run();
          },
        },
        clock: () => new Date(now),
      });

      const plan = await forget.createPlan({ query: "zephyr", domains: ["messages"] });
      expect(plan.targets.map((t) => Number(t.id)).sort((a, b) => a - b)).toEqual([completeMsg1.id, completeMsg2.id]);
      expect(plan.targets.some((t) => Number(t.id) === streamingMsg.id)).toBe(false);

      const confirmed = await forget.confirmPlan(plan.id);
      expect(confirmed).toMatchObject({ status: "confirmed", totalDeleted: 1 });
      const remaining = fixture.handle.db.select({ id: messages.id }).from(messages).all().map((r) => r.id);
      expect(remaining).toContain(streamingMsg.id);
      expect(remaining).toContain(completeMsg1.id);
      expect(remaining).not.toContain(completeMsg2.id);
    } finally {
      fixture.close();
    }
  });

  it("persists partial deletedCounts/totalDeleted into resultJson when an error occurs mid-confirmPlan", async () => {
    const fixture = createForgetFixture();
    try {
      const now = BASE_TIME;
      fixture.handle.db.insert(artifacts).values({
        id: "art-partial-1",
        title: "Partial Phoenix artifact",
        fileName: "phoenix.md",
        sourcePath: "phoenix.md",
        storagePath: "art-partial-1",
        kind: "document",
        mimeType: "text/markdown",
        size: 16,
        threadId: MAIN_THREAD_ID,
        runId: null,
        createdAt: now,
      }).run();
      const mem = fixture.memory.create({ content: "Partial Phoenix memory" });

      let failMemoryDelete = true;
      const forget = new ForgetService({
        db: fixture.handle.db,
        memory: {
          delete: (id) => {
            if (failMemoryDelete) throw new Error("Simulated mid-confirm DB failure");
            fixture.memory.delete(id);
          },
        },
        goals: fixture.goalsService,
        feed: fixture.feedService,
        ideas: fixture.ideasService,
        routines: { delete: () => {} },
        artifacts: {
          delete: async (id) => {
            const res = fixture.handle.db.delete(artifacts).where(eq(artifacts.id, id)).run();
            if (res.changes === 0) throw new AppError(404, "ARTIFACT_NOT_FOUND", "Not found");
          },
        },
        clock: () => new Date(now),
      });

      const plan = await forget.createPlan({ query: "partial phoenix", domains: ["artifacts", "memories"] });
      expect(plan.totalCount).toBe(2);

      await expect(forget.confirmPlan(plan.id)).rejects.toThrowError("Simulated mid-confirm DB failure");

      const afterFail = forget.getPlan(plan.id);
      expect(afterFail.status).toBe("pending");
      expect(afterFail.totalDeleted).toBe(1);
      expect(afterFail.deletedCounts).toMatchObject({ artifacts: 1, memories: 0 });
      expect(fixture.memory.get(mem.id)).not.toBeNull();

      // Lock was released in finally, so retrying after fault clears completes cleanly
      failMemoryDelete = false;
      const retried = await forget.confirmPlan(plan.id);
      expect(retried).toMatchObject({ status: "confirmed", totalDeleted: 2 });
      expect(retried.deletedCounts).toMatchObject({ artifacts: 1, memories: 1 });
      expect(fixture.memory.get(mem.id)).toBeNull();
    } finally {
      fixture.close();
    }
  });

  it("scans and deletes real Sandbox non-core .md/.txt files while skipping core files, dotfiles, artifacts/, spaces/, hooks/ and capping at 200 reads", async () => {
    const fixture = createForgetFixture();
    try {
      const files = new Map<string, string>([
        ["people/alice-lin.md", "Alice Lin leads Project Nebula"],
        ["groups/nebula-core.md", "Core team for Project Nebula"],
        ["notes/nebula-todo.txt", "Follow up on Project Nebula launch"],
        ["people/bob.md", "Bob works on gardening"],
        ["SOUL.md", "Core SOUL mentioning Project Nebula"],
        ["nested/MEMORY.md", "Nested core name mentioning Project Nebula"],
        [".hidden.md", "Dotfile mentioning Project Nebula"],
        [".muse/private.md", "Hidden dir mentioning Project Nebula"],
        ["artifacts/nebula-doc.md", "Artifact dir mentioning Project Nebula"],
        ["spaces/nebula-space.md", "Spaces dir mentioning Project Nebula"],
        ["hooks/nebula-hook.md", "Hooks dir mentioning Project Nebula"],
      ]);
      const deletedPaths: string[] = [];
      const readPaths: string[] = [];

      const mockSandbox = {
        isConfigured: () => true,
        glob: async (pattern: string) => {
          const ext = pattern.endsWith(".txt") ? ".txt" : ".md";
          return {
            path: ".",
            pattern,
            matches: [...files.keys()].filter((p) => p.endsWith(ext)).sort(),
          };
        },
        readFile: async (filePath: string) => {
          readPaths.push(filePath);
          const content = files.get(filePath);
          if (content === undefined) throw new AppError(404, "NOT_FOUND", "missing");
          return { path: filePath, content, size: content.length, truncated: false };
        },
        deleteFile: async (filePath: string) => {
          deletedPaths.push(filePath);
          const deleted = files.delete(filePath);
          if (!deleted) throw new AppError(404, "NOT_FOUND", "missing");
          return { path: filePath, deleted: true };
        },
      } as unknown as SandboxClientLike;

      const forget = new ForgetService({
        db: fixture.handle.db,
        memory: fixture.memory,
        goals: fixture.goalsService,
        feed: fixture.feedService,
        ideas: fixture.ideasService,
        routines: { delete: () => {} },
        artifacts: { delete: async () => {} },
        sandboxClient: mockSandbox,
        clock: () => new Date(BASE_TIME),
      });

      const plan = await forget.createPlan({ query: "project nebula", domains: ["system_files"] });
      expect(plan.targets.map((t) => t.id).sort()).toEqual([
        "groups/nebula-core.md",
        "notes/nebula-todo.txt",
        "people/alice-lin.md",
      ]);

      const confirmed = await forget.confirmPlan(plan.id);
      expect(confirmed).toMatchObject({ status: "confirmed", totalDeleted: 3 });
      expect(deletedPaths.sort()).toEqual([
        "groups/nebula-core.md",
        "notes/nebula-todo.txt",
        "people/alice-lin.md",
      ]);
      // Protected & excluded files are untouched
      expect(files.has("SOUL.md")).toBe(true);
      expect(files.has("nested/MEMORY.md")).toBe(true);
      expect(files.has(".hidden.md")).toBe(true);
      expect(files.has(".muse/private.md")).toBe(true);
      expect(files.has("artifacts/nebula-doc.md")).toBe(true);
      expect(files.has("spaces/nebula-space.md")).toBe(true);
      expect(files.has("hooks/nebula-hook.md")).toBe(true);
      expect(files.has("people/bob.md")).toBe(true);

      // Verify 200-file scan cap
      readPaths.length = 0;
      for (let i = 0; i < 230; i += 1) {
        files.set(`bulk/note-${String(i).padStart(3, "0")}.md`, "unrelated content");
      }
      await forget.createPlan({ query: "never-matches-anything", domains: ["system_files"] });
      expect(readPaths.length).toBeLessThanOrEqual(200);
    } finally {
      fixture.close();
    }
  });
});

describe("M4 Security Fixes — Slice D: ApiAccessService & shared schema hardening", () => {
  it("hardens apiAccessFulfillRequestSchema.secret and apiAccessRequestCreateSchema.docsUrl", () => {
    expect(apiAccessFulfillRequestSchema.safeParse({ secret: "   " }).success).toBe(false);
    expect(apiAccessFulfillRequestSchema.safeParse({ secret: "tok\r\nX-Evil: 1" }).success).toBe(false);
    expect(apiAccessFulfillRequestSchema.safeParse({ secret: "tok\nnext" }).success).toBe(false);
    expect(apiAccessFulfillRequestSchema.safeParse({ secret: "tok\0null" }).success).toBe(false);
    expect(apiAccessFulfillRequestSchema.safeParse({ secret: "valid_api_token_123" }).success).toBe(true);

    const emptyDocs = apiAccessRequestCreateSchema.parse({
      serviceName: "GitHub",
      allowedHosts: ["api.github.com"],
      description: "Read issues",
      docsUrl: "",
    });
    expect(emptyDocs.docsUrl).toBeNull();

    const blankDocs = apiAccessRequestCreateSchema.parse({
      serviceName: "GitHub",
      allowedHosts: ["api.github.com"],
      description: "Read issues",
      docsUrl: "   ",
    });
    expect(blankDocs.docsUrl).toBeNull();

    expect(
      apiAccessRequestCreateSchema.safeParse({
        serviceName: "GitHub",
        allowedHosts: ["api.github.com"],
        description: "Read issues",
        docsUrl: "https://:80",
      }).success,
    ).toBe(false);
    expect(
      apiAccessRequestCreateSchema.safeParse({
        serviceName: "GitHub",
        allowedHosts: ["api.github.com"],
        description: "Read issues",
        docsUrl: "https://bad host/docs",
      }).success,
    ).toBe(false);
    expect(
      apiAccessRequestCreateSchema.safeParse({
        serviceName: "GitHub",
        allowedHosts: ["api.github.com"],
        description: "Read issues",
        docsUrl: "ftp://docs.example.com",
      }).success,
    ).toBe(false);
    expect(
      apiAccessRequestCreateSchema.parse({
        serviceName: "GitHub",
        allowedHosts: ["api.github.com"],
        description: "Read issues",
        docsUrl: "https://docs.github.com/en/rest",
      }).docsUrl,
    ).toBe("https://docs.github.com/en/rest");
  });

  it("rejects CR/LF/NUL secrets and single-label wildcards, reconciles externally deleted Stand-in Tokens in checkAccess, and resets quietly", () => {
    const fixture = createApiAccessFixture();
    try {
      for (const badWildcard of ["*.com", "*.ORG.", "*.localhost"]) {
        expect(() =>
          fixture.service.createRequest({
            serviceName: "Too Broad",
            providerKind: "bearer_token",
            allowedHosts: [badWildcard],
            headerName: "Authorization",
            description: "Should fail",
          }),
        ).toThrowError(expect.objectContaining({ status: 400, code: "INVALID_API_ACCESS_HOST" }));
      }

      const req = fixture.service.createRequest({
        serviceName: "GitHub API",
        providerKind: "bearer_token",
        allowedHosts: ["api.github.com"],
        headerName: "Authorization",
        description: "Read repos",
      });

      for (const badSecret of ["   ", "sk_live\r\nX-Injected: yes", "sk_live\nline2", "sk_live\0nul"]) {
        expect(() => fixture.service.fulfill(req.id, { secret: badSecret })).toThrowError(
          expect.objectContaining({ status: 400, code: "VALIDATION_ERROR" }),
        );
      }
      expect(() =>
        fixture.service.fulfill(req.id, { secret: "valid_secret", allowedHosts: ["*.com"] }),
      ).toThrowError(expect.objectContaining({ status: 400, code: "INVALID_API_ACCESS_HOST" }));

      const fulfilled = fixture.service.fulfill(req.id, { secret: "ghp_real_secret_external_revoke" });
      expect(fixture.service.checkAccess(req.id).ready).toBe(true);

      // Externally delete the Stand-in Token via Sentinel
      fixture.standInTokens.delete(fulfilled.standInTokenId);

      const reconciled = fixture.service.checkAccess(req.id);
      expect(reconciled.ready).toBe(false);
      expect(reconciled.standInToken).toBeNull();
      expect(reconciled.request.status).toBe("revoked");
      expect(reconciled.request.standInTokenId).toBeNull();
      expect(reconciled.usageHint).toMatch(/revoked/i);
      expect(fixture.vault.getSecret(req.vaultScope, req.vaultName)).toBeNull();
      expect(fixture.vault.getSecret("api_access_placeholder", req.id)).toBeNull();
      expect(fixture.service.get(req.id).status).toBe("revoked");

      // resetAllQuietly wipes Vault secrets, Stand-in Tokens, and DB rows WITHOUT broadcasting stale revoked events
      const req2 = fixture.service.createRequest({
        serviceName: "Linear API",
        providerKind: "bearer_token",
        allowedHosts: ["api.linear.app"],
        headerName: "Authorization",
        description: "Query Linear",
      });
      const fulfilled2 = fixture.service.fulfill(req2.id, { secret: "lin_real_secret_for_quiet_reset" });
      fixture.events.length = 0;

      fixture.service.resetAllQuietly();

      expect(fixture.service.list()).toHaveLength(0);
      expect(fixture.vault.getSecret(req2.vaultScope, req2.vaultName)).toBeNull();
      expect(fixture.vault.getSecret("api_access_placeholder", req2.id)).toBeNull();
      expect(fixture.standInTokens.get(fulfilled2.standInTokenId)).toBeNull();
      expect(fixture.events).toHaveLength(0);
    } finally {
      fixture.close();
    }
  });
});
