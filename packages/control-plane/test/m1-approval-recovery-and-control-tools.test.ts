import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { eq } from "drizzle-orm";
import {
  MAIN_THREAD_ID,
  type ApprovalDto,
  type RunDto,
  type RunStatus,
} from "@muse/shared";
import { z } from "zod";
import {
  NOTHING_TO_DO_TOOL_NAME,
  REACT_TO_USER_MESSAGE_TOOL_NAME,
  createBuiltinControlTools,
  createNothingToDoTool,
  createReactToUserMessageTool,
} from "../src/agent/control-tools.js";
import { AgentToolRegistry } from "../src/agent/tools.js";
import { createControlPlane, type ControlPlane } from "../src/app.js";
import { ApprovalCoordinator } from "../src/chat/approval-coordinator.js";
import { RunControlOps } from "../src/chat/run-control-ops.js";
import type { RunRow } from "../src/chat/run-model.js";
import { RunStepLedger } from "../src/chat/run-step-ledger.js";
import type { SubagentExecutor } from "../src/chat/subagent-executor.js";
import type { TakeoverController } from "../src/chat/takeover-controller.js";
import { ThreadStore } from "../src/chat/thread-store.js";
import { approvalExpiredFailure } from "../src/chat/tool-call-approval-ops.js";
import { ToolCallCoordinator } from "../src/chat/tool-call-coordinator.js";
import type { ToolExecutionService } from "../src/chat/tool-execution.js";
import { openDatabase, type DatabaseHandle } from "../src/db/client.js";
import { messages, runs } from "../src/db/schema.js";
import { AppError } from "../src/errors.js";
import type { RealtimeHub } from "../src/realtime/hub.js";
import { SentinelService } from "../src/sentinel/service.js";
import { UsageService } from "../src/usage/service.js";
import {
  createTempDir,
  sessionCookieFrom,
  startHttpServer,
  TEST_MASTER_KEY,
  TEST_OWNER_PASSWORD,
  type RunningServer,
  type TempDir,
} from "./helpers.js";
import {
  ScriptedLlmGateway,
  streamText,
  toolCallStream,
} from "./scripted-gateway.js";
import { createFakeClock } from "./sentinel-helpers.js";
import { connectRealtime } from "./ws-helpers.js";

const BASE_NOW = Date.parse("2026-12-31T08:00:00.000Z");

function createApprovalUnitFixture() {
  let now = BASE_NOW;
  const clock = () => new Date(now);
  const handle: DatabaseHandle = openDatabase({ dbPath: ":memory:" });
  const events: Array<Record<string, unknown>> = [];
  const realtime = {
    broadcast: (event: Record<string, unknown>) => {
      events.push(event);
    },
  } as unknown as RealtimeHub;
  new ThreadStore({ db: handle.db, clock, realtime }).ensureMainThread();
  const sentinel = new SentinelService(handle.db, { clock });
  const usage = new UsageService({ db: handle.db, clock, defaultMaxSteps: 20 });
  const tools = new AgentToolRegistry([
    {
      name: "send_notice",
      description: "Send external notice",
      paramsSchema: z.object({ body: z.string().min(1) }),
      buildAction: (params) => ({
        kind: "tool",
        target: "external_notice",
        method: "send_notice",
        params,
        access: "write",
      }),
      execute: async () => ({ sent: true }),
    },
  ]);
  const getRunRow = (runId: string): RunRow | undefined =>
    handle.db.select().from(runs).where(eq(runs.id, runId)).get();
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
    runKind: "chat",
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
  const terminalEvents: Array<{ runId: string; status: string }> = [];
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
    scheduleRun: () => undefined,
  });
    return {
      handle,
      clock,
      realtime,
      tools,
      nowMs: () => now,
      advance: (ms: number) => {
        now += ms;
      },
      events,
      sentinel,
      coordinator,
      terminalEvents,
      getRunRow,
    };
}

