import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { and, eq } from "drizzle-orm";
import {
  MAIN_THREAD_ID,
  type ActivityDto,
  type RunStatus,
} from "@muse/shared";
import { AuthService } from "../src/auth/service.js";
import { ActivityProjector } from "../src/chat/activity-projector.js";
import { RunQueueManager } from "../src/chat/run-queue-manager.js";
import { RunStepLedger } from "../src/chat/run-step-ledger.js";
import { ThreadStore } from "../src/chat/thread-store.js";
import { resolveRunKind, type RunRow } from "../src/chat/run-model.js";
import type { ApprovalCoordinator } from "../src/chat/approval-coordinator.js";
import type { TakeoverController } from "../src/chat/takeover-controller.js";
import { openDatabase, type DatabaseHandle } from "../src/db/client.js";
import { messages, routines, runs, runSteering, threads } from "../src/db/schema.js";
import type { ModelSettingsService } from "../src/llm/settings.js";
import type { NotificationService } from "../src/notifications/service.js";
import type { RealtimeHub } from "../src/realtime/hub.js";
import { SentinelService } from "../src/sentinel/service.js";
import type { ActivitySummarizer } from "../src/chat/activity-summarizer.js";

const NOW = Date.parse("2026-06-01T10:00:00.000Z");

interface Fixture {
  handle: DatabaseHandle;
  clock: () => Date;
  nowMs: () => number;
  advance: (ms: number) => void;
  events: Array<Record<string, unknown>>;
  sentinel: SentinelService;
  threadStore: ThreadStore;
  runSteps: RunStepLedger;
  activity: ActivityProjector;
  queue: RunQueueManager;
  scheduledRunIds: string[];
  canceledApprovals: Array<{ runId: string; now: number }>;
  stoppedTakeovers: string[];
  notifications: {
    notifyBudgetExceeded: ReturnType<typeof vi.fn>;
    track: ReturnType<typeof vi.fn>;
  };
  scheduleSideTitleRefinement: ReturnType<typeof vi.fn>;
  getRunRow: (runId: string) => RunRow | undefined;
}

function createFixture(): Fixture {
  let now = NOW;
  const clock = () => new Date(now);
  const handle = openDatabase({ dbPath: ":memory:" });
  const auth = new AuthService(handle.db, { clock });
  const events: Array<Record<string, unknown>> = [];
  const realtime = {
    broadcast: (event: Record<string, unknown>) => {
      events.push(event);
    },
  } as unknown as RealtimeHub;
  const sentinel = new SentinelService(handle.db, { clock });
  const getRunRow = (runId: string): RunRow | undefined =>
    handle.db.select().from(runs).where(eq(runs.id, runId)).get();

  const queueRef: { current: RunQueueManager | null } = { current: null };
  const threadStore = new ThreadStore({
    db: handle.db,
    clock,
    realtime,
    onThreadDeleting: (threadId, deletedAt) =>
      queueRef.current?.cleanupThreadRuns(threadId, deletedAt),
  });
  threadStore.ensureMainThread();

  const runSteps = new RunStepLedger({ db: handle.db, realtime, getRunRow });
  const scheduleSideTitleRefinement = vi.fn();
  const summarizer: Pick<
    ActivitySummarizer,
    | "activityDto"
    | "activitySummaryForRun"
    | "latestAssistantSummary"
    | "scheduleSideTitleRefinement"
    | "summaryForRun"
    | "titleForRun"
  > = {
    titleForRun: (row) => row.title || "Untitled",
    activitySummaryForRun: (row) => row.activitySummary ?? null,
    summaryForRun: (row) => row.summary ?? null,
    latestAssistantSummary: (runId) => {
      const row = handle.db
        .select()
        .from(messages)
        .where(and(eq(messages.runId, runId), eq(messages.role, "assistant")))
        .all()
        .at(-1);
      return row?.content ?? null;
    },
    activityDto: (row, threadTitle): ActivityDto => ({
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
        row.startedAt !== null ? new Date(row.startedAt).toISOString() : null,
      completedAt:
        row.completedAt !== null
          ? new Date(row.completedAt).toISOString()
          : null,
    }),
    scheduleSideTitleRefinement,
  };

  const activity = new ActivityProjector({
    db: handle.db,
    realtime,
    activitySummarizer: summarizer,
    runSteps,
    threadStore,
    sentinel,
    getRunRow,
    ensureMainThread: () => {
      threadStore.ensureMainThread();
    },
  });

  const scheduledRunIds: string[] = [];
  const canceledApprovals: Array<{ runId: string; now: number }> = [];
  const stoppedTakeovers: string[] = [];
  const notifications = {
    notifyBudgetExceeded: vi.fn(async () => ({
      ok: true,
      deliveries: [],
      sent: 0,
      failed: 0,
    })),
    track: vi.fn((promise: Promise<unknown>) => promise),
  };
  const approvals = {
    cancelPendingForRun: (runId: string, at: number) => {
      canceledApprovals.push({ runId, now: at });
      return sentinel.approvals.cancelPendingForRun(runId, at);
    },
  } as unknown as ApprovalCoordinator;
  const takeover = {
    onRunStopped: (runId: string) => {
      stoppedTakeovers.push(runId);
    },
  } as unknown as TakeoverController;
  const models = {
    resolveRoute: () => ({
      role: "reasoning",
      provider: "anthropic",
      model: "claude-sonnet-4-5",
    }),
  } as unknown as ModelSettingsService;

  const queue = new RunQueueManager({
    db: handle.db,
    clock,
    models,
    realtime,
    threadStore,
    runSteps,
    activitySummarizer: summarizer,
    notifications: notifications as unknown as NotificationService,
    sentinel,
    approvals,
    takeover,
    getRunRow,
    getActiveRunRow: (threadId) => activity.getActiveRunRow(threadId),
    getRunDto: (runId) => activity.getRunDto(runId),
    emitRunUpdated: (runId) => activity.emitRunUpdated(runId),
    scheduleRun: (runId) => {
      scheduledRunIds.push(runId);
    },
  });
  queueRef.current = queue;

  return {
    handle,
    clock,
    nowMs: () => now,
    advance: (ms) => {
      now += ms;
    },
    events,
    sentinel,
    threadStore,
    runSteps,
    activity,
    queue,
    scheduledRunIds,
    canceledApprovals,
    stoppedTakeovers,
    notifications,
    scheduleSideTitleRefinement,
    getRunRow,
  };
}

