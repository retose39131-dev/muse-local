import { afterEach, describe, expect, it, vi } from "vitest";
import { eq } from "drizzle-orm";
import { Hono } from "hono";
import type {
  ConnectorPermissionsDto,
  GoogleWorkspaceConnectorDto,
  RealtimeServerEvent,
  RoutineCreateRequest,
  RoutineDto,
  RoutinePauseReason,
  RoutineUpdateRequest,
} from "@muse/shared";
import { GoogleApiError } from "../src/connectors/google-api.js";
import {
  ConnectorError,
  type GoogleWorkspaceConnectorService,
} from "../src/connectors/service.js";
import { openDatabase, type DatabaseHandle } from "../src/db/client.js";
import { routines, threads } from "../src/db/schema.js";
import { AppError } from "../src/errors.js";
import {
  formatGoalCheckInInstruction,
  reconcileGoalRoutineOnCreate,
  reconcileGoalRoutineOnUpdate,
  toGoalDto,
  type GoalRow,
} from "../src/goals/goal-routine-sync.js";
import { GoalService, type GoalRoutineSync } from "../src/goals/service.js";
import type { MuseAppEnv } from "../src/http/context.js";
import {
  buildCalendarTimeWindow,
  buildGoogleOAuthRedirectUrl,
  calendarAttendees,
  calendarTimeValue,
  isGoogleDisconnectedError,
  isValidGmailMessageId,
  mapGmailMessageError,
  parseBoundedIntegerQuery,
  parseCalendarAgendaQuery,
  parseGmailInboxLimit,
  toCalendarAgendaEventDto,
  toGmailInboxMessageDto,
} from "../src/http/routes/google-connector-helpers.js";
import { registerGoogleConnectorRoutes } from "../src/http/routes/google-connector-routes.js";
import type { RealtimeHub } from "../src/realtime/hub.js";
import { Vault } from "../src/vault/vault.js";
import { SearchProviderError } from "../src/web/providers.js";
import {
  buildSearchActionPreview,
  isSearchProvider,
  isSearchProviderConfigured,
  maskSearchSecret,
  normalizeSearchUrl,
  parseSearchSettingsUpdate,
} from "../src/web/search-provider-client.js";
import {
  SEARCH_SECRET_SCOPE,
  SearchSettingsService,
} from "../src/web/search-settings.js";
import { CustomProviderStore } from "../src/llm/custom-provider-store.js";
import { ModelRouteStore } from "../src/llm/model-route-store.js";
import {
  assertBuiltinProvider,
  assertResolvedModelRoute,
  fetchModelsForProvider,
  getProviderApiKeyFromVault,
  isKnownProvider,
  resolveProviderEndpoint,
  resolveProviderRuntimeConfig,
  testProviderConnectivity,
  validateModelRouteInput,
} from "../src/llm/provider-runtime.js";
import { DEFAULT_PROVIDER_BASE_URLS } from "../src/llm/remote-models.js";
import { TEST_MASTER_KEY } from "./helpers.js";

function createGoalsDb(): DatabaseHandle {
  const handle = openDatabase({ dbPath: ":memory:" });
  const now = 1_700_000_000_000;
  handle.db
    .insert(threads)
    .values({
      id: "main",
      kind: "main",
      title: "Main",
      createdAt: now,
      updatedAt: now,
    })
    .onConflictDoNothing()
    .run();
  return handle;
}