describe("M1 Slice 1: Graceful Approval Expiry Recovery", () => {
  let fixture: ReturnType<typeof createApprovalUnitFixture>;

  beforeEach(() => {
    fixture = createApprovalUnitFixture();
  });

  afterEach(() => {
    fixture.coordinator.close();
    fixture.handle.close();
  });

  it("formats approvalExpiredFailure with decision='expired' and approvalId", () => {
    const sample = {
      id: "apr-expired-1",
      status: "expired",
    } as ApprovalDto;
    const failure = approvalExpiredFailure(sample);
    expect(failure).toEqual({
      status: "failed",
      content: JSON.stringify({
        error: "Approval expired before the Owner responded",
        decision: "expired",
        approvalId: "apr-expired-1",
      }),
      error: "Approval expired before the Owner responded",
    });
  });

  it("keeps waiting_approval Run alive and resolves waiter when waitForApproval sets resumeOnExpiry", async () => {
    fixture.handle.db
      .insert(runs)
      .values({
        id: "run-live-expiry",
        threadId: MAIN_THREAD_ID,
        status: "waiting_approval",
        title: "Live expiry test",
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
        startedAt: fixture.nowMs(),
        completedAt: null,
      })
      .run();
    const approval = fixture.sentinel.approvals.create({
      runId: "run-live-expiry",
      threadId: MAIN_THREAD_ID,
      toolCallId: "call-live-1",
      toolName: "send_notice",
      action: {
        kind: "tool",
        target: "external_notice",
        method: "send_notice",
        params: { body: "hello" },
        access: "write",
      },
      createdAt: fixture.nowMs(),
      expiresAt: fixture.nowMs() + 5_000,
    });

    const waiting = fixture.coordinator.waitForApproval(approval.id, {
      resumeOnExpiry: true,
    });
    fixture.advance(5_001);
    const expired = fixture.coordinator.expireDueApprovals();

    expect(expired.map((item) => item.id)).toEqual([approval.id]);
    await expect(waiting).resolves.toMatchObject({
      id: approval.id,
      status: "expired",
    });
    expect(fixture.getRunRow("run-live-expiry")).toMatchObject({
      status: "waiting_approval",
      error: null,
      completedAt: null,
    });
    expect(fixture.terminalEvents).toEqual([]);
    expect(fixture.events).toContainEqual(
      expect.objectContaining({
        type: "approval.updated",
        approval: expect.objectContaining({
          id: approval.id,
          status: "expired",
        }),
      }),
    );
  });

  it("does not cancel waiting_approval Run when another approval for the same runId has an active resumeOnExpiry waiter", async () => {
    fixture.handle.db
      .insert(runs)
      .values({
        id: "run-sibling-expiry",
        threadId: MAIN_THREAD_ID,
        status: "waiting_approval",
        title: "Concurrent approval test",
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
        startedAt: fixture.nowMs(),
        completedAt: null,
      })
      .run();

    const liveApproval = fixture.sentinel.approvals.create({
      runId: "run-sibling-expiry",
      threadId: MAIN_THREAD_ID,
      toolCallId: "call-live-sib",
      toolName: "send_notice",
      action: {
        kind: "tool",
        target: "external_notice",
        method: "send_notice",
        params: { body: "first" },
        access: "write",
      },
      createdAt: fixture.nowMs(),
      expiresAt: fixture.nowMs() + 10_000,
    });
    const proxyApproval = fixture.sentinel.approvals.create({
      runId: "run-sibling-expiry",
      threadId: MAIN_THREAD_ID,
      toolCallId: null,
      toolName: "proxy_http",
      action: {
        kind: "http",
        target: "api.example.com",
        method: "POST",
        path: "/v1",
        params: {},
        access: "write",
      },
      createdAt: fixture.nowMs(),
      expiresAt: fixture.nowMs() + 5_000,
    });

    const liveWaiter = fixture.coordinator.waitForApproval(liveApproval.id, {
      resumeOnExpiry: true,
    });
    // Proxy approval expires first while liveApproval still has an active resumeOnExpiry waiter
    fixture.advance(5_001);
    const expiredFirst = fixture.coordinator.expireDueApprovals();
    expect(expiredFirst.map((a) => a.id)).toEqual([proxyApproval.id]);
    expect(fixture.getRunRow("run-sibling-expiry")?.status).toBe("waiting_approval");
    expect(fixture.terminalEvents).toEqual([]);

    // Now expire the live waiter too — still kept alive for graceful recovery
    fixture.advance(5_000);
    const expiredSecond = fixture.coordinator.expireDueApprovals();
    expect(expiredSecond.map((a) => a.id)).toEqual([liveApproval.id]);
    await expect(liveWaiter).resolves.toMatchObject({
      id: liveApproval.id,
      status: "expired",
    });
    expect(fixture.getRunRow("run-sibling-expiry")?.status).toBe("waiting_approval");
    expect(fixture.terminalEvents).toEqual([]);
  });

  it("records expired/denied tool failure and continues when a sibling already resumed the Run to running", async () => {
    fixture.handle.db
      .insert(runs)
      .values({
        id: "run-sibling-resumed",
        threadId: MAIN_THREAD_ID,
        status: "running",
        title: "Sibling resumed test",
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
        startedAt: fixture.nowMs(),
        completedAt: null,
      })
      .run();

    const recordedResults: Array<{ toolCallId: string; content: string }> = [];
    const runSteps = new RunStepLedger({
      db: fixture.handle.db,
      realtime: fixture.realtime,
      getRunRow: fixture.getRunRow,
    });
    const toolExecution: Pick<
      ToolExecutionService,
      "recordToolResultMessage" | "executeSafely" | "recordOutcome"
    > = {
      recordToolResultMessage: (input) => {
        recordedResults.push({ toolCallId: input.toolCallId, content: input.content });
      },
      executeSafely: async () => ({ ok: true, output: '{"ok":true}', rawResult: { ok: true } }),
      recordOutcome: () => ({ stopped: false }),
    };
    const toolCalls = new ToolCallCoordinator({
      db: fixture.handle.db,
      clock: fixture.clock,
      tools: fixture.tools,
      sentinel: fixture.sentinel,
      realtime: fixture.realtime,
      approvals: fixture.coordinator,
      takeover: { waitForRunResume: async () => undefined } as unknown as TakeoverController,
      toolExecution,
      subagents: {
        runConcurrentToolBatch: async () => undefined,
        setStatusPhrase: () => undefined,
      } as unknown as SubagentExecutor,
      runSteps,
      getRunRow: fixture.getRunRow,
      updateRunStatusPhrase: () => undefined,
      emitRunUpdated: () => undefined,
      isClosed: () => false,
    });

    const controller = new AbortController();
    const pendingHandle = toolCalls.handleToolCalls({
      runId: "run-sibling-resumed",
      threadId: MAIN_THREAD_ID,
      toolCalls: [
        { id: "tc-sib-1", name: "send_notice", arguments: { body: "expired one" } },
        { id: "tc-sib-2", name: "send_notice", arguments: { body: "denied two" } },
      ],
      nextStepIndex: 0,
      controller,
    });

    // Wait for first approval to be created, simulate sibling resuming Run to "running", then expire it
    await new Promise((r) => setTimeout(r, 10));
    const pending1 = fixture.sentinel.approvals.list({ status: "pending" });
    expect(pending1).toHaveLength(1);
    fixture.handle.db
      .update(runs)
      .set({ status: "running" })
      .where(eq(runs.id, "run-sibling-resumed"))
      .run();
    fixture.advance(60_001);
    fixture.coordinator.expireDueApprovals();

    // Wait for second approval, simulate sibling resuming Run to "running", then deny it
    await new Promise((r) => setTimeout(r, 10));
    const pending2 = fixture.sentinel.approvals.list({ status: "pending" });
    expect(pending2).toHaveLength(1);
    fixture.handle.db
      .update(runs)
      .set({ status: "running" })
      .where(eq(runs.id, "run-sibling-resumed"))
      .run();
    fixture.coordinator.decideApproval(pending2[0]!.id, {
      action: "deny",
      feedback: "Skip second notice",
    });

    await pendingHandle;

    expect(recordedResults).toHaveLength(2);
    expect(JSON.parse(recordedResults[0]!.content)).toMatchObject({
      decision: "expired",
      approvalId: pending1[0]!.id,
    });
    expect(JSON.parse(recordedResults[1]!.content)).toMatchObject({
      decision: "denied",
      feedback: "Skip second notice",
    });
  });
});

