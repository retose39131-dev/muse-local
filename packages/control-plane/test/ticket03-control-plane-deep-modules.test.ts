import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  MAIN_THREAD_ID,
  type BrowserStateDto,
  type ActivityDto,
  type ArtifactDto,
  type ChatMessageDto,
  type RunDto,
  type RunStatus,
} from "@muse/shared";
import { eq } from "drizzle-orm";
import { z } from "zod";
import { AgentToolRegistry } from "../src/agent/tools.js";
import { createControlPlane } from "../src/app.js";
import { AuthService } from "../src/auth/service.js";
import { ApprovalCoordinator } from "../src/chat/approval-coordinator.js";
import { RunStepLedger } from "../src/chat/run-step-ledger.js";
import { TakeoverController } from "../src/chat/takeover-controller.js";
import { ThreadStore } from "../src/chat/thread-store.js";
import { openDatabase, type DatabaseHandle } from "../src/db/client.js";
import { messages, runSteps, runSubagents, runs } from "../src/db/schema.js";
import type { RunRow } from "../src/chat/run-model.js";
import { resolveRunKind } from "../src/chat/run-model.js";
import { RunDetailProjector } from "../src/chat/run-detail-projector.js";
import { RealtimeHub } from "../src/realtime/hub.js";
import { SentinelService } from "../src/sentinel/service.js";
import { UsageService } from "../src/usage/service.js";
import {
  createTempDir,
  readJson,
  sessionCookieFrom,
  startHttpServer,
  TEST_MASTER_KEY,
  TEST_OWNER_PASSWORD,
} from "./helpers.js";
import { ScriptedLlmGateway } from "./scripted-gateway.js";

interface StoreFixture {
  handle: DatabaseHandle;
  nowMs: () => number;
  advance: (ms: number) => void;
  clock: () => Date;
  realtime: RealtimeHub;
  store: ThreadStore;
}

function createStoreFixture(): StoreFixture {
  let now = 1_767_225_600_000;
  const clock = () => new Date(now);
  const handle = openDatabase({ dbPath: ":memory:" });
  const auth = new AuthService(handle.db, { clock });
  const realtime = new RealtimeHub(auth);
  const store = new ThreadStore({
    db: handle.db,
    clock,
    realtime,
  });
  return {
    handle,
    nowMs: () => now,
    advance: (ms) => {
      now += ms;
    },
    clock,
    realtime,
    store,
  };
}

interface TakeoverFixture {
  handle: DatabaseHandle;
  nowMs: () => number;
  clock: () => Date;
  realtime: RealtimeHub;
  threadStore: ThreadStore;
  runSteps: RunStepLedger;
  controller: TakeoverController;
  browser: {
    available: boolean;
    state: BrowserStateDto;
    locked: boolean;
    noteTakeover: (threadId: string | null, runId: string | null) => void;
    clearTakeover: () => void;
    releaseCalls: number;
  };
  scheduledRuns: string[];
  emittedRuns: string[];
  insertedToolMessages: Array<{ threadId: string; runId: string; toolName: string }>;
}

function createTakeoverFixture(): TakeoverFixture {
  let now = 1_767_225_600_000;
  const clock = () => new Date(now);
  const handle = openDatabase({ dbPath: ":memory:" });
  const auth = new AuthService(handle.db, { clock });
  const realtime = new RealtimeHub(auth);
  const threadStore = new ThreadStore({ db: handle.db, clock, realtime });
  threadStore.ensureMainThread();
  const getRunRow = (runId: string): RunRow | undefined =>
    handle.db.select().from(runs).where(eq(runs.id, runId)).get();
  const runSteps = new RunStepLedger({ db: handle.db, realtime, getRunRow });
  const browserState: BrowserStateDto = {
    available: true,
    availability: "ready",
    activeRunId: null,
    activeThreadId: null,
    url: "https://example.com",
    title: "Example",
    takeoverLocked: false,
    takeoverThreadId: null,
    takeoverRunId: null,
    tabs: [],
    vncPath: "/api/sandbox/browser/vnc",
  };
  const browser = {
    available: true,
    state: browserState,
    locked: false,
    noteTakeover: (_threadId: string | null, _runId: string | null) => undefined,
    clearTakeover: () => undefined,
    releaseCalls: 0,
  };
  const scheduledRuns: string[] = [];
  const emittedRuns: string[] = [];
  const insertedToolMessages: Array<{
    threadId: string;
    runId: string;
    toolName: string;
  }> = [];
  const toRunDto = (row: RunRow): RunDto => ({
    id: row.id,
    threadId: row.threadId,
    title: row.title,
    activitySummary: null,
    statusPhrase: row.statusPhrase,
    summary: row.summary,
    status: row.status as RunStatus,
    triggerMessageId: row.triggerMessageId,
    routineId: row.routineId,
    runKind: "chat",
    error: row.error,
    inputTokens: row.inputTokens,
    outputTokens: row.outputTokens,
    createdAt: new Date(row.createdAt).toISOString(),
    startedAt: row.startedAt !== null ? new Date(row.startedAt).toISOString() : null,
    completedAt:
      row.completedAt !== null ? new Date(row.completedAt).toISOString() : null,
    steps: [],
  });
  const fakeBrowserSession = {
    hasBrowser: () => browser.available,
    getState: async () => browser.state,
    broadcastState: async () => browser.state,
    noteTakeover: (threadId: string | null, runId: string | null) =>
      browser.noteTakeover(threadId, runId),
    clearTakeover: () => browser.clearTakeover(),
    lockTakeover: async () => {
      browser.locked = true;
      return { locked: true, state: browser.state };
    },
    releaseTakeover: async () => {
      browser.locked = false;
      browser.releaseCalls += 1;
      return {
        locked: false,
        page: {
          url: "https://example.com/after-takeover",
          title: "After Takeover",
          text: "Owner continued here",
        },
        state: browser.state,
      };
    },
  };
  const controller = new TakeoverController({
    db: handle.db,
    clock,
    realtime,
    browserSession: fakeBrowserSession as never,
    getRunRow,
    getRunDto: (runId) => {
      const row = getRunRow(runId);
      if (!row) throw new Error(`Run ${runId} missing`);
      return toRunDto(row);
    },
    getActiveRunRow: (threadId) =>
      handle.db
        .select()
        .from(runs)
        .where(eq(runs.threadId, threadId))
        .orderBy(runs.createdAt)
        .all()
        .reverse()
        .find((row) => row.status !== "completed"),
    getThreadRow: (threadId) => threadStore.getThreadRow(threadId),
    ensureMainThread: () => {
      threadStore.ensureMainThread();
    },
    runSteps,
    insertToolResultMessage: (input) => {
      insertedToolMessages.push({
        threadId: input.threadId,
        runId: input.runId,
        toolName: input.toolName,
      });
      return handle.db
        .insert(messages)
        .values({
          threadId: input.threadId,
          role: "tool",
          content: input.content,
          status: "complete",
          runId: input.runId,
          toolCallId: input.toolCallId,
          toolName: input.toolName,
          toolCalls: null,
          createdAt: input.now,
          updatedAt: input.now,
        })
        .returning()
        .get();
    },
    emitRunUpdated: (runId) => emittedRuns.push(runId),
    scheduleRun: (runId) => scheduledRuns.push(runId),
  });
  return {
    handle,
    nowMs: () => now,
    clock,
    realtime,
    threadStore,
    runSteps,
    controller,
    browser,
    scheduledRuns,
    emittedRuns,
    insertedToolMessages,
  };
}