function createFakeRoutines(handle: DatabaseHandle, nowMs: () => number) {
  const store = new Map<string, RoutineDto>();
  const ops: string[] = [];
  let seq = 0;

  const insertRow = (dto: RoutineDto) => {
    const now = nowMs();
    handle.db
      .insert(routines)
      .values({
        id: dto.id,
        name: dto.name,
        scheduleType: "cron",
        cronExpression: dto.cronExpression,
        runAt: null,
        timezone: null,
        instruction: dto.instruction,
        threadId: dto.threadId,
        enabled: dto.enabled,
        consecutiveFailures: 0,
        failureThreshold: 3,
        pausedReason: dto.pausedReason,
        createdAt: now,
        updatedAt: now,
      })
      .run();
  };

  const sync: GoalRoutineSync = {
    create(input: RoutineCreateRequest): RoutineDto {
      seq += 1;
      const nowIso = new Date(nowMs()).toISOString();
      const dto: RoutineDto = {
        id: `rtn_${seq}`,
        name: input.name,
        scheduleType: "cron",
        cronExpression: input.cronExpression ?? null,
        runAt: null,
        timezone: null,
        instruction: input.instruction,
        threadId: input.threadId ?? "main",
        enabled: input.enabled ?? true,
        consecutiveFailures: 0,
        failureThreshold: 3,
        pausedReason: null,
        lastRunId: null,
        lastRunAt: null,
        lastStatus: null,
        lastError: null,
        nextRunAt: null,
        completedAt: null,
        createdAt: nowIso,
        updatedAt: nowIso,
      };
      store.set(dto.id, dto);
      insertRow(dto);
      ops.push(`create:${dto.id}:${dto.name}`);
      return dto;
    },
    update(id: string, input: RoutineUpdateRequest): RoutineDto {
      const existing = store.get(id);
      if (!existing) throw new Error(`missing routine ${id}`);
      const updated: RoutineDto = {
        ...existing,
        ...(input.name !== undefined ? { name: input.name } : {}),
        ...(input.cronExpression !== undefined
          ? { cronExpression: input.cronExpression }
          : {}),
        ...(input.instruction !== undefined
          ? { instruction: input.instruction }
          : {}),
      };
      store.set(id, updated);
      ops.push(`update:${id}:${JSON.stringify(input)}`);
      return updated;
    },
    get(id: string): RoutineDto | null {
      return store.get(id) ?? null;
    },
    pause(id: string, reason: RoutinePauseReason = "owner"): RoutineDto {
      const existing = store.get(id);
      if (!existing) throw new Error(`missing routine ${id}`);
      const updated: RoutineDto = {
        ...existing,
        enabled: false,
        pausedReason: reason,
      };
      store.set(id, updated);
      ops.push(`pause:${id}:${reason}`);
      return updated;
    },
    enable(id: string): RoutineDto {
      const existing = store.get(id);
      if (!existing) throw new Error(`missing routine ${id}`);
      const updated: RoutineDto = {
        ...existing,
        enabled: true,
        pausedReason: null,
      };
      store.set(id, updated);
      ops.push(`enable:${id}`);
      return updated;
    },
    delete(id: string): void {
      store.delete(id);
      handle.db.delete(routines).where(eq(routines.id, id)).run();
      ops.push(`delete:${id}`);
    },
  };

  const seedCustomRoutine = (id: string, name: string, cronExpression: string) => {
    const nowIso = new Date(nowMs()).toISOString();
    const dto: RoutineDto = {
      id,
      name,
      scheduleType: "cron",
      cronExpression,
      runAt: null,
      timezone: null,
      instruction: "Custom check-in",
      threadId: "main",
      enabled: false,
      consecutiveFailures: 0,
      failureThreshold: 3,
      pausedReason: "owner",
      lastRunId: null,
      lastRunAt: null,
      lastStatus: null,
      lastError: null,
      nextRunAt: null,
      completedAt: null,
      createdAt: nowIso,
      updatedAt: nowIso,
    };
    store.set(id, dto);
    insertRow(dto);
    return dto;
  };

  return { sync, store, ops, seedCustomRoutine };
}