interface LiveHarness {
  temp: TempDir;
  cp: ControlPlane;
  server: RunningServer;
  cookie: string;
  gateway: ScriptedLlmGateway;
}

async function waitUntil<T>(
  check: () => Promise<T | null | undefined | false> | T | null | undefined | false,
  timeoutMs = 5_000,
): Promise<T> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    const value = await check();
    if (value) return value;
    await new Promise((resolve) => setTimeout(resolve, 15));
  }
  throw new Error("Timed out waiting for condition");
}

async function createLiveHarness(): Promise<LiveHarness> {
  const temp = await createTempDir("m1-control-tools");
  const clock = createFakeClock("2026-12-31T09:00:00.000Z");
  const gateway = new ScriptedLlmGateway();
  const cp = createControlPlane({
    dataDir: temp.dir,
    masterKey: TEST_MASTER_KEY,
    sandboxUrl: null,
    clock: clock.clock,
    llmGateway: gateway,
    tools: createBuiltinControlTools(),
    approvalSweepIntervalMs: 0,
    heartbeatSweepIntervalMs: 0,
    routineSweepIntervalMs: 0,
    eventHookSweepIntervalMs: 0,
  });
  const server = await startHttpServer(cp.app);
  const setup = await fetch(`${server.url}/api/auth/setup`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ password: TEST_OWNER_PASSWORD }),
  });
  expect(setup.status).toBe(201);
  const cookie = sessionCookieFrom(setup);
  cp.models.setProviderKey("anthropic", "sk-ant-m1-test-key");
  cp.models.setRoute("reasoning", "anthropic", "claude-sonnet-4-5");
  return { temp, cp, server, cookie, gateway };
}

