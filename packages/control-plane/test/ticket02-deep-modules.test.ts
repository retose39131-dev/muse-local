import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  MAIN_THREAD_ID,
  type ThreadCommandResponse,
} from "@muse/shared";
import { eq } from "drizzle-orm";
import { z } from "zod";
import { AgentToolRegistry, ToolExecutionError } from "../src/agent/tools.js";
import { AuthService } from "../src/auth/service.js";
import { ContextCompactor } from "../src/chat/context-compactor.js";
import { ActivitySummarizer } from "../src/chat/activity-summarizer.js";
import {
  SubagentExecutor,
  type SubagentExecutorHost,
} from "../src/chat/subagent-executor.js";
import { toMessageDto } from "../src/chat/run-model.js";
import { RunStepLedger } from "../src/chat/run-step-ledger.js";
import { SlashCommandEngine } from "../src/chat/slash-commands.js";
import { ToolExecutionService } from "../src/chat/tool-execution.js";
import { ModelSettingsService } from "../src/llm/settings.js";
import { RealtimeHub } from "../src/realtime/hub.js";
import { SentinelService } from "../src/sentinel/service.js";
import { openDatabase, type DatabaseHandle } from "../src/db/client.js";
import {
  messages,
  runSteps,
  runSubagents,
  runs,
  threads,
} from "../src/db/schema.js";
import { UsageService } from "../src/usage/service.js";
import { Vault } from "../src/vault/vault.js";
import { TEST_MASTER_KEY } from "./helpers.js";
import {
  ScriptedLlmGateway,
  deferred,
  streamText,
  toolCallStream,
} from "./scripted-gateway.js";

interface Fixture {
  handle: DatabaseHandle;
  clock: () => Date;
  nowMs: () => number;
  gateway: ScriptedLlmGateway;
  models: ModelSettingsService;
  usage: UsageService;
  realtime: RealtimeHub;
  sentinel: SentinelService;
  tools: AgentToolRegistry;
  hasActiveRun: { value: boolean };
}

function createFixture(): Fixture {
  const now = 1_767_225_600_000;
  const clock = () => new Date(now);
  const handle = openDatabase({ dbPath: ":memory:" });
  const vault = new Vault(handle.db, TEST_MASTER_KEY, { clock });
  const models = new ModelSettingsService(handle.db, vault, { clock });
  models.setProviderKey("anthropic", "sk-ant-deep-module-test");
  models.setRoute("reasoning", "anthropic", "claude-sonnet-4-5");
  const usage = new UsageService({
    db: handle.db,
    clock,
    defaultMaxSteps: 20,
  });
  const auth = new AuthService(handle.db, { clock });
  const realtime = new RealtimeHub(auth);
  const sentinel = new SentinelService(handle.db, { clock });
  const gateway = new ScriptedLlmGateway();
  return {
    handle,
    clock,
    nowMs: () => now,
    gateway,
    models,
    usage,
    realtime,
    sentinel,
    tools: new AgentToolRegistry(),
    hasActiveRun: { value: false },
  };
}

function seedThread(fixture: Fixture, id = MAIN_THREAD_ID): void {
  fixture.handle.db
    .insert(threads)
    .values({
      id,
      kind: id === MAIN_THREAD_ID ? "main" : "side",
      title: id === MAIN_THREAD_ID ? "Main Chat" : "Deep module thread",
      pinned: false,
      titleManuallySet: false,
      archived: false,
      createdAt: fixture.nowMs(),
      updatedAt: fixture.nowMs(),
    })
    .run();
}

function insertMessage(
  fixture: Fixture,
  input: {
    threadId?: string;
    role: "owner" | "assistant" | "tool";
    content: string;
    command?: string | null;
  },
): number {
  return fixture.handle.db
    .insert(messages)
    .values({
      threadId: input.threadId ?? MAIN_THREAD_ID,
      role: input.role,
      content: input.content,
      status: "complete",
      runId: null,
      toolCallId: null,
      toolName: null,
      toolCalls: null,
      command: input.command ?? null,
      createdAt: fixture.nowMs(),
      updatedAt: fixture.nowMs(),
    })
    .returning()
    .get().id;
}