describe("Ticket 03 v18 GoalService and Routine sync decomposition", () => {
  it("formats check-in instructions and normalizes Goal DTO fields", () => {
    expect(formatGoalCheckInInstruction("Ship v18", null)).toBe(
      "追踪目标「Ship v18」的进展并汇总最新情况，必要时用 publish_feed_post 发布动态。",
    );
    expect(formatGoalCheckInInstruction("Ship v18", "  keep tests green  ")).toBe(
      "追踪目标「Ship v18」的进展并汇总最新情况，必要时用 publish_feed_post 发布动态。补充说明：keep tests green",
    );

    const row: GoalRow = {
      id: "goal_1",
      title: "Learn Rust",
      description: null,
      kind: "unexpected-kind",
      category: "unexpected-category",
      status: "unexpected-status",
      checkInCron: "0 9 * * *",
      routineId: null,
      progress: null as unknown as number,
      lastCheckInAt: null,
      createdAt: 1_700_000_000_000,
      updatedAt: 1_700_000_005_000,
    };
    expect(toGoalDto(row)).toEqual({
      id: "goal_1",
      title: "Learn Rust",
      description: null,
      kind: "goal",
      category: "other",
      status: "active",
      checkInCron: "0 9 * * *",
      routineId: null,
      progress: 0,
      lastCheckInAt: null,
      createdAt: new Date(1_700_000_000_000).toISOString(),
      updatedAt: new Date(1_700_000_005_000).toISOString(),
    });
  });

  it("syncs managed and custom Routines, supports explicit unlink, fallback delete, and terminal check-ins", () => {
    const handle = createGoalsDb();
    let clockMs = 1_700_000_000_000;
    const fakeRoutines = createFakeRoutines(handle, () => clockMs);
    const events: RealtimeServerEvent[] = [];
    const realtime = {
      broadcast: (event: RealtimeServerEvent) => {
        events.push(event);
      },
    } as unknown as RealtimeHub;

    const service = new GoalService({
      db: handle.db,
      realtime,
      clock: () => new Date(clockMs),
      routines: fakeRoutines.sync,
    });

    try {
      expect(() =>
        service.create({ title: "Broken", routineId: "missing_rtn" }),
      ).toThrowError(AppError);
      try {
        service.create({ title: "Broken", routineId: "missing_rtn" });
      } catch (error) {
        expect((error as AppError).status).toBe(400);
        expect((error as AppError).code).toBe("VALIDATION_ERROR");
      }

      const created = service.create({
        title: "Read weekly digest",
        description: "Focus on systems notes",
        checkInCron: "0 9 * * 1",
      });
      expect(created.routineId).toBe("rtn_1");
      expect(events.map((e) => e.type)).toEqual(["goal.created", "goal.updated"]);
      expect(fakeRoutines.store.get("rtn_1")?.name).toBe("追踪：Read weekly digest");

      // Updating managed routine updates name, instruction, cron, and re-enables if paused.
      fakeRoutines.sync.pause("rtn_1", "owner");
      clockMs += 1_000;
      const renamed = service.update(created.id, {
        title: "Read systems digest",
        description: "Include benchmarks",
        checkInCron: "0 10 * * 1",
      });
      expect(renamed.routineId).toBe("rtn_1");
      expect(fakeRoutines.store.get("rtn_1")).toMatchObject({
        name: "追踪：Read systems digest",
        cronExpression: "0 10 * * 1",
        enabled: true,
      });
      expect(fakeRoutines.store.get("rtn_1")?.instruction).toContain(
        "Include benchmarks",
      );

      // Explicit unlink pauses old routine and does not recreate one while cron remains.
      const unlinked = service.update(created.id, { routineId: null });
      expect(unlinked.routineId).toBeNull();
      expect(fakeRoutines.store.get("rtn_1")?.enabled).toBe(false);

      // Linking a custom-named routine updates cron and re-enables without overwriting custom name/instruction.
      fakeRoutines.seedCustomRoutine("rtn_custom", "Morning review", "0 8 * * *");
      const linkedCustom = service.update(created.id, {
        routineId: "rtn_custom",
        title: "Updated title",
        checkInCron: "30 8 * * *",
      });
      expect(linkedCustom.routineId).toBe("rtn_custom");
      expect(fakeRoutines.store.get("rtn_custom")).toMatchObject({
        name: "Morning review",
        instruction: "Custom check-in",
        cronExpression: "30 8 * * *",
        enabled: true,
      });

      // Clearing checkInCron pauses the linked routine.
      service.update(created.id, { checkInCron: null });
      expect(fakeRoutines.store.get("rtn_custom")?.enabled).toBe(false);

      // Re-enable via cron + handleRoutineTerminal stamps lastCheckInAt, preserves real progress, and logs a dated routine entry.
      service.update(created.id, { checkInCron: "30 8 * * *" });
      service.handleRoutineTerminal({ routineId: "rtn_custom", status: "failed" });
      expect(service.get(created.id).progress).toBe(0);
      clockMs += 5_000;
      service.handleRoutineTerminal({ routineId: "rtn_custom", status: "completed" });
      expect(service.get(created.id)).toMatchObject({
        progress: 0,
        lastCheckInAt: new Date(clockMs).toISOString(),
      });
      service.update(created.id, { progress: 64 });
      clockMs += 5_000;
      service.handleRoutineTerminal({ routineId: "rtn_custom", status: "completed" });
      expect(service.get(created.id)).toMatchObject({
        progress: 64,
        lastCheckInAt: new Date(clockMs).toISOString(),
      });
      const routineEntries = handle.sqlite
        .prepare(
          "SELECT entry_date, note, source, delta_percent, progress_percent FROM goal_progress_entries WHERE goal_id = ? ORDER BY created_at ASC",
        )
        .all(created.id);
      expect(routineEntries).toEqual([
        {
          entry_date: new Date(clockMs - 5_000).toISOString().slice(0, 10),
          note: "定时签到任务已完成",
          source: "routine",
          delta_percent: null,
          progress_percent: null,
        },
        {
          entry_date: new Date(clockMs).toISOString().slice(0, 10),
          note: "定时签到任务已完成",
          source: "routine",
          delta_percent: null,
          progress_percent: null,
        },
      ]);

      // Pausing goal pauses linked routine.
      service.update(created.id, { status: "paused" });
      expect(fakeRoutines.store.get("rtn_custom")?.enabled).toBe(false);

      // Delete falls back to removing the SQLite row if routines.delete throws.
      const deleteSpy = vi
        .spyOn(fakeRoutines.sync, "delete")
        .mockImplementationOnce(() => {
          throw new Error("routine delete failed");
        });
      service.delete(created.id);
      expect(deleteSpy).toHaveBeenCalledWith("rtn_custom");
      const remainingRoutine = handle.db
        .select()
        .from(routines)
        .where(eq(routines.id, "rtn_custom"))
        .get();
      expect(remainingRoutine).toBeUndefined();
      expect(events.at(-1)).toEqual({ type: "goal.deleted", goalId: created.id });

      // Direct leaf reconciliation smoke checks.
      expect(
        reconcileGoalRoutineOnCreate(fakeRoutines.sync, {
          title: "Paused goal",
          description: null,
          status: "paused",
          checkInCron: "0 9 * * *",
          routineId: null,
        }),
      ).toBeNull();
      expect(
        reconcileGoalRoutineOnUpdate(fakeRoutines.sync, {
          title: "Unlinked",
          description: null,
          status: "active",
          checkInCron: "0 9 * * *",
          previousRoutineId: "rtn_1",
          nextRoutineId: null,
          explicitUnlink: true,
        }),
      ).toBeNull();
    } finally {
      handle.close();
    }
  });
});