describe("M1 Slice 2: nothing_to_do / muse_nothing_to_do Control Tool", () => {
  let live: LiveHarness | null = null;

  afterEach(async () => {
    await live?.server.close();
    live?.cp.close();
    await live?.temp.cleanup();
    live = null;
  });

  it("exports builtin control tools with aliases, schema limits and Sentinel allow action", () => {
    const builtin = createBuiltinControlTools();
    expect(builtin.map((tool) => tool.name)).toEqual([
      "spawn_subagent",
      "present_options",
      "nothing_to_do",
      "muse_nothing_to_do",
      "react_to_user_message",
      "muse_react_to_user_message",
    ]);

    const tool = createNothingToDoTool();
    const alias = createNothingToDoTool("muse_nothing_to_do");
    expect(tool.name).toBe(NOTHING_TO_DO_TOOL_NAME);
    expect(alias.name).toBe("muse_nothing_to_do");
    expect(tool.buildAction({ reason: "Quiet night" })).toEqual({
      kind: "tool",
      target: "agent",
      method: "nothing_to_do",
      access: "read",
      params: { reason: "Quiet night" },
    });
    expect(alias.buildAction({})).toEqual({
      kind: "tool",
      target: "agent",
      method: "nothing_to_do",
      access: "read",
      params: {},
    });

    const registry = new AgentToolRegistry([tool, alias]);
    expect(registry.validate("nothing_to_do", {}).ok).toBe(true);
    expect(registry.validate("nothing_to_do", { reason: "All clear" }).ok).toBe(
      true,
    );
    expect(
      registry.validate("nothing_to_do", { reason: "x".repeat(501) }).ok,
    ).toBe(false);
  });

  it("throws ToolExecutionError when nothing_to_do is called without markNothingToDo context", async () => {
    const tool = createNothingToDoTool();
    await expect(
      tool.execute(
        { reason: "No context" },
        {
          runId: "run-no-silent-ctx",
          threadId: MAIN_THREAD_ID,
          toolCallId: "call-no-silent-ctx",
          signal: new AbortController().signal,
        },
      ),
    ).rejects.toThrowError("nothing_to_do is not available in this context");
  });

  it("suppresses notifications and noisy [NO_ACTION] assistant messages for silent Heartbeat Runs", async () => {
    live = await createLiveHarness();
    const notifySpy = vi.spyOn(live.cp.notifications, "notifyRunCompleted");
    live.gateway.enqueue(
      toolCallStream([
        {
          id: "call-silent-1",
          name: "nothing_to_do",
          arguments: { reason: "No new checklist items" },
        },
      ]),
    );
    live.gateway.enqueue(streamText(["[NO_ACTION]"]));

    const socket = await connectRealtime(live.server.url, live.cookie);
    const seenAssistantEvents: Array<Record<string, unknown>> = [];
    try {
      const run = live.cp.chat.startHeartbeatRun({
        instruction: "Check HEARTBEAT.md",
        content: "- [ ] Check inbox",
      });
      await waitUntil(() => {
        const current = live!.cp.chat.getRun(run.id);
        return current.status === "completed" ? current : null;
      });
      await live.cp.notifications.flush();

      expect(notifySpy).not.toHaveBeenCalled();
      const state = live.cp.chat.getThreadState(MAIN_THREAD_ID);
      const assistantMessages = state.messages.filter(
        (msg) => msg.role === "assistant",
      );
      expect(assistantMessages).toEqual([]);
      for (const evt of socket.events) {
        if (
          (evt.type === "thread.message.created" &&
            evt.message.role === "assistant") ||
          evt.type === "thread.message.delta"
        ) {
          seenAssistantEvents.push(evt as unknown as Record<string, unknown>);
        }
      }
      expect(seenAssistantEvents).toEqual([]);

      // Subsequent normal Run is unaffected after finally cleanup.
      live.gateway.enqueue(streamText(["Found 2 urgent reminders."]));
      const normal = live.cp.chat.sendOwnerMessage(
        MAIN_THREAD_ID,
        "Any updates?",
      );
      await waitUntil(() => {
        const current = live!.cp.chat.getRun(normal.run.id);
        return current.status === "completed" ? current : null;
      });
      expect(notifySpy).toHaveBeenCalledTimes(1);
      const afterState = live.cp.chat.getThreadState(MAIN_THREAD_ID);
      expect(afterState.messages.map((msg) => msg.content)).toContain(
        "Found 2 urgent reminders.",
      );
    } finally {
      await socket.close();
    }
  });

  it("cleans up pre-tool [NO_ACTION] text when muse_nothing_to_do runs, while preserving substantive prose", async () => {
    live = await createLiveHarness();
    const notifySpy = vi.spyOn(live.cp.notifications, "notifyRunCompleted");
    const side = live.cp.chat.createSideThread("Silent check");

    // Case A: model streamed "[NO_ACTION]" before calling muse_nothing_to_do
    live.gateway.enqueue(
      toolCallStream(
        [
          {
            id: "call-alias-silent",
            name: "muse_nothing_to_do",
            arguments: { reason: "Nothing new" },
          },
        ],
        { chunks: ["[NO_ACTION]"] },
      ),
    );
    live.gateway.enqueue(streamText([""]));
    const first = live.cp.chat.sendOwnerMessage(side.id, "Check feeds");
    await waitUntil(() => {
      const current = live!.cp.chat.getRun(first.run.id);
      return current.status === "completed" ? current : null;
    });
    expect(notifySpy).not.toHaveBeenCalled();
    expect(
      live.cp.chat
        .getThreadState(side.id)
        .messages.filter((msg) => msg.role === "assistant"),
    ).toEqual([]);

    // Case B: model streamed substantive text before calling nothing_to_do
    live.gateway.enqueue(
      toolCallStream(
        [
          {
            id: "call-prose-silent",
            name: "nothing_to_do",
            arguments: { reason: "Archived quietly" },
          },
        ],
        { chunks: ["Archived 2 duplicate newsletters quietly."] },
      ),
    );
    live.gateway.enqueue(streamText(["[NO_ACTION]"]));
    const second = live.cp.chat.sendOwnerMessage(side.id, "Clean inbox");
    await waitUntil(() => {
      const current = live!.cp.chat.getRun(second.run.id);
      return current.status === "completed" ? current : null;
    });
    expect(notifySpy).not.toHaveBeenCalled();
    const assistantContents = live.cp.chat
      .getThreadState(side.id)
      .messages.filter((msg) => msg.role === "assistant")
      .map((msg) => msg.content);
    expect(assistantContents).toEqual([
      "Archived 2 duplicate newsletters quietly.",
    ]);
  });

  it("suppresses Routine Run completion notifications when nothing_to_do is invoked", async () => {
    live = await createLiveHarness();
    const notifySpy = vi.spyOn(live.cp.notifications, "notifyRunCompleted");
    const routine = live.cp.routines.create({
      name: "Inbox digest",
      instruction: "Check inbox and report only urgent items.",
      cronExpression: "0 * * * *",
      threadId: MAIN_THREAD_ID,
    });
    live.gateway.enqueue(
      toolCallStream([
        {
          id: "call-routine-silent",
          name: "nothing_to_do",
          arguments: { reason: "No urgent emails" },
        },
      ]),
    );
    live.gateway.enqueue(streamText([""]));

    const run = live.cp.chat.startRoutineRun({
      routineId: routine.id,
      routineName: routine.name,
      threadId: MAIN_THREAD_ID,
      instruction: routine.instruction,
    });
    await waitUntil(() => {
      const current = live!.cp.chat.getRun(run.id);
      return current.status === "completed" ? current : null;
    });
    await live.cp.notifications.flush();
    expect(notifySpy).not.toHaveBeenCalled();
    expect(
      live.cp.chat
        .getThreadState(MAIN_THREAD_ID)
        .messages.filter((msg) => msg.role === "assistant"),
    ).toEqual([]);
  });
});