function insertRun(
  fixture: Fixture,
  overrides: Partial<typeof runs.$inferInsert> & { id: string },
): void {
  fixture.handle.db
    .insert(runs)
    .values({
      threadId: MAIN_THREAD_ID,
      status: "queued",
      title: "Run",
      activitySummary: null,
      statusPhrase: null,
      summary: null,
      triggerMessageId: null,
      routineId: null,
      runKind: "chat",
      error: null,
      inputTokens: 0,
      outputTokens: 0,
      createdAt: fixture.nowMs(),
      startedAt: null,
      completedAt: null,
      ...overrides,
    })
    .run();
}

describe("Ticket 04 v10 ActivityProjector", () => {
  let fixture: Fixture;

  beforeEach(() => {
    fixture = createFixture();
  });

  afterEach(() => {
    fixture.queue.close();
    fixture.handle.close();
  });

  it("aggregates active run summaries and projects active and latest runs for a thread", () => {
    const older = fixture.nowMs() - 15_000;
    insertRun(fixture, {
      id: "run-completed",
      status: "completed",
      title: "Finished",
      activitySummary: "已完成",
      createdAt: older,
      startedAt: older,
      completedAt: older + 1_000,
    });
    insertRun(fixture, {
      id: "run-running",
      status: "running",
      title: "Live work",
      statusPhrase: "正在思考…",
      createdAt: older + 1_000,
      startedAt: older + 1_500,
    });
    insertRun(fixture, {
      id: "run-queued",
      status: "queued",
      title: "Next work",
      createdAt: older + 2_000,
    });

    expect(fixture.activity.listActiveRunSummaries()).toEqual([
      {
        threadId: MAIN_THREAD_ID,
        runId: "run-queued",
        status: "queued",
        statusPhrase: null,
        createdAt: new Date(older + 2_000).toISOString(),
      },
      {
        threadId: MAIN_THREAD_ID,
        runId: "run-running",
        status: "running",
        statusPhrase: "正在思考…",
        createdAt: new Date(older + 1_000).toISOString(),
      },
    ]);
    expect(fixture.activity.getActiveRunRow(MAIN_THREAD_ID)?.id).toBe(
      "run-queued",
    );
    expect(fixture.activity.getLatestRunRow(MAIN_THREAD_ID)?.id).toBe(
      "run-queued",
    );
    expect(fixture.activity.hasActiveRun(MAIN_THREAD_ID)).toBe(true);

    const otherThread = fixture.threadStore.createSideThread("Other");
    insertRun(fixture, {
      id: "run-other-failed",
      threadId: otherThread.id,
      status: "failed",
      title: "No longer active",
      createdAt: older + 3_000,
    });
    expect(fixture.activity.getActiveRunRow(MAIN_THREAD_ID)?.id).toBe(
      "run-queued",
    );
    expect(fixture.activity.getActiveRunRow(otherThread.id)).toBeUndefined();
    expect(fixture.activity.getLatestRunRow(otherThread.id)?.id).toBe(
      "run-other-failed",
    );
  });

  it("projects Run DTOs with ledger steps and throws not-found errors", () => {
    insertRun(fixture, {
      id: "run-steps",
      status: "completed",
      title: "周报整理",
      activitySummary: "整理周报",
      summary: "已完成整理",
      routineId: null,
    });
    fixture.runSteps.insert({
      runId: "run-steps",
      kind: "model",
      status: "completed",
      provider: "anthropic",
      model: "claude-sonnet-4-5",
      detail: "整理",
      startedAt: fixture.nowMs(),
      completedAt: fixture.nowMs() + 10,
    });

    const dto = fixture.activity.getRunDto("run-steps");
    expect(dto).toMatchObject({
      id: "run-steps",
      threadId: MAIN_THREAD_ID,
      title: "周报整理",
      activitySummary: "整理周报",
      summary: "已完成整理",
      status: "completed",
      runKind: "chat",
    });
    expect(dto.steps).toHaveLength(1);
    expect(dto.steps[0]).toMatchObject({
      runId: "run-steps",
      kind: "model",
      status: "completed",
      model: "claude-sonnet-4-5",
    });

    expect(() => fixture.activity.getRunDto("missing-run")).toThrowError(
      expect.objectContaining({ code: "RUN_NOT_FOUND", status: 404 }),
    );
    expect(fixture.activity.getActiveRunRow(MAIN_THREAD_ID)).toBeUndefined();
    expect(fixture.activity.hasActiveRun(MAIN_THREAD_ID)).toBe(false);
  });

  it("projects Thread state, groups activities by day and broadcasts live projections", () => {
    const side = fixture.threadStore.createSideThread("项目讨论");
    const now = fixture.nowMs();
    fixture.handle.db
      .insert(messages)
      .values({
        threadId: side.id,
        role: "owner",
        content: "帮我整理项目计划",
        status: "complete",
        runId: null,
        toolCallId: null,
        toolName: null,
        toolCalls: null,
        createdAt: now,
        updatedAt: now,
      })
      .run();
    insertRun(fixture, {
      id: "run-day1",
      threadId: side.id,
      status: "completed",
      title: "昨天任务",
      createdAt: Date.parse("2026-06-01T09:00:00.000Z"),
      startedAt: Date.parse("2026-06-01T09:00:00.000Z"),
      completedAt: Date.parse("2026-06-01T09:01:00.000Z"),
    });
    insertRun(fixture, {
      id: "run-day2",
      status: "running",
      title: "今天任务",
      statusPhrase: "检索中…",
      createdAt: Date.parse("2026-06-02T10:00:00.000Z"),
      startedAt: Date.parse("2026-06-02T10:00:00.000Z"),
    });
    fixture.sentinel.approvals.create({
      runId: "run-day2",
      threadId: MAIN_THREAD_ID,
      toolCallId: "call-1",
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

    const state = fixture.activity.getThreadState(MAIN_THREAD_ID);
    expect(state.thread.id).toBe(MAIN_THREAD_ID);
    expect(state.activeRun?.id).toBe("run-day2");
    expect(state.latestRun?.id).toBe("run-day2");
    expect(state.approvals).toHaveLength(1);
    expect(fixture.activity.getMainChatState().thread.id).toBe(MAIN_THREAD_ID);
    const sideState = fixture.activity.getThreadState(side.id);
    expect(sideState.latestRun?.id).toBe("run-day1");
    expect(sideState.messages[0]?.content).toBe("帮我整理项目计划");

    const all = fixture.activity.listActivities();
    expect(all.groups.map((group) => group.date)).toEqual([
      "2026-06-02",
      "2026-06-01",
    ]);
    expect(all.groups[0]?.activities[0]).toMatchObject({
      runId: "run-day2",
      threadTitle: "Main Chat",
      title: "今天任务",
    });
    const sideOnly = fixture.activity.listActivities({ threadId: side.id });
    expect(sideOnly.groups.flatMap((group) => group.activities)).toHaveLength(1);
    expect(sideOnly.groups[0]?.activities[0]?.runId).toBe("run-day1");
    expect(
      fixture.activity
        .listActivities({ limit: 1 })
        .groups.flatMap((group) => group.activities),
    ).toHaveLength(1);

    fixture.events.length = 0;
    fixture.activity.emitRunUpdated("run-day2");
    fixture.activity.emitActivityUpdated("run-day2");
    expect(fixture.events[0]).toMatchObject({
      type: "run.updated",
      threadId: MAIN_THREAD_ID,
      run: { id: "run-day2", status: "running" },
    });
    expect(fixture.events[1]).toMatchObject({
      type: "activity.updated",
      threadId: MAIN_THREAD_ID,
      activity: { runId: "run-day2", threadTitle: "Main Chat" },
    });
  });
});

describe("Ticket 04 v10 RunQueueManager", () => {
  let fixture: Fixture;

  beforeEach(() => {
    fixture = createFixture();
  });

  afterEach(() => {
    fixture.queue.close();
    fixture.handle.close();
  });

  it("enqueues owner messages, steering, routine Runs and heartbeat Runs", () => {
    const side = fixture.threadStore.createSideThread();
    const sent = fixture.queue.sendOwnerMessage(side.id, "帮我整理甜点食谱");
    expect(sent.steering).toBe(false);
    expect(sent.run).toMatchObject({
      threadId: side.id,
      status: "queued",
      runKind: "chat",
    });
    expect(fixture.scheduledRunIds).toEqual([sent.run.id]);
    expect(fixture.scheduleSideTitleRefinement).toHaveBeenCalledWith(
      expect.objectContaining({
        threadId: side.id,
        content: "帮我整理甜点食谱",
        runId: sent.run.id,
      }),
    );

    const steered = fixture.queue.sendOwnerMessage(
      side.id,
      "再补充低糖版本",
    );
    expect(steered.steering).toBe(true);
    expect(steered.run.id).toBe(sent.run.id);
    expect(fixture.scheduledRunIds).toEqual([sent.run.id]);
    const steeringRows = fixture.handle.db
      .select()
      .from(runSteering)
      .where(eq(runSteering.runId, sent.run.id))
      .all();
    expect(steeringRows).toHaveLength(1);
    expect(steeringRows[0]?.content).toBe("再补充低糖版本");
    expect(steeringRows[0]?.status).toBe("pending");

    const routine = {
      id: "routine-1",
      name: "Morning report",
      scheduleType: "cron" as const,
      cronExpression: "0 8 * * *",
      runAt: null,
      timezone: null,
      instruction: "Summarize inbox",
      threadId: side.id,
      enabled: true,
      consecutiveFailures: 0,
      failureThreshold: 3,
      pausedReason: null,
      lastRunId: null,
      lastRunAt: null,
      lastStatus: null,
      lastError: null,
      nextRunAt: null,
      completedAt: null,
      createdAt: fixture.nowMs(),
      updatedAt: fixture.nowMs(),
    };
    fixture.handle.db
      .insert(routines)
      .values(routine as typeof routines.$inferInsert)
      .run();
    const routineRun = fixture.queue.startRoutineRun({
      routineId: routine.id,
      routineName: routine.name,
      threadId: side.id,
      instruction: "Summarize inbox",
    });
    expect(routineRun).toMatchObject({
      threadId: side.id,
      routineId: routine.id,
      runKind: "routine",
    });
    expect(fixture.scheduledRunIds).toEqual([sent.run.id, routineRun.id]);

    const heartbeatRun = fixture.queue.startHeartbeatRun({
      instruction: "Check heartbeat",
      content: "- [ ] Send report",
    });
    expect(heartbeatRun).toMatchObject({
      threadId: MAIN_THREAD_ID,
      runKind: "heartbeat",
      title: "Heartbeat",
    });
    expect(fixture.scheduledRunIds).toContain(heartbeatRun.id);
    const heartbeatMessage = fixture.handle.db
      .select()
      .from(messages)
      .where(eq(messages.runId, heartbeatRun.id))
      .get();
    expect(heartbeatMessage?.content).toContain("[Heartbeat]");
    expect(heartbeatMessage?.content).toContain("- [ ] Send report");
  });

  it("pauses and cancels Runs with approval cancellation, proxy token revocation and controller aborts", () => {
    const now = fixture.nowMs();
    insertRun(fixture, { id: "run-cancel", status: "running", title: "Cancel me" });
    insertRun(fixture, { id: "run-pause", status: "waiting_approval", title: "Pause me" });
    const approval = fixture.sentinel.approvals.create({
      runId: "run-cancel",
      threadId: MAIN_THREAD_ID,
      toolCallId: "call-cancel",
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
    const controller = fixture.queue.attachController("run-cancel");
    fixture.sentinel.issueRunProxyToken("run-cancel");
    fixture.sentinel.issueRunProxyToken("run-pause");
    const terminalEvents: Array<Record<string, unknown>> = [];
    const unsubscribe = fixture.queue.registerRunTerminalListener((event) => {
      terminalEvents.push(event as unknown as Record<string, unknown>);
    });

    const cancelled = fixture.queue.cancelRun("run-cancel");
    expect(cancelled.status).toBe("cancelled");
    expect(controller.signal.aborted).toBe(true);
    expect(fixture.sentinel.approvals.get(approval.id)?.status).toBe(
      "cancelled",
    );
    expect(fixture.sentinel.runProxyAuth.hasToken("run-cancel")).toBe(false);
    expect(fixture.stoppedTakeovers).toContain("run-cancel");
    expect(fixture.canceledApprovals).toEqual([{ runId: "run-cancel", now }]);
    expect(terminalEvents).toEqual([
      expect.objectContaining({
        runId: "run-cancel",
        status: "cancelled",
      }),
    ]);
    expect(
      fixture.events.some(
        (event) =>
          event.type === "run.updated" &&
          (event.run as { status?: string } | undefined)?.status === "cancelled",
      ),
    ).toBe(true);

    const paused = fixture.queue.pauseRun("run-pause");
    expect(paused.status).toBe("paused");
    expect(fixture.sentinel.runProxyAuth.hasToken("run-pause")).toBe(false);
    expect(terminalEvents[1]).toMatchObject({
      runId: "run-pause",
      status: "paused",
    });
    expect(fixture.queue.pauseRun("run-pause").status).toBe("paused");
    expect(() => fixture.queue.cancelRun("run-pause")).toThrowError(
      expect.objectContaining({ code: "RUN_NOT_ACTIVE", status: 409 }),
    );
    expect(() => fixture.queue.cancelRun("missing-run")).toThrowError(
      expect.objectContaining({ code: "RUN_NOT_FOUND", status: 404 }),
    );
    unsubscribe();
    fixture.queue.releaseController("run-cancel");
  });

  it("cleans up deleted thread Runs and closes active controllers with proxy revocation", () => {
    const now = fixture.nowMs();
    const side = fixture.threadStore.createSideThread("Delete me");
    insertRun(fixture, {
      id: "run-side",
      threadId: side.id,
      status: "waiting_approval",
      title: "Side work",
    });
    const approval = fixture.sentinel.approvals.create({
      runId: "run-side",
      threadId: side.id,
      toolCallId: "call-side",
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
    const sideController = fixture.queue.attachController("run-side");
    fixture.sentinel.issueRunProxyToken("run-side");

    fixture.queue.cleanupThreadRuns(side.id, now + 100);
    expect(sideController.signal.aborted).toBe(true);
    expect(fixture.sentinel.approvals.get(approval.id)?.status).toBe(
      "cancelled",
    );
    expect(fixture.sentinel.runProxyAuth.hasToken("run-side")).toBe(false);

    const deleting = fixture.threadStore.createSideThread("Delete me too");
    insertRun(fixture, {
      id: "run-deleting",
      threadId: deleting.id,
      status: "running",
      title: "Deleting",
    });
    const deletingController = fixture.queue.attachController("run-deleting");
    fixture.sentinel.issueRunProxyToken("run-deleting");
    fixture.threadStore.deleteThread(deleting.id);
    expect(deletingController.signal.aborted).toBe(true);
    expect(fixture.sentinel.runProxyAuth.hasToken("run-deleting")).toBe(
      false,
    );

    insertRun(fixture, { id: "run-open", status: "running", title: "Open" });
    const openController = fixture.queue.attachController("run-open");
    fixture.sentinel.issueRunProxyToken("run-open");
    fixture.queue.close();
    expect(openController.signal.aborted).toBe(true);
    expect(fixture.sentinel.runProxyAuth.hasToken("run-open")).toBe(false);
  });

  it("consumes pending steering into ordered ledger steps and tracks remaining count", () => {
    insertRun(fixture, { id: "run-steer", status: "running", title: "Steer" });
    const now = fixture.nowMs();
    for (const content of ["先查 A", "再查 B"]) {
      fixture.handle.db
        .insert(runSteering)
        .values({
          runId: "run-steer",
          messageId: 1,
          content,
          status: "pending",
          createdAt: now,
          consumedAt: null,
        })
        .run();
    }
    expect(fixture.queue.pendingSteeringCount("run-steer")).toBe(2);
    const outcome = fixture.queue.consumePendingSteering("run-steer", 0);
    expect(outcome).toEqual({ count: 2, nextStepIndex: 2 });
    expect(fixture.queue.pendingSteeringCount("run-steer")).toBe(0);
    const rows = fixture.handle.db
      .select()
      .from(runSteering)
      .where(eq(runSteering.runId, "run-steer"))
      .all();
    expect(rows.every((row) => row.status === "consumed")).toBe(true);
    const steps = fixture.runSteps.list("run-steer");
    expect(steps.map((step) => [step.stepIndex, step.kind, step.detail])).toEqual([
      [0, "steering", "先查 A"],
      [1, "steering", "再查 B"],
    ]);
    expect(
      fixture.events.filter((event) => event.type === "run.step"),
    ).toHaveLength(2);
  });

  it("tracks status phrases, budget ceilings and terminal failures", () => {
    insertRun(fixture, {
      id: "run-status",
      status: "running",
      title: "Status",
    });
    const terminalEvents: Array<Record<string, unknown>> = [];
    fixture.queue.registerRunTerminalListener((event) => {
      terminalEvents.push(event as unknown as Record<string, unknown>);
    });
    fixture.events.length = 0;
    fixture.queue.updateRunStatusPhrase("run-status", "  检索资料…  ");
    expect(fixture.getRunRow("run-status")?.statusPhrase).toBe("检索资料…");
    expect(fixture.events).toHaveLength(1);
    fixture.queue.updateRunStatusPhrase("run-status", "检索资料…");
    fixture.queue.updateRunStatusPhrase("run-status", "   ");
    expect(fixture.events).toHaveLength(1);

    fixture.queue.markRunBudgetExceeded(
      "run-status",
      "Run budget limit reached",
      "max_cost_run",
    );
    expect(fixture.getRunRow("run-status")).toMatchObject({
      status: "budget_exceeded",
      error: "Run budget limit reached",
    });
    expect(fixture.notifications.notifyBudgetExceeded).toHaveBeenCalledWith({
      runId: "run-status",
      threadId: MAIN_THREAD_ID,
      message: "Run budget limit reached",
    });
    expect(terminalEvents.at(-1)).toMatchObject({
      runId: "run-status",
      status: "budget_exceeded",
      budgetKind: "max_cost_run",
    });

    insertRun(fixture, { id: "run-fail", status: "running", title: "Fail" });
    fixture.runSteps.insert({
      runId: "run-fail",
      kind: "model",
      status: "running",
      provider: "anthropic",
      model: "claude-sonnet-4-5",
      detail: null,
      startedAt: fixture.nowMs(),
    });
    fixture.queue.failRun("run-fail", "Upstream gateway unavailable");
    expect(fixture.getRunRow("run-fail")).toMatchObject({
      status: "failed",
      error: "Upstream gateway unavailable",
    });
    expect(terminalEvents.at(-1)).toMatchObject({
      runId: "run-fail",
      status: "failed",
    });
  });
});