describe("Ticket 03 v18 Google connector routes and helpers decomposition", () => {
  const defaultPermissions: ConnectorPermissionsDto = {
    gmail: { read: "allow", write: "ask" },
    calendar: { read: "allow", write: "ask" },
  };

  function makeConnectorStatus(
    overrides: Partial<GoogleWorkspaceConnectorDto> = {},
  ): GoogleWorkspaceConnectorDto {
    return {
      id: "google",
      name: "Google Workspace",
      configured: true,
      connected: true,
      needsReauth: false,
      status: "connected",
      clientIdMasked: "••••1234",
      redirectUri: "http://localhost/api/connectors/google/callback",
      accountEmail: "owner@example.com",
      scopes: [],
      connectedAt: null,
      accessTokenExpiresAt: null,
      lastRefreshAt: null,
      lastError: null,
      ...overrides,
    };
  }

  it("validates query bounds, normalizes attendees/times, maps errors, and builds redirect URLs", () => {
    expect(isValidGmailMessageId("msg_123-ABC")).toBe(true);
    expect(isValidGmailMessageId("")).toBe(false);
    expect(isValidGmailMessageId("a".repeat(257))).toBe(false);
    expect(isValidGmailMessageId("bad/id")).toBe(false);
    expect(isValidGmailMessageId("bad id")).toBe(false);

    expect(parseBoundedIntegerQuery(undefined, 7, 1, 30)).toBe(7);
    expect(parseBoundedIntegerQuery("14", 7, 1, 30)).toBe(14);
    expect(parseBoundedIntegerQuery("0", 7, 1, 30)).toBeNull();
    expect(parseBoundedIntegerQuery("31", 7, 1, 30)).toBeNull();
    expect(parseBoundedIntegerQuery("3.5", 7, 1, 30)).toBeNull();
    expect(parseBoundedIntegerQuery("abc", 7, 1, 30)).toBeNull();

    expect(parseGmailInboxLimit("99")).toBe(20);
    expect(parseGmailInboxLimit("abc")).toBe(10);
    expect(parseGmailInboxLimit("5")).toBe(5);
    expect(parseCalendarAgendaQuery("10", "5")).toEqual({
      ok: true,
      days: 10,
      limit: 5,
    });
    expect(parseCalendarAgendaQuery("31", "5")).toEqual({
      ok: false,
      message: "days must be an integer between 1 and 30",
    });
    expect(parseCalendarAgendaQuery("7", "51")).toEqual({
      ok: false,
      message: "limit must be an integer between 1 and 50",
    });

    expect(buildCalendarTimeWindow(Date.UTC(2026, 0, 1), 2)).toEqual({
      timeMin: "2026-01-01T00:00:00.000Z",
      timeMax: "2026-01-03T00:00:00.000Z",
    });

    expect(calendarTimeValue({ dateTime: "2026-01-01T10:00:00Z" })).toBe(
      "2026-01-01T10:00:00Z",
    );
    expect(calendarTimeValue({ date: "2026-01-01" })).toBe("2026-01-01");
    expect(calendarTimeValue(null)).toBeNull();
    expect(
      calendarAttendees([
        "  alice@example.com  ",
        "",
        { email: "bob@example.com", displayName: "Bob" },
        { displayName: "Carol" },
        { email: "   " },
        null,
      ]),
    ).toEqual(["alice@example.com", "bob@example.com", "Carol"]);

    expect(
      toGmailInboxMessageDto({
        id: "m1",
        threadId: "t1",
        from: "sender@example.com",
        subject: "Hi",
        snippet: "Body",
        date: "2026-01-01",
        labelIds: [],
      }),
    ).toEqual({
      id: "m1",
      threadId: "t1",
      sender: "sender@example.com",
      subject: "Hi",
      snippet: "Body",
      date: "2026-01-01",
    });

    expect(
      toCalendarAgendaEventDto(
        {
          id: "e1",
          summary: "raw",
          description: "raw",
          location: "raw",
          start: { date: "2026-01-01" },
          end: { date: "2026-01-02" },
          htmlLink: "https://calendar.example/e1",
          status: "confirmed",
          attendees: [{ email: "a@example.com" }],
        },
        {
          summary: "Clean",
          description: "[redacted]",
          location: "Room 1",
        },
        {
          otpCodes: 1,
          resetLinks: 0,
          magicLinks: 0,
          total: 1,
          categories: ["one_time_code"],
          notice: "Redacted 1 verification code",
        },
      ),
    ).toMatchObject({
      id: "e1",
      summary: "Clean",
      description: "[redacted]",
      start: "2026-01-01",
      end: "2026-01-02",
      attendees: ["a@example.com"],
      redacted: true,
      redactionNotice: "Redacted 1 verification code",
    });

    expect(
      isGoogleDisconnectedError(new ConnectorError("GOOGLE_NOT_CONNECTED", "no")),
    ).toBe(true);
    expect(
      isGoogleDisconnectedError(new ConnectorError("GOOGLE_REAUTH_REQUIRED", "no")),
    ).toBe(true);
    expect(isGoogleDisconnectedError(new Error("boom"))).toBe(false);

    expect(
      mapGmailMessageError(new ConnectorError("GOOGLE_REAUTH_REQUIRED", "reauth")),
    ).toEqual({
      status: 409,
      code: "GOOGLE_REAUTH_REQUIRED",
      message: "reauth",
    });
    expect(
      mapGmailMessageError(new ConnectorError("GOOGLE_NOT_CONNECTED", "gone")),
    ).toEqual({
      status: 404,
      code: "GOOGLE_NOT_CONNECTED",
      message: "gone",
    });
    expect(
      mapGmailMessageError(new ConnectorError("GOOGLE_UPSTREAM", "bad")),
    ).toEqual({
      status: 502,
      code: "GOOGLE_UPSTREAM",
      message: "bad",
    });
    expect(mapGmailMessageError(new GoogleApiError(404, "not found"))).toEqual({
      status: 404,
      code: "GMAIL_MESSAGE_NOT_FOUND",
      message: "Gmail message was not found",
    });
    expect(mapGmailMessageError(new Error("network down"))).toEqual({
      status: 502,
      code: "GMAIL_MESSAGE_FAILED",
      message: "network down",
    });

    expect(
      buildGoogleOAuthRedirectUrl("http://127.0.0.1:4310", { ok: true }),
    ).toBe("http://127.0.0.1:4310/?view=connectors&google=connected");
    expect(
      buildGoogleOAuthRedirectUrl("http://127.0.0.1:4310", {
        ok: false,
        message: "access denied",
      }),
    ).toBe(
      "http://127.0.0.1:4310/?view=connectors&google=error&message=access%20denied",
    );
  });

  it("enforces calendar/Gmail query bounds, sanitization, error status mapping, and OAuth redirects via HTTP routes", async () => {
    let status = makeConnectorStatus();
    const listInboxCalls: Array<{ query: string; maxResults: number }> = [];
    let listCalendarImpl = async () => [
      {
        id: "evt_1",
        summary: "Login sync",
        description: "Your verification code is 482913",
        location: "Room A",
        start: { dateTime: "2026-01-01T09:00:00Z" },
        end: { dateTime: "2026-01-01T10:00:00Z" },
        htmlLink: "https://calendar.example/evt_1",
        status: "confirmed",
        attendees: [{ email: "team@example.com" }],
      },
    ];
    let getMessageImpl = async (id: string) => ({
      id,
      threadId: "thr_1",
      from: "sec@example.com",
      to: "owner@example.com",
      cc: null,
      subject: "Code",
      snippet: "redacted snippet",
      body: "redacted body",
      date: "2026-01-01",
      labelIds: ["INBOX"],
      redactions: {
        otpCodes: 1,
        resetLinks: 0,
        magicLinks: 0,
        total: 1,
        categories: ["one_time_code"],
        notice: "1 verification code redacted",
      },
    });
    let completeAuthImpl = async () => {};

    const connectors = {
      getStatus: () => status,
      getPermissions: () => defaultPermissions,
      listGmailMessages: async (input: { query: string; maxResults: number }) => {
        listInboxCalls.push(input);
        return [];
      },
      listCalendarEvents: () => listCalendarImpl(),
      getGmailMessage: (id: string) => getMessageImpl(id),
      completeAuthorization: () => completeAuthImpl(),
    } as unknown as GoogleWorkspaceConnectorService;

    const app = new Hono<MuseAppEnv>();
    registerGoogleConnectorRoutes(app, {
      connectors,
      clock: () => new Date(Date.UTC(2026, 0, 1)),
    });

    // Calendar query validation
    expect(
      (await app.request("/api/connectors/calendar/events?days=99")).status,
    ).toBe(400);
    expect(
      (await app.request("/api/connectors/calendar/events?limit=0")).status,
    ).toBe(400);

    // Calendar redaction & normalization
    const calRes = await app.request(
      "/api/connectors/calendar/events?days=3&limit=5",
    );
    expect(calRes.status).toBe(200);
    const calBody = await calRes.json();
    expect(calBody.connected).toBe(true);
    expect(calBody.events[0].description).not.toContain("482913");
    expect(calBody.events[0].redacted).toBe(true);
    expect(calBody.events[0].redactionNotice).toBeTruthy();
    expect(calBody.events[0].attendees).toEqual(["team@example.com"]);

    // Calendar disconnected error collapses to connected: false
    listCalendarImpl = async () => {
      throw new ConnectorError("GOOGLE_NOT_CONNECTED", "disconnected");
    };
    const calDisc = await app.request("/api/connectors/calendar/events");
    expect(calDisc.status).toBe(200);
    expect(await calDisc.json()).toEqual({
      connected: false,
      accountEmail: "owner@example.com",
      events: [],
    });

    // Gmail inbox clamps limit
    await app.request("/api/connectors/gmail/inbox?limit=99");
    await app.request("/api/connectors/gmail/inbox?limit=abc");
    expect(listInboxCalls).toEqual([
      { query: "in:inbox", maxResults: 20 },
      { query: "in:inbox", maxResults: 10 },
    ]);

    // Gmail message detail guards and sanitization
    expect(
      (await app.request("/api/connectors/gmail/messages/bad%20id")).status,
    ).toBe(400);
    const detailRes = await app.request("/api/connectors/gmail/messages/msg_1");
    expect(detailRes.status).toBe(200);
    expect((await detailRes.json()).message).toMatchObject({
      id: "msg_1",
      redacted: true,
      redactionNotice: "1 verification code redacted",
    });

    getMessageImpl = async () => {
      throw new GoogleApiError(404, "missing");
    };
    expect(
      (await app.request("/api/connectors/gmail/messages/msg_404")).status,
    ).toBe(404);

    status = makeConnectorStatus({ needsReauth: true, lastError: "Token expired" });
    const reauthRes = await app.request("/api/connectors/gmail/messages/msg_1");
    expect(reauthRes.status).toBe(409);

    // OAuth callback redirects
    const okCb = await app.request(
      "http://localhost/api/connectors/google/callback?code=abc&state=s1",
      { redirect: "manual" },
    );
    expect(okCb.status).toBe(302);
    expect(okCb.headers.get("location")).toBe(
      "http://localhost/?view=connectors&google=connected",
    );

    completeAuthImpl = async () => {
      throw new Error("bad state");
    };
    const errCb = await app.request(
      "http://localhost/api/connectors/google/callback?error=denied",
      { redirect: "manual" },
    );
    expect(errCb.status).toBe(302);
    expect(errCb.headers.get("location")).toBe(
      "http://localhost/?view=connectors&google=error&message=bad%20state",
    );
  });
});