describe("M1 Slice 3: react_to_user_message / muse_react_to_user_message Control Tool", () => {
  let live: LiveHarness | null = null;

  afterEach(async () => {
    await live?.server.close();
    live?.cp.close();
    await live?.temp.cleanup();
    live = null;
  });

  it("validates emoji/messageId schema and produces default-allowed Sentinel write action", () => {
    const tool = createReactToUserMessageTool();
    const alias = createReactToUserMessageTool("muse_react_to_user_message");
    expect(tool.name).toBe(REACT_TO_USER_MESSAGE_TOOL_NAME);
    expect(alias.name).toBe("muse_react_to_user_message");

    const action = tool.buildAction({ emoji: "👍", messageId: 7 });
    expect(action).toEqual({
      kind: "tool",
      target: "agent",
      method: "react_to_user_message",
      access: "write",
      params: { emoji: "👍", messageId: 7 },
    });

    const registry = new AgentToolRegistry([tool, alias]);
    expect(registry.validate("react_to_user_message", { emoji: "  👍  " })).toEqual({
      ok: true,
      data: { emoji: "👍" },
    });
    expect(
      registry.validate("react_to_user_message", { emoji: "🔥", messageId: 3 })
        .ok,
    ).toBe(true);
    expect(
      registry.validate("react_to_user_message", { emoji: "   " }).ok,
    ).toBe(false);
    expect(
      registry.validate("react_to_user_message", { emoji: "a".repeat(33) }).ok,
    ).toBe(false);
    expect(
      registry.validate("react_to_user_message", { emoji: "👍", messageId: 0 })
        .ok,
    ).toBe(false);
    expect(
      registry.validate("react_to_user_message", {
        emoji: "👍",
        messageId: 1.5,
      }).ok,
    ).toBe(false);
  });

  it("reacts to the latest Owner message when messageId is omitted, persists, and broadcasts WS event", async () => {
    live = await createLiveHarness();
    const decision = live.cp.sentinel.evaluate(
      createReactToUserMessageTool().buildAction({ emoji: "👍" }),
    );
    expect(decision.effect).toBe("allow");

    live.gateway.enqueue(
      toolCallStream([
        {
          id: "call-react-latest",
          name: "react_to_user_message",
          arguments: { emoji: "👍" },
        },
      ]),
    );
    live.gateway.enqueue(streamText(["Got it!"]));

    const socket = await connectRealtime(live.server.url, live.cookie);
    try {
      const sent = live.cp.chat.sendOwnerMessage(
        MAIN_THREAD_ID,
        "Please keep an eye on this deployment.",
      );
      const reactionEvent = await socket.waitFor(
        (event) =>
          event.type === "message.reaction.updated" &&
          event.threadId === MAIN_THREAD_ID &&
          event.messageId === sent.message.id,
      );
      await waitUntil(() => {
        const current = live!.cp.chat.getRun(sent.run.id);
        return current.status === "completed" ? current : null;
      });

      expect(reactionEvent).toMatchObject({
        type: "message.reaction.updated",
        threadId: MAIN_THREAD_ID,
        messageId: sent.message.id,
        reactions: [expect.objectContaining({ emoji: "👍" })],
      });

      const followUpToolMsg = live.gateway.requests[1]!.messages.find(
        (message) =>
          message.role === "tool" && message.toolCallId === "call-react-latest",
      );
      expect(JSON.parse(followUpToolMsg!.content)).toMatchObject({
        reacted: true,
        threadId: MAIN_THREAD_ID,
        messageId: sent.message.id,
        emoji: "👍",
        reactions: [expect.objectContaining({ emoji: "👍" })],
      });

      const state = live.cp.chat.getThreadState(MAIN_THREAD_ID);
      const ownerMessage = state.messages.find(
        (message) => message.id === sent.message.id,
      );
      expect(ownerMessage?.reactions.map((item) => item.emoji)).toEqual(["👍"]);
    } finally {
      await socket.close();
    }
  });

  it("supports explicit same-thread messageId via alias and rejects cross-thread messageId", async () => {
    live = await createLiveHarness();
    const sideA = live.cp.chat.createSideThread("Thread A");
    const sideB = live.cp.chat.createSideThread("Thread B");

    const earlier = live.cp.chat.appendMessageToThread({
      threadId: sideA.id,
      role: "owner",
      content: "First message in Thread A",
    });
    const crossThread = live.cp.chat.appendMessageToThread({
      threadId: sideB.id,
      role: "owner",
      content: "Message in Thread B",
    });

    live.gateway.enqueue(
      toolCallStream([
        {
          id: "call-react-explicit",
          name: "muse_react_to_user_message",
          arguments: { emoji: "🔥", messageId: earlier.message.id },
        },
        {
          id: "call-react-cross-thread",
          name: "react_to_user_message",
          arguments: { emoji: "🚨", messageId: crossThread.message.id },
        },
      ]),
    );
    live.gateway.enqueue(streamText(["Reacted to your earlier note."]));

    const latest = live.cp.chat.sendOwnerMessage(
      sideA.id,
      "Second message in Thread A",
    );
    await waitUntil(() => {
      const current = live!.cp.chat.getRun(latest.run.id);
      return current.status === "completed" ? current : null;
    });

    const toolMsgs = live.gateway.requests[1]!.messages.filter(
      (message) => message.role === "tool",
    );
    const explicitResult = JSON.parse(
      toolMsgs.find((m) => m.toolCallId === "call-react-explicit")!.content,
    );
    expect(explicitResult).toMatchObject({
      reacted: true,
      threadId: sideA.id,
      messageId: earlier.message.id,
      emoji: "🔥",
      reactions: [expect.objectContaining({ emoji: "🔥" })],
    });
    const crossResult = JSON.parse(
      toolMsgs.find((m) => m.toolCallId === "call-react-cross-thread")!.content,
    );
    expect(crossResult.error).toMatch(/not found/i);

    const stateA = live.cp.chat.getThreadState(sideA.id);
    expect(
      stateA.messages
        .find((m) => m.id === earlier.message.id)
        ?.reactions.map((r) => r.emoji),
    ).toEqual(["🔥"]);
    expect(
      stateA.messages.find((m) => m.id === latest.message.id)?.reactions,
    ).toEqual([]);
    const stateB = live.cp.chat.getThreadState(sideB.id);
    expect(
      stateB.messages.find((m) => m.id === crossThread.message.id)?.reactions,
    ).toEqual([]);
  });

  it("returns a clean error when react_to_user_message has no Owner message or no reaction context", async () => {
    live = await createLiveHarness();
    const emptySide = live.cp.chat.createSideThread("Empty side thread");
    const tool = createReactToUserMessageTool();

    await expect(
      tool.execute(
        { emoji: "👍" },
        {
          runId: "run-no-ctx",
          threadId: emptySide.id,
          toolCallId: "call-no-ctx",
          signal: new AbortController().signal,
        },
      ),
    ).rejects.toThrowError(/not available in this context/i);

    const threadStore = new ThreadStore({
      db: live.cp.db,
      clock: () => new Date("2026-12-31T09:00:00.000Z"),
      realtime: live.cp.realtime,
    });
    const controlOps = new RunControlOps({
      db: live.cp.db,
      clock: () => new Date("2026-12-31T09:00:00.000Z"),
      realtime: live.cp.realtime,
      threadStore,
      activitySummarizer: {
        completionFor: () => ({
          rawSummary: null,
          summary: null,
          ownerContent: "",
          fallbackTitle: "",
          activitySummary: "",
        }),
        latestAssistantSummary: () => null,
        scheduleRunSummaryRefinement: () => undefined,
      },
    });
    expect(() =>
      controlOps.reactToOwnerMessage({
        threadId: emptySide.id,
        emoji: "👍",
      }),
    ).toThrowError(/No Owner message was found/i);

    // Reject reacting to non-Owner messages (assistant, tool, system) with 400 VALIDATION_ERROR
    const assistantMsg = live.cp.chat.appendMessageToThread({
      threadId: emptySide.id,
      role: "assistant",
      content: "Assistant reply",
    });
    const now = Date.parse("2026-12-31T09:00:00.000Z");
    const toolMsg = live.cp.db
      .insert(messages)
      .values({
        threadId: emptySide.id,
        role: "tool",
        content: '{"ok":true}',
        status: "complete",
        createdAt: now,
        updatedAt: now,
      })
      .returning()
      .get();
    const systemMsg = live.cp.db
      .insert(messages)
      .values({
        threadId: emptySide.id,
        role: "system",
        content: "System notice",
        status: "complete",
        createdAt: now,
        updatedAt: now,
      })
      .returning()
      .get();

    for (const nonOwnerId of [assistantMsg.message.id, toolMsg.id, systemMsg.id]) {
      try {
        controlOps.reactToOwnerMessage({
          threadId: emptySide.id,
          emoji: "👍",
          messageId: nonOwnerId,
        });
        expect.unreachable("expected reactToOwnerMessage to reject non-Owner message");
      } catch (error) {
        expect(error).toBeInstanceOf(AppError);
        expect(error).toMatchObject({
          status: 400,
          code: "VALIDATION_ERROR",
          message: "Can only react to Owner messages",
        });
      }
    }
  });
});