function insertRunRow(
  fixture: { handle: DatabaseHandle; nowMs: () => number },
  input: { id: string; status?: string; threadId?: string; title?: string },
): void {
  const now = fixture.nowMs();
  fixture.handle.db
    .insert(runs)
    .values({
      id: input.id,
      threadId: input.threadId ?? MAIN_THREAD_ID,
      status: input.status ?? "running",
      title: input.title ?? "Takeover run",
      activitySummary: null,
      statusPhrase: "运行中",
      summary: null,
      triggerMessageId: null,
      routineId: null,
      runKind: "chat",
      error: null,
      inputTokens: 0,
      outputTokens: 0,
      createdAt: now,
      startedAt: input.status === "queued" ? null : now,
      completedAt: null,
    })
    .run();
}

interface ApprovalFixture {
  handle: DatabaseHandle;
  nowMs: () => number;
  advance: (ms: number) => void;
  clock: () => Date;
  sentinel: SentinelService;
  usage: UsageService;
  tools: AgentToolRegistry;
  coordinator: ApprovalCoordinator;
  scheduledRuns: string[];
  terminalEvents: Array<{ runId: string; status: string }>;
}

function createApprovalFixture(): ApprovalFixture {
  let now = 1_767_225_600_000;
  const clock = () => new Date(now);
  const handle = openDatabase({ dbPath: ":memory:" });
  const auth = new AuthService(handle.db, { clock });
  const realtime = new RealtimeHub(auth);
  new ThreadStore({ db: handle.db, clock, realtime }).ensureMainThread();
  const sentinel = new SentinelService(handle.db, { clock });
  const usage = new UsageService({ db: handle.db, clock, defaultMaxSteps: 20 });
  const tools = new AgentToolRegistry();
  tools.register({
    name: "probe_tool",
    description: "Probe a target folder",
    paramsSchema: z.object({ target: z.string().min(1) }),
    buildAction: (params) => ({
      kind: "tool",
      target: "sandbox",
      method: "probe_tool",
      params,
    }),
    execute: async () => ({ ok: true }),
  });
  const scheduledRuns: string[] = [];
  const terminalEvents: Array<{ runId: string; status: string }> = [];
  const getRunRow = (runId: string): RunRow | undefined =>
    handle.db.select().from(runs).where(eq(runs.id, runId)).get();
  const toRunDto = (row: RunRow): RunDto => ({
    id: row.id,
    threadId: row.threadId,
    title: row.title,
    activitySummary: null,
    statusPhrase: row.statusPhrase,
    summary: row.summary,
    status: row.status as RunStatus,
    triggerMessageId: row.triggerMessageId,
    routineId: row.routineId,
    runKind: "chat",
    error: row.error,
    inputTokens: row.inputTokens,
    outputTokens: row.outputTokens,
    createdAt: new Date(row.createdAt).toISOString(),
    startedAt: row.startedAt !== null ? new Date(row.startedAt).toISOString() : null,
    completedAt:
      row.completedAt !== null ? new Date(row.completedAt).toISOString() : null,
    steps: [],
  });
  const coordinator = new ApprovalCoordinator({
    db: handle.db,
    clock,
    realtime,
    sentinel,
    tools,
    usage,
    approvalTimeoutMs: 60_000,
    sweepIntervalMs: 0,
    getRunRow,
    toRunDto,
    emitRunTerminal: (runId, details) =>
      terminalEvents.push({ runId, status: details.status }),
    scheduleRun: (runId) => scheduledRuns.push(runId),
  });
  return {
    handle,
    nowMs: () => now,
    advance: (ms) => {
      now += ms;
    },
    clock,
    sentinel,
    usage,
    tools,
    coordinator,
    scheduledRuns,
    terminalEvents,
  };
}

function insertRunAt(
  fixture: { handle: DatabaseHandle },
  input: {
    id: string;
    createdAt: number;
    threadId?: string;
    title?: string;
    status?: string;
  },
): void {
  fixture.handle.db
    .insert(runs)
    .values({
      id: input.id,
      threadId: input.threadId ?? MAIN_THREAD_ID,
      status: input.status ?? "completed",
      title: input.title ?? "Projected run",
      activitySummary: null,
      statusPhrase: null,
      summary: null,
      triggerMessageId: null,
      routineId: null,
      runKind: "chat",
      error: null,
      inputTokens: 0,
      outputTokens: 0,
      createdAt: input.createdAt,
      startedAt: input.createdAt,
      completedAt: input.createdAt + 1_000,
    })
    .run();
}

function insertMessageRow(
  fixture: StoreFixture,
  input: {
    threadId?: string;
    role: "owner" | "assistant" | "tool";
    content: string;
    status?: "complete" | "streaming" | "failed";
    options?: string | null;
    selectedOption?: string | null;
    replyToMessageId?: number | null;
  },
): number {
  return fixture.handle.db
    .insert(messages)
    .values({
      threadId: input.threadId ?? MAIN_THREAD_ID,
      role: input.role,
      content: input.content,
      status: input.status ?? "complete",
      runId: null,
      toolCallId: null,
      toolName: null,
      toolCalls: null,
      replyToMessageId: input.replyToMessageId ?? null,
      options: input.options ?? null,
      selectedOption: input.selectedOption ?? null,
      createdAt: fixture.nowMs(),
      updatedAt: fixture.nowMs(),
    })
    .returning()
    .get().id;
}