describe("Ticket 03 v18 SearchSettingsService and provider client decomposition", () => {
  it("validates settings updates, preserves sibling Vault keys, executes search, previews actions, and probes health", async () => {
    const handle = openDatabase({ dbPath: ":memory:" });
    const clock = () => new Date(Date.parse("2026-12-29T00:00:00.000Z"));
    const vault = new Vault(handle.db, TEST_MASTER_KEY, { clock });
    const seenUrls: string[] = [];
    let fetchHandler: typeof fetch = async (input) => {
      const url = typeof input === "string" ? input : input.toString();
      seenUrls.push(url);
      return new Response(
        JSON.stringify({
          results: [
            { title: "Muse Local", url: "https://example.com/muse", content: "hi" },
          ],
        }),
        { status: 200, headers: { "content-type": "application/json" } },
      );
    };
    const service = new SearchSettingsService({
      db: handle.db,
      vault,
      clock,
      fetchImpl: (input, init) => fetchHandler(input, init),
    });

    try {
      // Helper contract checks
      expect(isSearchProvider("tavily")).toBe(true);
      expect(isSearchProvider("unknown")).toBe(false);
      expect(maskSearchSecret(null)).toBeNull();
      expect(maskSearchSecret("tvly-secret-9876")).toBe("••••••••9876");
      expect(normalizeSearchUrl("  https://searx.local///  ")).toBe(
        "https://searx.local",
      );
      expect(normalizeSearchUrl("   ")).toBeNull();
      expect(
        isSearchProviderConfigured({
          provider: "duckduckgo",
          searxngUrl: null,
          apiKey: null,
        }),
      ).toBe(true);
      expect(
        isSearchProviderConfigured({
          provider: "searxng",
          searxngUrl: null,
          apiKey: null,
        }),
      ).toBe(false);
      expect(
        parseSearchSettingsUpdate(
          { provider: "tavily", tavilyApiKey: "tvly-1", braveApiKey: null },
          undefined,
        ),
      ).toEqual({
        provider: "tavily",
        searxngUrl: null,
        keyMutations: [
          ["tavily", "tvly-1"],
          ["brave", null],
        ],
      });
      expect(() =>
        parseSearchSettingsUpdate(
          { provider: "searxng", searxngUrl: "ftp://bad.local" },
          undefined,
        ),
      ).toThrowError(AppError);
      expect(() =>
        parseSearchSettingsUpdate({ provider: "searxng" }, undefined),
      ).toThrowError(AppError);
      expect(() =>
        parseSearchSettingsUpdate(
          { provider: "duckduckgo", apiKey: "abc" },
          undefined,
        ),
      ).toThrowError(AppError);
      expect(() =>
        parseSearchSettingsUpdate(
          { provider: "tavily", apiKey: "one", tavilyApiKey: "two" },
          undefined,
        ),
      ).toThrowError(AppError);
      expect(() =>
        parseSearchSettingsUpdate(
          { provider: "tavily", tavilyApiKey: "   " },
          undefined,
        ),
      ).toThrowError(AppError);

      // Vault key preservation across updates and explicit null deletion
      service.update({
        provider: "tavily",
        tavilyApiKey: "tvly-key-1111",
        braveApiKey: "brave-key-2222",
      });
      const afterSwitch = service.update({ provider: "duckduckgo" });
      expect(afterSwitch.keys).toEqual({
        tavily: { configured: true, apiKeyMasked: "••••••••1111" },
        brave: { configured: true, apiKeyMasked: "••••••••2222" },
      });
      const afterDeleteTavily = service.update({ tavilyApiKey: null });
      expect(afterDeleteTavily.keys).toEqual({
        tavily: { configured: false, apiKeyMasked: null },
        brave: { configured: true, apiKeyMasked: "••••••••2222" },
      });
      expect(vault.getSecret(SEARCH_SECRET_SCOPE, "tavily")).toBeNull();
      expect(vault.getSecret(SEARCH_SECRET_SCOPE, "brave")).toBe("brave-key-2222");

      // Search execution & validation
      await expect(service.search("   ")).rejects.toThrowError(
        SearchProviderError,
      );
      await expect(
        service.search("muse", { provider: "tavily" }),
      ).rejects.toThrowError(SearchProviderError);

      service.update({ provider: "tavily", tavilyApiKey: "tvly-live-3333" });
      const searchResult = await service.search("muse local", { maxResults: 99 });
      expect(searchResult.provider).toBe("tavily");
      expect(searchResult.results).toHaveLength(1);
      expect(seenUrls.length).toBe(1);

      // Preview action metadata for Sentinel evaluation
      expect(service.previewAction("hello world")).toMatchObject({
        host: "api.tavily.com",
        method: "POST",
        path: "/search",
      });
      expect(
        buildSearchActionPreview({
          provider: "duckduckgo",
          searxngUrl: null,
          query: "test",
        }),
      ).toMatchObject({
        host: "html.duckduckgo.com",
      });

      // Health probe success, unconfigured AppError, and upstream error handling
      await expect(
        service.test({ provider: "searxng" }),
      ).rejects.toThrowError(AppError);
      const okProbe = await service.test({ provider: "tavily", query: "Muse" });
      expect(okProbe.ok).toBe(true);
      expect(okProbe.resultCount).toBe(1);

      fetchHandler = async () => new Response("rate limited", { status: 429 });
      const failProbe = await service.test({ provider: "tavily" });
      expect(failProbe.ok).toBe(false);
      expect(failProbe.resultCount).toBe(0);
      expect(failProbe.detail).toContain("429");
    } finally {
      handle.close();
    }
  });
});