function insertRun(
  fixture: Fixture,
  input: {
    id: string;
    threadId?: string;
    status: string;
    title?: string;
    activitySummary?: string | null;
    summary?: string | null;
    triggerMessageId?: number | null;
    createdAt?: number;
    completedAt?: number | null;
  },
): void {
  const createdAt = input.createdAt ?? fixture.nowMs();
  fixture.handle.db
    .insert(runs)
    .values({
      id: input.id,
      threadId: input.threadId ?? MAIN_THREAD_ID,
      status: input.status,
      title: input.title ?? "",
      activitySummary: input.activitySummary ?? null,
      statusPhrase: null,
      summary: input.summary ?? null,
      triggerMessageId: input.triggerMessageId ?? null,
      routineId: null,
      runKind: "chat",
      error: null,
      inputTokens: 0,
      outputTokens: 0,
      createdAt,
      startedAt: input.status === "queued" ? null : createdAt,
      completedAt: input.completedAt ?? (input.status === "completed" ? createdAt + 1_000 : null),
    })
    .run();
}

function createTestSubagentHost(
  fixture: Fixture,
  overrides: Partial<SubagentExecutorHost> = {},
): {
  host: SubagentExecutorHost;
  phrases: string[];
  runUpdates: string[];
  toolCallBatches: Array<Parameters<SubagentExecutorHost["handleToolCalls"]>[0]>;
} {
  let stepIndex = 0;
  const phrases: string[] = [];
  const runUpdates: string[] = [];
  const toolCallBatches: Array<
    Parameters<SubagentExecutorHost["handleToolCalls"]>[0]
  > = [];
  const host: SubagentExecutorHost = {
    isClosed: () => false,
    getRunRow: (runId) =>
      fixture.handle.db.select().from(runs).where(eq(runs.id, runId)).get(),
    waitForRunResume: async () => undefined,
    updateRunStatusPhrase: (_runId, phrase) => {
      phrases.push(phrase);
    },
    emitRunUpdated: (runId) => {
      runUpdates.push(runId);
    },
    peekNextStepIndex: () => stepIndex,
    insertRunStep: (input) => {
      const row = fixture.handle.db
        .insert(runSteps)
        .values({
          runId: input.runId,
          stepIndex: stepIndex++,
          kind: input.kind,
          status: input.status,
          provider: input.provider,
          model: input.model,
          toolName: input.toolName ?? null,
          inputTokens: input.inputTokens ?? null,
          outputTokens: input.outputTokens ?? null,
          detail: input.detail,
          output: input.output ?? null,
          error: input.error ?? null,
          subagentIndex: input.subagentIndex ?? null,
          subagentLabel: input.subagentLabel ?? null,
          iconKind: input.iconKind ?? "model",
          startedAt: input.startedAt,
          completedAt: input.completedAt ?? null,
        })
        .returning()
        .get();
      return row;
    },
    updateRunStep: (stepId, patch) => {
      fixture.handle.db
        .update(runSteps)
        .set(patch)
        .where(eq(runSteps.id, stepId))
        .run();
      return (
        fixture.handle.db
          .select()
          .from(runSteps)
          .where(eq(runSteps.id, stepId))
          .get() ?? null
      );
    },
    emitRunStep: () => undefined,
    markRunBudgetExceeded: () => undefined,
    handleToolCalls: async (input) => {
      toolCallBatches.push(input);
      return { nextStepIndex: input.nextStepIndex + 1 };
    },
    ...overrides,
  };
  return { host, phrases, runUpdates, toolCallBatches };
}

async function collectStream(
  gateway: ScriptedLlmGateway,
  chunks: string[],
): Promise<void> {
  gateway.enqueue(streamText(chunks, { usage: { inputTokens: 10, outputTokens: 4 } }));
}