describe("Ticket 03 Control Plane deep modules", () => {
  let fixture: StoreFixture;

  beforeEach(() => {
    fixture = createStoreFixture();
  });

  afterEach(() => {
    fixture.handle.close();
  });

  describe("ThreadStore", () => {
    it("ensures the Main Chat and manages side chat lifecycle with validation", () => {
      const main = fixture.store.ensureMainThread();
      expect(main).toMatchObject({ id: MAIN_THREAD_ID, kind: "main" });
      expect(fixture.store.ensureMainThread().id).toBe(MAIN_THREAD_ID);

      const side = fixture.store.createSideThread("  礼品卡调研  ", {
        pinned: true,
      });
      expect(side).toMatchObject({
        kind: "side",
        title: "礼品卡调研",
        pinned: true,
        titleManuallySet: true,
      });
      expect(() =>
        fixture.store.createSideThread("x".repeat(121)),
      ).toThrowError(/Thread title is too long/);

      fixture.advance(1_000);
      const updated = fixture.store.updateThread(side.id, {
        title: "  已更新主题  ",
        archived: true,
      });
      expect(updated).toMatchObject({
        title: "已更新主题",
        pinned: true,
        archived: true,
        titleManuallySet: true,
      });
      expect(() =>
        fixture.store.updateThread(side.id, { title: "   " }),
      ).toThrowError(/Thread title cannot be empty/);
      expect(() =>
        fixture.store.updateThread(MAIN_THREAD_ID, { title: "Nope" }),
      ).toThrowError(/Main Chat is fixed/);
      expect(() => fixture.store.deleteThread(MAIN_THREAD_ID)).toThrowError(
        /Main Chat is fixed/,
      );

      fixture.store.deleteThread(side.id);
      expect(() => fixture.store.requireThreadRow(side.id)).toThrowError(
        /was not found/,
      );
    });

    it("filters and orders threads while tracking unread counts and read markers", () => {
      const main = fixture.store.ensureMainThread();
      const project = fixture.store.createSideThread("项目讨论");
      fixture.advance(1_000);
      const pinned = fixture.store.createSideThread("置顶日常", {
        pinned: true,
      });
      fixture.advance(1_000);
      const archived = fixture.store.createSideThread("归档资料");
      fixture.store.updateThread(archived.id, { archived: true });
      fixture.advance(1_000);
      fixture.store.appendMessageToThread({
        threadId: project.id,
        role: "owner",
        content: "查找 RackNerd 补货",
      });
      fixture.advance(1_000);
      fixture.store.appendMessageToThread({
        threadId: pinned.id,
        role: "assistant",
        content: "已整理补货清单",
      });

      const active = fixture.store.listThreads();
      expect(active.map((thread) => thread.id)).toEqual([
        main.id,
        pinned.id,
        project.id,
      ]);
      expect(active.find((thread) => thread.id === pinned.id)).toMatchObject({
        unreadCount: 1,
      });

      const all = fixture.store.listThreads({ archived: "all" });
      expect(all.map((thread) => thread.id)).toContain(archived.id);
      const archivedOnly = fixture.store.listThreads({ archived: "archived" });
      expect(archivedOnly.map((thread) => thread.id)).toEqual([
        main.id,
        archived.id,
      ]);
      const sideOnly = fixture.store.listThreads({ kind: "side" });
      expect(sideOnly.map((thread) => thread.id)).toEqual([
        pinned.id,
        project.id,
      ]);
      const search = fixture.store.listThreads({ q: "RackNerd" });
      expect(search.map((thread) => thread.id)).toEqual([project.id]);

      fixture.advance(1_000);
      const read = fixture.store.markThreadRead(pinned.id);
      expect(read.unreadCount).toBe(0);
      expect(read.lastReadAt).toBe(new Date(fixture.nowMs()).toISOString());
    });

    it("serializes reactions, reply previews and quick-option selections", () => {
      fixture.store.ensureMainThread();
      const assistantId = insertMessageRow(fixture, {
        role: "assistant",
        content: "请选择方案 A 或方案 B",
        options: JSON.stringify([
          { label: "方案 A", sendText: "选择方案 A" },
          { label: "方案 B", sendText: "选择方案 B" },
        ]),
      });
      const replyId = insertMessageRow(fixture, {
        role: "owner",
        content: "为什么推荐这个？",
        replyToMessageId: assistantId,
      });

      const withReaction: ChatMessageDto = fixture.store.addMessageReaction(
        MAIN_THREAD_ID,
        assistantId,
        " 👍 ",
      );
      expect(withReaction.reactions).toEqual([
        {
          emoji: "👍",
          createdAt: new Date(fixture.nowMs()).toISOString(),
        },
      ]);
      const afterRemove = fixture.store.removeMessageReaction(
        MAIN_THREAD_ID,
        assistantId,
        "👍",
      );
      expect(afterRemove.reactions).toEqual([]);

      const replyDto = fixture.store.serializeMessage(
        fixture.store.requireMessageRow(MAIN_THREAD_ID, replyId),
      );
      expect(replyDto.replyTo).toEqual({
        id: assistantId,
        role: "assistant",
        content: "请选择方案 A 或方案 B",
      });

      const firstChoice = fixture.store.selectMessageOption(
        MAIN_THREAD_ID,
        assistantId,
        "选择方案 B",
      );
      expect(firstChoice.selected).toBe(true);
      expect(firstChoice.message.selectedOption).toBe("选择方案 B");
      expect(firstChoice.message.selectedOptionAt).toBe(
        new Date(fixture.nowMs()).toISOString(),
      );
      const duplicateChoice = fixture.store.selectMessageOption(
        MAIN_THREAD_ID,
        assistantId,
        "选择方案 A",
      );
      expect(duplicateChoice.selected).toBe(false);
      expect(duplicateChoice.message.selectedOption).toBe("选择方案 B");
      expect(() =>
        fixture.store.selectMessageOption(
          MAIN_THREAD_ID,
          assistantId,
          "不存在的选项",
        ),
      ).toThrowError(/Option does not belong to this message/);

      const ownerId = insertMessageRow(fixture, {
        role: "owner",
        content: "我来选",
      });
      expect(() =>
        fixture.store.selectMessageOption(MAIN_THREAD_ID, ownerId, "选择方案 B"),
      ).toThrowError(/Only assistant option groups/);
    });

    it("deletes messages safely and clears dependent reply pointers", () => {
      fixture.store.ensureMainThread();
      const targetId = insertMessageRow(fixture, {
        role: "assistant",
        content: "待删除消息",
      });
      const replyId = insertMessageRow(fixture, {
        role: "owner",
        content: "回复消息",
        replyToMessageId: targetId,
      });
      fixture.store.deleteMessage(MAIN_THREAD_ID, targetId);
      const remaining = fixture.handle.db
        .select()
        .from(messages)
        .where(eq(messages.id, replyId))
        .get();
      expect(remaining?.replyToMessageId).toBeNull();

      const streamingId = insertMessageRow(fixture, {
        role: "assistant",
        content: "正在输出",
        status: "streaming",
      });
      expect(() =>
        fixture.store.deleteMessage(MAIN_THREAD_ID, streamingId),
      ).toThrowError(/streaming message cannot be deleted/);
    });
  });

  describe("RunDetailProjector", () => {
    let projection: {
      handle: DatabaseHandle;
      nowMs: () => number;
      clock: () => Date;
      threadStore: ThreadStore;
      runSteps: RunStepLedger;
      projector: RunDetailProjector;
      sideThreadId: string;
      browserState: BrowserStateDto;
      failBrowser: { value: boolean };
      artifacts: ArtifactDto[];
    };

    beforeEach(() => {
      let now = 1_767_225_600_000;
      const clock = () => new Date(now);
      const handle = openDatabase({ dbPath: ":memory:" });
      const auth = new AuthService(handle.db, { clock });
      const realtime = new RealtimeHub(auth);
      const threadStore = new ThreadStore({ db: handle.db, clock, realtime });
      threadStore.ensureMainThread();
      const side = threadStore.createSideThread("项目讨论");
      const getRunRow = (runId: string): RunRow | undefined =>
        handle.db.select().from(runs).where(eq(runs.id, runId)).get();
      const runSteps = new RunStepLedger({ db: handle.db, realtime, getRunRow });
      const browserState: BrowserStateDto = {
        available: true,
        availability: "ready",
        activeRunId: null,
        activeThreadId: null,
        url: "https://example.com",
        title: "Example",
        takeoverLocked: false,
        takeoverThreadId: null,
        takeoverRunId: null,
        tabs: [],
        vncPath: "/api/sandbox/browser/vnc",
      };
      const failBrowser = { value: false };
      const artifacts: ArtifactDto[] = [
        {
          id: "artifact-1",
          threadId: MAIN_THREAD_ID,
          runId: "run-day2",
          name: "report.md",
          kind: "document",
          mimeType: "text/markdown",
          sizeBytes: 12,
          createdAt: new Date(now).toISOString(),
          updatedAt: new Date(now).toISOString(),
          sandboxPath: "/workspace/report.md",
        } as unknown as ArtifactDto,
      ];
      const activitySummarizer = {
        activityDto: (
          row: RunRow,
          threadTitle: string | null,
        ): ActivityDto => ({
          runId: row.id,
          threadId: row.threadId,
          threadTitle,
          title: row.title,
          activitySummary: row.activitySummary,
          statusPhrase: row.statusPhrase,
          summary: row.summary,
          status: row.status as RunStatus,
          routineId: row.routineId,
          runKind: resolveRunKind(row.runKind, row.routineId),
          inputTokens: row.inputTokens,
          outputTokens: row.outputTokens,
          createdAt: new Date(row.createdAt).toISOString(),
          startedAt:
            row.startedAt !== null
              ? new Date(row.startedAt).toISOString()
              : null,
          completedAt:
            row.completedAt !== null
              ? new Date(row.completedAt).toISOString()
              : null,
        }),
      };
      const toRunDto = (row: RunRow): RunDto => ({
        id: row.id,
        threadId: row.threadId,
        title: row.title,
        activitySummary: row.activitySummary,
        statusPhrase: row.statusPhrase,
        summary: row.summary,
        status: row.status as RunStatus,
        triggerMessageId: row.triggerMessageId,
        routineId: row.routineId,
        runKind: resolveRunKind(row.runKind, row.routineId),
        error: row.error,
        inputTokens: row.inputTokens,
        outputTokens: row.outputTokens,
        createdAt: new Date(row.createdAt).toISOString(),
        startedAt:
          row.startedAt !== null ? new Date(row.startedAt).toISOString() : null,
        completedAt:
          row.completedAt !== null
            ? new Date(row.completedAt).toISOString()
            : null,
        steps: [],
      });
      const projector = new RunDetailProjector({
        db: handle.db,
        activitySummarizer,
        runSteps,
        artifacts: {
          list: () => artifacts,
        },
        browserSession: {
          getState: async () => {
            if (failBrowser.value) throw new Error("browser offline");
            return browserState;
          },
        } as never,
        getRunRow,
        toRunDto,
        ensureMainThread: () => {
          threadStore.ensureMainThread();
        },
      });
      projection = {
        handle,
        nowMs: () => now,
        clock,
        threadStore,
        runSteps,
        projector,
        sideThreadId: side.id,
        browserState,
        failBrowser,
        artifacts,
      };
    });

    afterEach(() => {
      projection.handle.close();
    });

    it("groups activities by day and isolates thread filters and limits", () => {
      const day1 = Date.parse("2026-01-01T09:00:00.000Z");
      const day2 = Date.parse("2026-01-02T10:00:00.000Z");
      insertRunAt(projection, {
        id: "run-day1",
        threadId: projection.sideThreadId,
        createdAt: day1,
        title: "昨天任务",
      });
      insertRunAt(projection, {
        id: "run-day2",
        createdAt: day2,
        title: "今天任务",
      });

      const all = projection.projector.listActivities();
      expect(all.groups.map((group) => group.date)).toEqual([
        "2026-01-02",
        "2026-01-01",
      ]);
      expect(all.groups[0]?.activities[0]).toMatchObject({
        runId: "run-day2",
        threadTitle: "Main Chat",
        title: "今天任务",
      });
      expect(all.groups[1]?.activities[0]).toMatchObject({
        runId: "run-day1",
        threadTitle: "项目讨论",
      });

      const sideOnly = projection.projector.listActivities({
        threadId: projection.sideThreadId,
      });
      expect(sideOnly.groups).toHaveLength(1);
      expect(sideOnly.groups[0]?.activities.map((item) => item.runId)).toEqual([
        "run-day1",
      ]);
      const limited = projection.projector.listActivities({ limit: 1 });
      expect(limited.groups.flatMap((group) => group.activities)).toHaveLength(1);
      expect(limited.groups[0]?.activities[0]?.runId).toBe("run-day2");
    });

    it("projects Run detail with subagent steps, artifacts, browser snapshot and fallbacks", async () => {
      const now = Date.parse("2026-01-02T10:00:00.000Z");
      insertRunAt(projection, {
        id: "run-day2",
        createdAt: now,
        title: "今天任务",
        status: "completed",
      });
      projection.runSteps.insert({
        runId: "run-day2",
        kind: "model",
        status: "completed",
        provider: "anthropic",
        model: "claude-sonnet-4-5",
        detail: JSON.stringify({
          reasoning: "思考内容",
          textPreview: "最终答案",
          toolCalls: [
            { name: "probe_tool", argumentsSummary: "{\"target\":\"notes\"}" },
          ],
          hasVisibleContent: true,
        }),
        startedAt: now,
        completedAt: now + 100,
      });
      projection.runSteps.insert({
        runId: "run-day2",
        kind: "tool",
        status: "completed",
        provider: null,
        model: null,
        toolName: "publish_artifact",
        detail: "发布产物",
        output: JSON.stringify({
          id: "artifact-1",
          url: "https://example.com/page",
          title: "Page Title",
          text: "Page body",
        }),
        startedAt: now + 101,
        completedAt: now + 102,
      });
      projection.handle.db
        .insert(runSubagents)
        .values({
          runId: "run-day2",
          subagentIndex: 1,
          label: "探索",
          task: "Inspect page",
          status: "completed",
          statusPhrase: "探索：已完成",
          summary: "Done",
          inputTokens: 10,
          outputTokens: 4,
          startedAt: now,
          completedAt: now + 500,
        })
        .run();
      projection.runSteps.insert({
        runId: "run-day2",
        kind: "model",
        status: "completed",
        provider: "anthropic",
        model: "claude-sonnet-4-5",
        detail: JSON.stringify({
          reasoning: null,
          textPreview: null,
          toolCalls: [],
          hasVisibleContent: false,
        }),
        subagentIndex: 1,
        subagentLabel: "探索",
        startedAt: now + 10,
        completedAt: now + 20,
      });

      const detail = await projection.projector.getRunDetail("run-day2");
      expect(detail).toMatchObject({
        runId: "run-day2",
        threadId: MAIN_THREAD_ID,
        title: "今天任务",
        status: "completed",
      });
      expect(detail.mainSteps).toHaveLength(2);
      expect(detail.mainSteps[0]).toMatchObject({
        kind: "model",
        reasoning: "思考内容",
        summaryText: "最终答案",
        toolCallSummary: "probe_tool {\"target\":\"notes\"}",
        hasVisibleContent: true,
        isEmptyModelTurn: false,
      });
      expect(detail.mainSteps[0]?.toolCalls).toEqual([
        { name: "probe_tool", argumentsSummary: "{\"target\":\"notes\"}" },
      ]);
      expect(detail.mainSteps[1]).toMatchObject({
        kind: "tool",
        browserSnapshot: {
          url: "https://example.com/page",
          title: "Page Title",
          text: "Page body",
        },
      });
      expect(detail.mainSteps[1]?.artifacts.map((item) => item.id)).toEqual([
        "artifact-1",
      ]);
      expect(detail.subagents).toHaveLength(1);
      expect(detail.subagents[0]).toMatchObject({
        index: 1,
        number: "01",
        label: "探索",
      });
      expect(detail.subagents[0]?.steps[0]).toMatchObject({
        isEmptyModelTurn: true,
        reasoning: null,
        summaryText: null,
      });
      expect(detail.artifacts.map((item) => item.id)).toEqual(["artifact-1"]);
      expect(detail.browser).toEqual(projection.browserState);

      projection.failBrowser.value = true;
      const fallback = await projection.projector.getRunDetail("run-day2");
      expect(fallback.browser).toBeNull();
      await expect(
        projection.projector.getRunDetail("missing-run"),
      ).rejects.toThrowError(/was not found/);
    });
  });

  describe("ApprovalCoordinator", () => {
    let approval: ApprovalFixture;

    beforeEach(() => {
      approval = createApprovalFixture();
      insertRunRow(approval, { id: "run-approval" });
    });

    afterEach(() => {
      approval.coordinator.close();
      approval.handle.close();
    });

    const createApproval = (overrides: { expiresAt?: number } = {}) =>
      approval.sentinel.approvals.create({
        runId: "run-approval",
        threadId: MAIN_THREAD_ID,
        toolCallId: "call-1",
        toolName: "probe_tool",
        action: {
          kind: "tool",
          target: "sandbox",
          method: "probe_tool",
          params: { target: "notes" },
        },
        createdAt: approval.nowMs(),
        expiresAt: overrides.expiresAt ?? approval.nowMs() + 60_000,
      });

    it("resolves approval waiters across approve, edit-approve, deny and Policy revocation", async () => {
      const first = createApproval();
      const waiting = approval.coordinator.waitForApproval(first.id);
      const decided = approval.coordinator.decideApproval(first.id, {
        action: "approve",
        scope: "always",
      });
      expect(decided.status).toBe("approved");
      expect(decided.decisionScope).toBe("always");
      expect(decided.policyId).toBeTruthy();
      await expect(waiting).resolves.toMatchObject({
        id: first.id,
        status: "approved",
      });
      expect(approval.sentinel.policies.get(decided.policyId!)).toMatchObject({
        effect: "allow",
      });
      const revoked = approval.coordinator.revokeApprovalPolicy(first.id);
      expect(revoked.revoked).toBe(true);
      expect(approval.sentinel.policies.get(decided.policyId!)).toBeNull();
      expect(revoked.approval.policyRevoked).toBe(true);
      const audit = approval.sentinel.listAudit().entries;
      expect(audit.map((entry) => entry.reasonCode)).toContain(
        "owner_revoked_policy",
      );

      const second = createApproval();
      const edited = approval.coordinator.decideApproval(second.id, {
        action: "edit_approve",
        params: { target: "updated-target" },
      });
      expect(edited.status).toBe("edited");
      expect(edited.editedParams).toEqual({ target: "updated-target" });
      expect(() =>
        approval.coordinator.decideApproval(second.id, {
          action: "edit_approve",
          params: { target: "ignored" },
        }),
      ).toThrowError(/already edited/);

      const third = createApproval();
      expect(() =>
        approval.coordinator.decideApproval(third.id, {
          action: "edit_approve",
          params: { target: "" },
        }),
      ).toThrowError(/failed validation/);
      const denied = approval.coordinator.decideApproval(third.id, {
        action: "deny",
        feedback: "Too risky",
      });
      expect(denied.status).toBe("denied");
      expect(denied.feedback).toBe("Too risky");
      expect(() => approval.coordinator.revokeApprovalPolicy(third.id)).toThrowError(
        /did not create a persistent Policy/,
      );
    });

    it("expires due approvals, cancels suspended Runs and resolves phasing waiters", async () => {
      insertRunRow(approval, {
        id: "run-waiting",
        status: "waiting_approval",
      });
      const expiredApproval = approval.sentinel.approvals.create({
        runId: "run-waiting",
        threadId: MAIN_THREAD_ID,
        toolCallId: "call-expire",
        toolName: "probe_tool",
        action: {
          kind: "tool",
          target: "sandbox",
          method: "probe_tool",
          params: { target: "notes" },
        },
        createdAt: approval.nowMs(),
        expiresAt: approval.nowMs() + 100,
      });
      const waiting = approval.coordinator.waitForApproval(expiredApproval.id);
      const phaseWait = approval.coordinator.waitForApprovalPhase(
        "run-waiting",
        new AbortController().signal,
      );
      approval.advance(200);
      const expired = approval.coordinator.expireDueApprovals();
      expect(expired.map((item) => item.id)).toEqual([expiredApproval.id]);
      expect(expired[0]?.status).toBe("expired");
      await expect(waiting).resolves.toMatchObject({ status: "expired" });
      await expect(phaseWait).resolves.toBeUndefined();
      const runRow = approval.handle.db
        .select()
        .from(runs)
        .where(eq(runs.id, "run-waiting"))
        .get();
      expect(runRow).toMatchObject({
        status: "cancelled",
        error: "Approval expired before the Owner responded",
      });
      expect(approval.terminalEvents).toContainEqual({
        runId: "run-waiting",
        status: "cancelled",
      });

      const late = approval.sentinel.approvals.create({
        runId: "run-waiting",
        threadId: MAIN_THREAD_ID,
        toolCallId: "call-late",
        toolName: "probe_tool",
        action: {
          kind: "tool",
          target: "sandbox",
          method: "probe_tool",
          params: { target: "notes" },
        },
        createdAt: approval.nowMs(),
        expiresAt: approval.nowMs() - 1,
      });
      expect(() =>
        approval.coordinator.decideApproval(late.id, {
          action: "approve",
        }),
      ).toThrowError(/has expired/);

      const abortController = new AbortController();
      insertRunRow(approval, {
        id: "run-waiting-abort",
        status: "waiting_approval",
      });
      const abortWait = approval.coordinator.waitForApprovalPhase(
        "run-waiting-abort",
        abortController.signal,
      );
      abortController.abort();
      await expect(abortWait).rejects.toMatchObject({ name: "AbortError" });
    });

    it("relaxes Run budgets, rejects non-budget Runs and cancels pending approvals for stopped Runs", async () => {
      insertRunRow(approval, { id: "run-budget", status: "budget_exceeded" });
      expect(() =>
        approval.coordinator.relaxRunBudget("run-budget", {}),
      ).not.toThrow();
      const relaxedRun = approval.handle.db
        .select()
        .from(runs)
        .where(eq(runs.id, "run-budget"))
        .get();
      expect(relaxedRun).toMatchObject({ status: "queued", error: null });
      expect(approval.scheduledRuns).toContain("run-budget");
      expect(() =>
        approval.coordinator.relaxRunBudget("run-budget", {}),
      ).toThrowError(/does not need a budget relaxation/);

      const pending = createApproval();
      const waiting = approval.coordinator.waitForApproval(pending.id);
      const cancelled = approval.coordinator.cancelPendingForRun(
        "run-approval",
        approval.nowMs(),
      );
      expect(cancelled.map((item) => item.id)).toEqual([pending.id]);
      await expect(waiting).resolves.toMatchObject({ status: "cancelled" });
    });
  });

  describe("TakeoverController", () => {
    let takeover: TakeoverFixture;

    beforeEach(() => {
      takeover = createTakeoverFixture();
    });

    afterEach(() => {
      takeover.handle.close();
    });

    it("pauses a running Run for Takeover, resumes it on release and schedules processing", async () => {
      insertRunRow(takeover, { id: "run-takeover" });
      const paused = takeover.controller.enterTakeover("run-takeover");
      expect(paused.status).toBe("waiting_takeover");
      expect(
        takeover.handle.db
          .select()
          .from(runs)
          .where(eq(runs.id, "run-takeover"))
          .get()?.status,
      ).toBe("waiting_takeover");

      const abortController = new AbortController();
      const waiting = takeover.controller.waitForRunResume(
        "run-takeover",
        abortController.signal,
      );
      const resumed = takeover.controller.releaseTakeover("run-takeover");
      expect(resumed.status).toBe("queued");
      expect(takeover.scheduledRuns).toEqual(["run-takeover"]);
      abortController.abort();
      await expect(waiting).rejects.toMatchObject({ name: "AbortError" });

      insertRunRow(takeover, { id: "run-done", status: "completed" });
      expect(() => takeover.controller.enterTakeover("run-done")).toThrowError(
        /cannot enter waiting_takeover/,
      );
      expect(() =>
        takeover.controller.releaseTakeover("run-takeover"),
      ).toThrowError(/is not waiting for Takeover/);
    });

    it("aborts a Takeover waiter with AbortError when the Run is stopped", async () => {
      insertRunRow(takeover, { id: "run-abort" });
      takeover.controller.enterTakeover("run-abort");
      const abortController = new AbortController();
      const waiting = takeover.controller.waitForRunResume(
        "run-abort",
        abortController.signal,
      );
      abortController.abort();
      await expect(waiting).rejects.toMatchObject({ name: "AbortError" });
    });

    it("locks and releases the Browser Session, records Takeover sync and clears active state", async () => {
      insertRunRow(takeover, { id: "run-browser" });
      const runningStep = takeover.runSteps.insert({
        runId: "run-browser",
        kind: "model",
        status: "running",
        provider: "anthropic",
        model: "claude-sonnet-4-5",
        detail: null,
        startedAt: takeover.nowMs(),
      });

      const started = await takeover.controller.startBrowserTakeover({
        runId: "run-browser",
      });
      expect(started.run?.status).toBe("waiting_takeover");
      expect(takeover.browser.locked).toBe(true);
      const pausedStep = takeover.handle.db
        .select()
        .from(runSteps)
        .where(eq(runSteps.id, runningStep.id))
        .get();
      expect(pausedStep?.status).toBe("waiting_takeover");

      await expect(
        takeover.controller.startBrowserTakeover({ runId: "run-browser" }),
      ).rejects.toMatchObject({ code: "TAKEOVER_ALREADY_ACTIVE" });

      const waiting = takeover.controller.waitForRunResume(
        "run-browser",
        new AbortController().signal,
      );
      const ended = await takeover.controller.endBrowserTakeover({
        runId: "run-browser",
      });
      expect(ended.page).toEqual({
        url: "https://example.com/after-takeover",
        title: "After Takeover",
        text: "Owner continued here",
      });
      expect(ended.run?.status).toBe("running");
      await expect(waiting).resolves.toBeUndefined();

      const sync = takeover.controller.consumePendingSync(
        "run-browser",
        MAIN_THREAD_ID,
        1,
      );
      expect(sync.consumed).toBe(true);
      expect(takeover.insertedToolMessages).toEqual([
        {
          threadId: MAIN_THREAD_ID,
          runId: "run-browser",
          toolName: "browser_takeover_sync",
        },
      ]);
      const toolStep = takeover.handle.db
        .select()
        .from(runSteps)
        .where(eq(runSteps.runId, "run-browser"))
        .all()
        .find((step) => step.toolName === "browser_takeover_sync");
      expect(toolStep?.stepIndex).toBe(1);
      expect(sync.nextStepIndex).toBe(2);
      expect(
        takeover.controller.consumePendingSync(
          "run-browser",
          MAIN_THREAD_ID,
          2,
        ).consumed,
      ).toBe(false);

      await takeover.controller.startBrowserTakeover({
        threadId: MAIN_THREAD_ID,
      });
      const releaseBefore = takeover.browser.releaseCalls;
      takeover.controller.onRunStopped("run-browser");
      expect(takeover.browser.releaseCalls).toBe(releaseBefore + 1);
      await expect(
        takeover.controller.startBrowserTakeover({
          threadId: MAIN_THREAD_ID,
        }),
      ).resolves.toBeDefined();
    });
  });

  describe("ChatOrchestrator public seam", () => {
    it("preserves Thread, Reaction, QuickOption, Takeover and Approval behavior with real SQLite", async () => {
      const temp = await createTempDir("ticket03-orchestrator");
      const cp = createControlPlane({
        dataDir: temp.dir,
        masterKey: TEST_MASTER_KEY,
        sandboxUrl: null,
        llmGateway: new ScriptedLlmGateway(),
        approvalSweepIntervalMs: 0,
      });
      try {
        cp.chat.ensureMainThread();
        const side = cp.chat.createSideThread("  Orchestrator 调研 ");
        expect(side).toMatchObject({
          kind: "side",
          title: "Orchestrator 调研",
        });
        cp.chat.appendMessageToThread({
          threadId: side.id,
          role: "owner",
          content: "查询最新补货价格",
        });
        expect(
          cp.chat.listThreads({ q: "最新补货" }).map((thread) => thread.id),
        ).toEqual([side.id]);

        const now = Date.now();
        const optionMessage = cp.db
          .insert(messages)
          .values({
            threadId: side.id,
            role: "assistant",
            content: "请选择采购方案",
            status: "complete",
            runId: null,
            toolCallId: null,
            toolName: null,
            toolCalls: null,
            options: JSON.stringify([
              { label: "方案 A", sendText: "购买方案 A" },
              { label: "方案 B", sendText: "购买方案 B" },
            ]),
            createdAt: now,
            updatedAt: now,
          })
          .returning()
          .get();
        const selected = cp.chat.selectMessageOption(
          side.id,
          optionMessage.id,
          "购买方案 A",
        );
        expect(selected.selected).toBe(true);
        expect(selected.message.selectedOption).toBe("购买方案 A");

        const reacted = cp.chat.addMessageReaction(
          side.id,
          optionMessage.id,
          "🚀",
        );
        expect(reacted.reactions.map((reaction) => reaction.emoji)).toEqual([
          "🚀",
        ]);
        const unreacted = cp.chat.removeMessageReaction(
          side.id,
          optionMessage.id,
          "🚀",
        );
        expect(unreacted.reactions).toEqual([]);
        expect(cp.chat.markThreadRead(side.id).unreadCount).toBe(0);

        const takeoverRunId = "orchestrator-takeover-run";
        cp.db
          .insert(runs)
          .values({
            id: takeoverRunId,
            threadId: side.id,
            status: "running",
            title: "Takeover 测试",
            activitySummary: null,
            statusPhrase: null,
            summary: null,
            triggerMessageId: null,
            routineId: null,
            runKind: "chat",
            error: null,
            inputTokens: 0,
            outputTokens: 0,
            createdAt: now,
            startedAt: now,
            completedAt: null,
          })
          .run();
        expect(cp.chat.enterTakeover(takeoverRunId).status).toBe(
          "waiting_takeover",
        );
        expect(cp.chat.cancelRun(takeoverRunId).status).toBe("cancelled");

        const approval = cp.sentinel.approvals.create({
          runId: null,
          threadId: side.id,
          toolCallId: null,
          toolName: "web_request",
          action: {
            kind: "http",
            target: "example.com",
            method: "GET",
            path: "/",
            params: {},
          },
          createdAt: now,
          expiresAt: now + 60_000,
        });
        const decided = cp.chat.decideApproval(approval.id, {
          action: "deny",
          feedback: "No outbound request needed",
        });
        expect(decided.status).toBe("denied");

        const expiring = cp.sentinel.approvals.create({
          runId: null,
          threadId: side.id,
          toolCallId: null,
          toolName: "web_request",
          action: {
            kind: "http",
            target: "example.org",
            method: "GET",
            path: "/",
            params: {},
          },
          createdAt: now,
          expiresAt: now - 1,
        });
        expect(
          cp.chat.expireDueApprovals().map((item) => item.id),
        ).toContain(expiring.id);
      } finally {
        cp.close();
        await temp.cleanup();
      }
    });
  });

  describe("split Settings routes over HTTP", () => {
    it("keeps every settings, system, data, usage and notification contract intact", async () => {
      const temp = await createTempDir("ticket03-settings");
      const cp = createControlPlane({
        dataDir: temp.dir,
        masterKey: TEST_MASTER_KEY,
        sandboxUrl: null,
        llmGateway: new ScriptedLlmGateway(),
        approvalSweepIntervalMs: 0,
      });
      const server = await startHttpServer(cp.app);
      try {
        const setup = await fetch(`${server.url}/api/auth/setup`, {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ password: TEST_OWNER_PASSWORD }),
        });
        expect(setup.status).toBe(201);
        const cookie = sessionCookieFrom(setup);
        const call = async (
          pathName: string,
          init: RequestInit = {},
        ): Promise<Response> =>
          fetch(`${server.url}${pathName}`, {
            ...init,
            headers: {
              cookie,
              ...(init.body ? { "content-type": "application/json" } : {}),
              ...init.headers,
            },
          });

        expect((await call("/api/settings/models")).status).toBe(200);
        expect(
          (
            await call("/api/settings/models/providers/anthropic", {
              method: "PUT",
              body: JSON.stringify({ apiKey: "sk-ant-ticket03-key" }),
            })
          ).status,
        ).toBe(200);
        expect(
          (
            await call("/api/settings/models/routes/reasoning", {
              method: "PUT",
              body: JSON.stringify({
                provider: "anthropic",
                model: "claude-sonnet-4-5",
              }),
            })
          ).status,
        ).toBe(200);
        const overview = await call("/api/system/overview");
        expect(overview.status).toBe(200);
        expect(await readJson(overview)).toMatchObject({
          service: "muse-control",
          version: expect.any(String),
        });
        const activity = await call("/api/system/activity");
        expect(activity.status).toBe(200);
        expect(await readJson(activity)).toMatchObject({
          pendingApprovals: 0,
          activeRuns: [],
        });

        const profile = await call("/api/assistant/profile", {
          method: "PATCH",
          body: JSON.stringify({ name: "Phoenix Ticket03" }),
        });
        expect(profile.status).toBe(200);
        expect(await readJson(profile)).toMatchObject({
          profile: { name: "Phoenix Ticket03" },
        });
        expect((await call("/api/settings/assistant")).status).toBe(200);
        expect((await call("/api/assistant/status")).status).toBe(200);
        expect((await call("/api/assistant/soul")).status).toBe(200);
        expect(
          (
            await call("/api/assistant/soul", {
              method: "PUT",
              body: JSON.stringify({ soulMarkdown: "# Soul\nBe helpful." }),
            })
          ).status,
        ).toBe(200);
        const avatar = await call("/api/assistant/avatar");
        expect(avatar.status).toBe(404);
        expect(await readJson(avatar)).toMatchObject({
          error: { code: "AVATAR_NOT_FOUND" },
        });

        expect((await call("/api/settings/search")).status).toBe(200);
        expect(
          (
            await call("/api/settings/search", {
              method: "PUT",
              body: JSON.stringify({ searxngUrl: "https://searx.example.com" }),
            })
          ).status,
        ).toBe(200);
        expect((await call("/api/settings/owner")).status).toBe(200);
        expect(
          (
            await call("/api/settings/owner", {
              method: "PUT",
              body: JSON.stringify({ timezone: "Asia/Shanghai" }),
            })
          ).status,
        ).toBe(200);
        expect((await call("/api/heartbeat/settings")).status).toBe(200);
        expect(
          (
            await call("/api/heartbeat/settings", {
              method: "PUT",
              body: JSON.stringify({ enabled: true }),
            })
          ).status,
        ).toBe(200);

        expect((await call("/api/usage/overview")).status).toBe(200);
        expect((await call("/api/usage/budgets")).status).toBe(200);
        expect(
          (
            await call("/api/usage/budgets", {
              method: "PUT",
              body: JSON.stringify({ dailyBudgetUsd: 5 }),
            })
          ).status,
        ).toBe(200);
        expect((await call("/api/usage/records")).status).toBe(200);
        const badUsageLimit = await call("/api/usage/records?limit=0");
        expect(badUsageLimit.status).toBe(400);
        expect(await readJson(badUsageLimit)).toMatchObject({
          error: { code: "VALIDATION_ERROR" },
        });
        const relaxMissing = await call("/api/runs/missing-run/budget/relax", {
          method: "POST",
          body: JSON.stringify({}),
        });
        expect(relaxMissing.status).toBe(404);
        expect(await readJson(relaxMissing)).toMatchObject({
          error: { code: "RUN_NOT_FOUND" },
        });

        expect((await call("/api/data/export")).status).toBe(200);
        const badReset = await call("/api/data/reset", {
          method: "POST",
          body: JSON.stringify({ confirmation: "wrong" }),
        });
        expect(badReset.status).toBe(400);
        expect(await readJson(badReset)).toMatchObject({
          error: { code: "VALIDATION_ERROR" },
        });

        expect((await call("/api/notifications/settings")).status).toBe(200);
        expect(
          (
            await call("/api/notifications/settings", {
              method: "PUT",
              body: JSON.stringify({ enabled: false }),
            })
          ).status,
        ).toBe(200);
        expect((await call("/api/settings/notifications")).status).toBe(200);
        expect((await call("/api/notifications/vapid-public-key")).status).toBe(200);
        expect((await call("/api/notifications/subscriptions")).status).toBe(200);
        const badLogLimit = await call("/api/notifications/logs?limit=0");
        expect(badLogLimit.status).toBe(400);
        expect((await call("/api/notifications/webhooks")).status).toBe(200);
        expect((await call("/api/webhooks")).status).toBe(200);
      } finally {
        await server.close();
        cp.close();
        await temp.cleanup();
      }
    });
  });
});