describe("Ticket 03 v18 ModelRouteStore and provider runtime decomposition", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("persists routes, validates aliases/errors, resolves endpoints, fetches models, and probes connectivity", async () => {
    const handle = openDatabase({ dbPath: ":memory:" });
    const clock = () => new Date(Date.parse("2026-12-29T00:00:00.000Z"));
    const vault = new Vault(handle.db, TEST_MASTER_KEY, { clock });
    const customProviders = new CustomProviderStore({
      db: handle.db,
      vault,
      clock,
    });
    const store = new ModelRouteStore({
      db: handle.db,
      vault,
      clock,
      customProviders,
    });

    try {
      // Pure helper validation checks
      expect(assertBuiltinProvider("anthropic")).toBe("anthropic");
      expect(() => assertBuiltinProvider("nonexistent")).toThrowError(AppError);
      expect(isKnownProvider(customProviders, "openai")).toBe(true);
      expect(isKnownProvider(customProviders, "missing")).toBe(false);
      expect(() => getProviderApiKeyFromVault(vault, "anthropic")).toThrowError(
        AppError,
      );
      expect(() =>
        validateModelRouteInput({
          roleRaw: "unknown_role",
          providerRaw: "anthropic",
          model: "claude",
          providerExists: () => true,
          hasProviderKey: () => true,
        }),
      ).toThrowError(AppError);
      expect(() =>
        validateModelRouteInput({
          roleRaw: "reasoning",
          providerRaw: "anthropic",
          model: "   ",
          providerExists: () => true,
          hasProviderKey: () => true,
        }),
      ).toThrowError(AppError);
      expect(() =>
        assertResolvedModelRoute({
          role: "reasoning",
          route: {
            role: "reasoning",
            provider: null,
            model: null,
            configured: false,
          },
          providerExists: () => false,
          hasProviderKey: () => false,
        }),
      ).toThrowError(AppError);

      // Unknown builtin provider rejected
      expect(() => store.setProviderKey("custom_nope", "sk-123")).toThrowError(
        AppError,
      );

      // Storing builtin key seeds default routes; memory_extract alias maps to memory
      store.setProviderKey("anthropic", "sk-ant-test");
      expect(store.hasProviderKey("anthropic")).toBe(true);
      expect(store.resolveRoute("reasoning").provider).toBe("anthropic");
      expect(store.setRoute("memory_extract", "anthropic", "claude-haiku")).toEqual(
        {
          role: "memory",
          provider: "anthropic",
          model: "claude-haiku",
          configured: true,
        },
      );

      // Runtime config & endpoint resolution for builtin and custom providers
      const deps = { vault, customProviders };
      expect(resolveProviderRuntimeConfig(deps, "anthropic")).toEqual({
        id: "anthropic",
        kind: "builtin",
        protocol: "anthropic",
        baseUrl: null,
        headers: {},
        apiKey: "sk-ant-test",
      });
      expect(resolveProviderEndpoint(deps, "anthropic")).toMatchObject({
        provider: "anthropic",
        baseUrl: DEFAULT_PROVIDER_BASE_URLS.anthropic,
        apiKey: "sk-ant-test",
      });

      const custom = customProviders.create({
        name: "Local Proxy",
        protocol: "openai-compatible",
        baseUrl: "https://llm.local/v1/",
        apiKey: "sk-custom-key",
        headers: { "x-team": "alpha" },
      });
      expect(store.getProviderRuntimeConfig(custom.id)).toEqual({
        id: custom.id,
        kind: "custom",
        protocol: "openai-compatible",
        baseUrl: "https://llm.local/v1",
        headers: { "x-team": "alpha" },
        apiKey: "sk-custom-key",
      });

      // Mocked fetch for builtin Anthropic model listing
      const fetchSpy = vi
        .spyOn(globalThis, "fetch")
        .mockImplementationOnce(async (input, init) => {
          const url = typeof input === "string" ? input : input.toString();
          const headers = new Headers(init?.headers);
          expect(url).toBe(`${DEFAULT_PROVIDER_BASE_URLS.anthropic}/models`);
          expect(headers.get("x-api-key")).toBe("sk-ant-test");
          expect(headers.get("anthropic-version")).toBe("2023-06-01");
          return new Response(
            JSON.stringify({
              data: [
                { id: "claude-3-7-sonnet" },
                { id: "claude-3-7-sonnet" },
                { id: "models/claude-3-5-haiku" },
              ],
            }),
            { status: 200, headers: { "content-type": "application/json" } },
          );
        })
        .mockImplementationOnce(async (input, init) => {
          const url = typeof input === "string" ? input : input.toString();
          const headers = new Headers(init?.headers);
          expect(url).toBe("https://llm.local/v1/models");
          expect(headers.get("authorization")).toBe("Bearer sk-custom-key");
          expect(headers.get("x-team")).toBe("alpha");
          return new Response(
            JSON.stringify({ models: [{ name: "local-gpt" }] }),
            { status: 200, headers: { "content-type": "application/json" } },
          );
        })
        .mockImplementationOnce(
          async () => new Response("upstream error", { status: 500 }),
        )
        .mockImplementationOnce(
          async () => new Response("upstream down", { status: 500 }),
        );

      expect(await store.fetchProviderModels("anthropic")).toEqual({
        provider: "anthropic",
        models: ["claude-3-7-sonnet", "claude-3-5-haiku"],
      });
      expect(await fetchModelsForProvider(deps, custom.id)).toEqual({
        provider: custom.id,
        models: ["local-gpt"],
      });

      await expect(store.fetchProviderModels("unknown")).rejects.toThrowError(
        AppError,
      );
      await expect(store.fetchProviderModels("anthropic")).rejects.toMatchObject(
        {
          status: 502,
          code: "MODELS_FETCH_FAILED",
        },
      );
      const probe = await testProviderConnectivity(deps, custom.id);
      expect(probe).toMatchObject({
        provider: custom.id,
        ok: false,
      });
      expect(probe.detail).toContain("500");
      expect(fetchSpy).toHaveBeenCalledTimes(4);

      // Deleting builtin key clears Vault and marks route unconfigured
      store.deleteProviderKey("anthropic");
      expect(store.hasProviderKey("anthropic")).toBe(false);
      expect(() => store.resolveRoute("reasoning")).toThrowError(AppError);
    } finally {
      handle.close();
    }
  });
});