describe("Ticket 02 deep modules", () => {
  let fixture: Fixture;

  beforeEach(() => {
    fixture = createFixture();
    seedThread(fixture);
  });

  afterEach(() => {
    fixture.handle.close();
  });

  it("ContextCompactor compacts effective context and builds summary-injected conversations", async () => {
    const firstMessageId = insertMessage(fixture, {
      role: "owner",
      content: "First topic",
    });
    const answerMessageId = insertMessage(fixture, {
      role: "assistant",
      content: "Answer one",
    });
    const compactor = new ContextCompactor({
      db: fixture.handle.db,
      clock: fixture.clock,
      models: fixture.models,
      gateway: fixture.gateway,
      usage: fixture.usage,
      isClosed: () => false,
      hasActiveRun: () => fixture.hasActiveRun.value,
    });

    const before = compactor.snapshot(MAIN_THREAD_ID);
    expect(before).toMatchObject({
      boundary: 0,
      summary: null,
    });
    expect(before.messages.map((message) => message.id)).toEqual([
      firstMessageId,
      answerMessageId,
    ]);

    await collectStream(fixture.gateway, ["Summary of ", "first topic"]);
    const compacted = await compactor.compact(MAIN_THREAD_ID);
    expect(compacted).toEqual({
      content: "对话上下文已压缩。",
      summary: "Summary of first topic",
    });
    expect(fixture.gateway.requests).toHaveLength(1);
    expect(fixture.gateway.requests[0]).toMatchObject({
      role: "reasoning",
      provider: "anthropic",
      model: "claude-sonnet-4-5",
      purpose: "context_compaction",
    });
    expect(
      fixture.gateway.requests[0]?.messages.some(
        (message) =>
          message.role === "user" &&
          String(message.content).includes("Owner: First topic"),
      ),
    ).toBe(true);
    expect(fixture.usage.getThreadTokenStatus(MAIN_THREAD_ID).totalTokens).toBe(
      14,
    );

    const summaryNow = fixture.nowMs() + 1_000;
    compactor.saveSummary(
      MAIN_THREAD_ID,
      answerMessageId,
      "Summary of first topic",
      summaryNow,
    );
    const latestMessageId = insertMessage(fixture, {
      role: "owner",
      content: "Second topic",
    });
    insertMessage(fixture, {
      role: "owner",
      content: "/compact",
      command: "compact",
    });

    const after = compactor.snapshot(MAIN_THREAD_ID);
    expect(after.boundary).toBe(answerMessageId);
    expect(after.summary).toBe("Summary of first topic");
    expect(after.messages.map((message) => message.id)).toEqual([
      latestMessageId,
    ]);

    const conversation = await compactor.buildConversation(MAIN_THREAD_ID);
    expect(conversation).toEqual([
      {
        role: "system",
        content: "Conversation summary of earlier context:\nSummary of first topic",
      },
      { role: "user", content: "Second topic" },
    ]);

    fixture.hasActiveRun.value = true;
    const busy = await compactor.compact(MAIN_THREAD_ID);
    expect(busy).toEqual({
      content: "当前有任务正在运行，无法压缩上下文，请稍后再试。",
    });
    expect(fixture.gateway.requests).toHaveLength(1);

    fixture.hasActiveRun.value = false;
    compactor.clear(MAIN_THREAD_ID, latestMessageId, summaryNow + 1);
    expect(compactor.snapshot(MAIN_THREAD_ID)).toMatchObject({
      boundary: latestMessageId,
      summary: null,
      messages: [],
    });
  });

  it("SlashCommandEngine persists status, clear and compact commands through the shared context", async () => {
    insertMessage(fixture, { role: "owner", content: "First topic" });
    insertMessage(fixture, { role: "assistant", content: "Answer one" });
    fixture.usage.record({
      provider: "anthropic",
      model: "claude-sonnet-4-5",
      role: "reasoning",
      threadId: MAIN_THREAD_ID,
      runId: null,
      routineId: null,
      inputTokens: 12,
      outputTokens: 4,
    });
    const compactor = new ContextCompactor({
      db: fixture.handle.db,
      clock: fixture.clock,
      models: fixture.models,
      gateway: fixture.gateway,
      usage: fixture.usage,
      isClosed: () => false,
      hasActiveRun: () => fixture.hasActiveRun.value,
    });
    const updatedThreads: string[] = [];
    const engine = new SlashCommandEngine({
      db: fixture.handle.db,
      clock: fixture.clock,
      models: fixture.models,
      usage: fixture.usage,
      realtime: fixture.realtime,
      compactor,
      requireThread: (threadId) => {
        const row = fixture.handle.db
          .select()
          .from(threads)
          .where(eq(threads.id, threadId))
          .get();
        if (!row) throw new Error(`Thread ${threadId} was not found`);
        return row;
      },
      broadcastThreadUpdated: (threadId) => {
        updatedThreads.push(threadId);
      },
    });

    const status: ThreadCommandResponse = await engine.execute(MAIN_THREAD_ID, {
      command: "/status",
      usageDisplay: true,
    });
    expect(status.messages).toHaveLength(2);
    expect(status.messages[0]).toMatchObject({
      role: "owner",
      content: "/status",
      status: "complete",
      runId: null,
    });
    expect(status.messages[1]?.content).toContain("model=claude-sonnet-4-5");
    expect(status.messages[1]?.content).toContain("total_tokens=16");
    expect(status.messages[1]?.content).toContain("context_window=200000");
    expect(status.messages[1]?.content).toContain("usage=on");
    expect(status.messages[1]?.content).toContain("cost=unavailable");
    expect(fixture.gateway.requests).toHaveLength(0);

    await collectStream(fixture.gateway, ["First topic summary"]);
    const compacted = await engine.execute(MAIN_THREAD_ID, {
      command: "/compact",
    });
    expect(compacted.messages[1]?.content).toBe("对话上下文已压缩。");
    expect(compactor.snapshot(MAIN_THREAD_ID)).toMatchObject({
      boundary: compacted.messages[1]!.id,
      summary: "First topic summary",
    });
    expect(fixture.gateway.requests).toHaveLength(1);

    const cleared = await engine.execute(MAIN_THREAD_ID, {
      command: "/clear",
    });
    expect(cleared.messages[1]?.content).toBe("对话已清除。");
    expect(compactor.snapshot(MAIN_THREAD_ID)).toMatchObject({
      boundary: cleared.messages[1]!.id,
      summary: null,
      messages: [],
    });
    expect(updatedThreads).toEqual([
      MAIN_THREAD_ID,
      MAIN_THREAD_ID,
      MAIN_THREAD_ID,
    ]);
  });

  it("ActivitySummarizer normalizes legacy run titles and summaries into stable Activity DTO fields", () => {
    const rawPrompt =
      "帮我整理 Apple Pay 礼品卡清单，核对所有补货链接、优惠码、库存与价格，最后把结果发布到资源库。";
    const triggerMessageId = insertMessage(fixture, {
      role: "owner",
      content: rawPrompt,
    });
    const legacyTitle =
      "1. 帮我整理 Apple Pay 礼品卡清单，并核对所有补货链接与库存，最后把结果发布到资源库并给主人一份简洁总结。";
    insertRun(fixture, {
      id: "legacy-run",
      status: "completed",
      title: legacyTitle,
      activitySummary: null,
      summary:
        "已存入长期记忆（规则类，已固定）✅\n- 新话题第 1 轮留在主聊天确认\n- 需要动手的活自动建旁聊并同步结果到资源库，同时给出简洁摘要和需要确认的高风险动作说明，保证内容足够长以覆盖归一化分支。",
      triggerMessageId,
      createdAt: fixture.nowMs() + 1_000,
      completedAt: fixture.nowMs() + 2_000,
    });
    const runRow = fixture.handle.db
      .select()
      .from(runs)
      .where(eq(runs.id, "legacy-run"))
      .get()!;
    const summarizer = new ActivitySummarizer({
      db: fixture.handle.db,
      clock: fixture.clock,
      models: fixture.models,
      gateway: fixture.gateway,
      usage: fixture.usage,
      isClosed: () => false,
      onRunUpdated: () => undefined,
      onActivityUpdated: () => undefined,
      onThreadUpdated: () => undefined,
    });

    const title = summarizer.titleForRun(runRow);
    expect(title).not.toBe(legacyTitle);
    expect(title).not.toContain("\n");
    expect(title).toContain("整理");
    const activity = summarizer.activityDto(runRow, "主聊天");
    expect(activity).toMatchObject({
      runId: "legacy-run",
      threadTitle: "主聊天",
      title,
      status: "completed",
    });
    expect(activity.activitySummary).toBeTruthy();
    expect(activity.activitySummary).not.toContain("\n");
    expect(activity.activitySummary).toContain("已存入长期记忆");
    expect(activity.summary).toBe(runRow.summary);

    const completion = summarizer.completionFor("legacy-run", runRow);
    expect(completion.fallbackTitle).toBe(title);
    expect(completion.ownerContent).toBe(rawPrompt);
    expect(completion.activitySummary).toContain("已完成");
    expect(completion.activitySummary).toContain("整理");
  });

  it("ActivitySummarizer keeps empty Runs free of hardcoded English fallback titles", () => {
    insertRun(fixture, { id: "empty-run", status: "queued" });
    const runRow = fixture.handle.db
      .select()
      .from(runs)
      .where(eq(runs.id, "empty-run"))
      .get()!;
    const summarizer = new ActivitySummarizer({
      db: fixture.handle.db,
      clock: fixture.clock,
      models: fixture.models,
      gateway: fixture.gateway,
      usage: fixture.usage,
      isClosed: () => false,
      onRunUpdated: () => undefined,
      onActivityUpdated: () => undefined,
      onThreadUpdated: () => undefined,
    });
    const title = summarizer.titleForRun(runRow);
    expect(title).not.toBe("New activity");
    expect(title).not.toMatch(/new activity/i);
    expect(title).toBe("处理任务");
  });

  it("ActivitySummarizer refines completed Run summaries and side-chat titles asynchronously", async () => {
    const sideThreadId = "side-deep-module";
    fixture.handle.db
      .insert(threads)
      .values({
        id: sideThreadId,
        kind: "side",
        title: "帮我整理礼品卡清单",
        pinned: false,
        titleManuallySet: false,
        archived: false,
        createdAt: fixture.nowMs(),
        updatedAt: fixture.nowMs(),
      })
      .run();
    const ownerMessageId = insertMessage(fixture, {
      role: "owner",
      content: "请帮我整理 Apple Pay 礼品卡清单",
    });
    insertRun(fixture, {
      id: "run-to-refine",
      status: "completed",
      title: "处理：整理 Apple Pay 礼品卡清单",
      activitySummary: "已完成：整理 Apple Pay 礼品卡清单",
      summary: "已经整理好清单。",
      triggerMessageId: ownerMessageId,
    });
    const runUpdated: string[] = [];
    const activityUpdated: string[] = [];
    const threadUpdated: string[] = [];
    const summarizer = new ActivitySummarizer({
      db: fixture.handle.db,
      clock: fixture.clock,
      models: fixture.models,
      gateway: fixture.gateway,
      usage: fixture.usage,
      isClosed: () => false,
      onRunUpdated: (runId) => runUpdated.push(runId),
      onActivityUpdated: (runId) => activityUpdated.push(runId),
      onThreadUpdated: (threadId) => threadUpdated.push(threadId),
    });

    fixture.gateway.enqueueSummary(
      streamText([
        '{"title":"整理礼品卡清单","summary":"已整理礼品卡清单并同步到资源库。"}',
      ]),
    );
    summarizer.scheduleRunSummaryRefinement({
      runId: "run-to-refine",
      threadId: MAIN_THREAD_ID,
      routineId: null,
      ownerContent: "请帮我整理 Apple Pay 礼品卡清单",
      assistantContent: "已经整理好清单。",
      fallbackTitle: "处理：整理 Apple Pay 礼品卡清单",
      heuristicSummary: "已完成：整理 Apple Pay 礼品卡清单",
    });
    await summarizer.waitForRunSummaries();
    const refined = fixture.handle.db
      .select()
      .from(runs)
      .where(eq(runs.id, "run-to-refine"))
      .get()!;
    expect(refined.title).toBe("整理礼品卡清单");
    expect(refined.activitySummary).toBe("已整理礼品卡清单并同步到资源库。");
    expect(runUpdated).toEqual(["run-to-refine"]);
    expect(activityUpdated).toEqual(["run-to-refine"]);
    expect(fixture.gateway.summaryRequests).toHaveLength(1);

    fixture.gateway.enqueueMemory(streamText(["礼品卡清单整理"]));
    summarizer.scheduleSideTitleRefinement({
      threadId: sideThreadId,
      content: "帮我整理礼品卡清单",
      provisionalTitle: "帮我整理礼品卡清单",
      runId: "run-side-title",
    });
    await summarizer.waitForSideTitles();
    const sideRow = fixture.handle.db
      .select()
      .from(threads)
      .where(eq(threads.id, sideThreadId))
      .get()!;
    expect(sideRow.title).toBe("礼品卡清单整理");
    expect(threadUpdated).toEqual([sideThreadId]);
  });

  it("SubagentExecutor runs a focused sub-agent turn, tracks tokens and persists lifecycle state", async () => {
    insertRun(fixture, { id: "run-subagent", status: "running" });
    fixture.tools.register({
      name: "probe_workspace",
      description: "Probe workspace",
      paramsSchema: z.object({ path: z.string() }),
      buildAction: (params) => ({
        kind: "tool",
        target: "sandbox",
        method: "probe_workspace",
        params,
      }),
      execute: async () => ({ ok: true }),
    });
    fixture.gateway.enqueue(
      toolCallStream(
        [
          {
            id: "sub-tool-1",
            name: "probe_workspace",
            arguments: { path: "notes" },
          },
        ],
        { usage: { inputTokens: 10, outputTokens: 5 } },
      ),
    );
    fixture.gateway.enqueue(
      streamText(["Sub-agent finished."], {
        usage: { inputTokens: 20, outputTokens: 7 },
      }),
    );
    const testHost = createTestSubagentHost(fixture);
    const executor = new SubagentExecutor({
      db: fixture.handle.db,
      clock: fixture.clock,
      models: fixture.models,
      gateway: fixture.gateway,
      usage: fixture.usage,
      tools: fixture.tools,
      realtime: fixture.realtime,
      host: testHost.host,
    });

    const result = await executor.execute({
      runId: "run-subagent",
      threadId: MAIN_THREAD_ID,
      controller: new AbortController(),
      task: "Inspect workspace",
      label: "探索",
    });
    expect(result).toEqual({
      subagentIndex: 1,
      number: "01",
      label: "探索",
      status: "completed",
      summary: "Sub-agent finished.",
      inputTokens: 30,
      outputTokens: 12,
    });
    const subagentRow = fixture.handle.db
      .select()
      .from(runSubagents)
      .where(eq(runSubagents.runId, "run-subagent"))
      .get()!;
    expect(subagentRow).toMatchObject({
      subagentIndex: 1,
      label: "探索",
      status: "completed",
      statusPhrase: "探索：已完成",
      summary: "Sub-agent finished.",
      inputTokens: 30,
      outputTokens: 12,
    });
    const runRow = fixture.handle.db
      .select()
      .from(runs)
      .where(eq(runs.id, "run-subagent"))
      .get()!;
    expect(runRow).toMatchObject({ inputTokens: 30, outputTokens: 12 });
    expect(testHost.toolCallBatches).toHaveLength(1);
    const batch = testHost.toolCallBatches[0]!;
    expect(batch.subagent).toMatchObject({ index: 1, label: "探索" });
    expect(batch.subagent.allowedTools.has("probe_workspace")).toBe(true);
    expect(batch.subagent.allowedTools.has("spawn_subagent")).toBe(false);
    expect(testHost.phrases[0]).toContain("探索：");
    expect(testHost.runUpdates).toContain("run-subagent");
    expect(executor.toDto(subagentRow)).toMatchObject({
      index: 1,
      number: "01",
      status: "completed",
    });

    insertRun(fixture, { id: "run-live-subagent", status: "running" });
    fixture.handle.db
      .insert(runSubagents)
      .values({
        runId: "run-live-subagent",
        subagentIndex: 1,
        label: "探索",
        task: "Live task",
        status: "running",
        statusPhrase: "探索：开始",
        summary: null,
        inputTokens: 0,
        outputTokens: 0,
        startedAt: fixture.nowMs(),
        completedAt: null,
      })
      .run();
    executor.setStatusPhrase("run-live-subagent", 1, "探索：正在分析…");
    const updated = fixture.handle.db
      .select()
      .from(runSubagents)
      .where(eq(runSubagents.runId, "run-live-subagent"))
      .get()!;
    expect(updated.statusPhrase).toBe("探索：正在分析…");
    expect(testHost.phrases.at(-1)).toBe("探索：正在分析…");
  });

  it("SubagentExecutor runs concurrent spawn groups with bounded parallelism and monotonic step order", async () => {
    insertRun(fixture, { id: "run-batch", status: "running" });
    const testHost = createTestSubagentHost(fixture);
    const executor = new SubagentExecutor({
      db: fixture.handle.db,
      clock: fixture.clock,
      models: fixture.models,
      gateway: fixture.gateway,
      usage: fixture.usage,
      tools: fixture.tools,
      realtime: fixture.realtime,
      host: testHost.host,
    });
    const gates = Array.from({ length: 4 }, () => deferred());
    const started: string[] = [];
    let active = 0;
    let maxActive = 0;
    const calls = Array.from({ length: 4 }, (_, index) => ({
      id: `spawn-${index + 1}`,
      name: "spawn_subagent",
      arguments: { task: `Task ${index + 1}` },
    }));
    const batchPromise = executor.runConcurrentToolBatch({
      runId: "run-batch",
      threadId: MAIN_THREAD_ID,
      toolCalls: calls,
      controller: new AbortController(),
      handleSingle: async (call) => {
        const index = Number(call.id.split("-")[1]) - 1;
        started.push(call.id);
        active += 1;
        maxActive = Math.max(maxActive, active);
        await gates[index]!.promise;
        active -= 1;
      },
    });

    const waitFor = async (check: () => boolean): Promise<void> => {
      const deadline = Date.now() + 2_000;
      while (Date.now() < deadline) {
        if (check()) return;
        await new Promise((resolve) => setTimeout(resolve, 5));
      }
      throw new Error("Timed out waiting for concurrent batch");
    };

    await waitFor(() => started.length === 3);
    expect(started).toEqual(["spawn-1", "spawn-2", "spawn-3"]);
    expect(maxActive).toBe(3);
    gates[0]!.resolve();
    await waitFor(() => started.length === 4);
    expect(started).toContain("spawn-4");
    expect(maxActive).toBe(3);
    gates[1]!.resolve();
    gates[2]!.resolve();
    gates[3]!.resolve();
    await expect(batchPromise).resolves.toEqual({ nextStepIndex: 0 });
  });

  it("ToolExecutionService executes tools safely, records outcomes and persists presented options", async () => {
    insertRun(fixture, { id: "run-tool", status: "running" });
    fixture.tools.register({
      name: "failing_tool",
      description: "Always fails",
      paramsSchema: z.object({}),
      buildAction: (params) => ({
        kind: "tool",
        target: "sandbox",
        method: "failing_tool",
        params,
      }),
      execute: async () => {
        throw new ToolExecutionError("boom", "failure output");
      },
    });
    fixture.tools.register({
      name: "options_tool",
      description: "Presents options",
      paramsSchema: z.object({}),
      buildAction: (params) => ({
        kind: "tool",
        target: "sandbox",
        method: "options_tool",
        params,
      }),
      execute: async (_params, context) => {
        await context.presentOptions?.([
          { label: "Option A", sendText: "Option A" },
          { label: "Option B", sendText: "Option B" },
        ]);
        return { ok: true };
      },
    });
    const stepOne = fixture.handle.db
      .insert(runSteps)
      .values({
        runId: "run-tool",
        stepIndex: 0,
        kind: "tool",
        status: "running",
        provider: null,
        model: null,
        toolName: "failing_tool",
        detail: null,
        startedAt: fixture.nowMs(),
      })
      .returning()
      .get();
    const emittedSteps: number[] = [];
    const updatedRuns: string[] = [];
    const service = new ToolExecutionService({
      db: fixture.handle.db,
      clock: fixture.clock,
      tools: fixture.tools,
      realtime: fixture.realtime,
      getRunRow: (runId) =>
        fixture.handle.db.select().from(runs).where(eq(runs.id, runId)).get(),
      serializeMessage: (row) => toMessageDto(row),
      executeSubagent: async () => {
        throw new Error("not used");
      },
      updateRunStep: (stepId, patch) => {
        fixture.handle.db
          .update(runSteps)
          .set(patch)
          .where(eq(runSteps.id, stepId))
          .run();
        return (
          fixture.handle.db
            .select()
            .from(runSteps)
            .where(eq(runSteps.id, stepId))
            .get() ?? null
        );
      },
      emitRunStep: (step) => emittedSteps.push(step.id),
      emitRunUpdated: (runId) => updatedRuns.push(runId),
    });

    const outcome = await service.executeSafely({
      runId: "run-tool",
      threadId: MAIN_THREAD_ID,
      toolCallId: "call-1",
      toolName: "failing_tool",
      params: {},
      controller: new AbortController(),
    });
    expect(outcome).toEqual({
      ok: false,
      error: "boom",
      output: "failure output",
    });
    const record = service.recordOutcome({
      runId: "run-tool",
      threadId: MAIN_THREAD_ID,
      toolCallId: "call-1",
      toolName: "failing_tool",
      toolStep: stepOne,
      params: {},
      outcome,
    });
    expect(record).toEqual({ stopped: false });
    const toolMessage = fixture.handle.db
      .select()
      .from(messages)
      .where(eq(messages.runId, "run-tool"))
      .all()
      .find((message) => message.role === "tool");
    expect(toolMessage?.content).toBe(
      JSON.stringify({ error: "boom", output: "failure output" }),
    );
    const failedStep = fixture.handle.db
      .select()
      .from(runSteps)
      .where(eq(runSteps.id, stepOne.id))
      .get()!;
    expect(failedStep).toMatchObject({
      status: "failed",
      error: "boom",
      output: "failure output",
    });
    expect(emittedSteps).toContain(stepOne.id);

    const optionsOutcome = await service.executeSafely({
      runId: "run-tool",
      threadId: MAIN_THREAD_ID,
      toolCallId: "call-2",
      toolName: "options_tool",
      params: {},
      controller: new AbortController(),
    });
    expect(optionsOutcome.ok).toBe(true);
    const assistantMessage = fixture.handle.db
      .select()
      .from(messages)
      .where(eq(messages.runId, "run-tool"))
      .all()
      .find((message) => message.role === "assistant");
    expect(JSON.parse(assistantMessage?.options ?? "[]")).toEqual([
      { label: "Option A", sendText: "Option A" },
      { label: "Option B", sendText: "Option B" },
    ]);
  });

  it("RunStepLedger allocates monotonic step indexes, updates steps and lists them in order", () => {
    insertRun(fixture, { id: "run-ledger", status: "running" });
    const ledger = new RunStepLedger({
      db: fixture.handle.db,
      realtime: fixture.realtime,
      getRunRow: (runId) =>
        fixture.handle.db.select().from(runs).where(eq(runs.id, runId)).get(),
    });
    expect(ledger.peekNextStepIndex("run-ledger")).toBe(0);
    const first = ledger.insert({
      runId: "run-ledger",
      kind: "model",
      status: "completed",
      provider: "anthropic",
      model: "claude-sonnet-4-5",
      detail: null,
      startedAt: fixture.nowMs(),
      completedAt: fixture.nowMs() + 1,
    });
    const second = ledger.insert({
      runId: "run-ledger",
      kind: "tool",
      status: "completed",
      provider: null,
      model: null,
      toolName: "probe_workspace",
      detail: "探测工作区",
      startedAt: fixture.nowMs() + 2,
      completedAt: fixture.nowMs() + 3,
    });
    expect([first.stepIndex, second.stepIndex]).toEqual([0, 1]);
    expect(ledger.peekNextStepIndex("run-ledger")).toBe(2);
    expect(ledger.list("run-ledger").map((step) => step.id)).toEqual([
      first.id,
      second.id,
    ]);
    const updated = ledger.update(first.id, {
      status: "failed",
      error: "boom",
      completedAt: fixture.nowMs() + 4,
    });
    expect(updated).toMatchObject({ status: "failed", error: "boom" });
    ledger.clear("run-ledger");
    expect(ledger.peekNextStepIndex("run-ledger")).toBe(2);
  });
});
