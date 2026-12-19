import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { z } from "zod";
import type {
  ApprovalListResponse,
  ApprovalResponse,
  ApprovalRevokeResponse,
  AuditLogListResponse,
  MainChatStateResponse,
  PolicyListResponse,
  RealtimeServerEvent,
  RunDetailResponse,
  RunDto,
  SendMessageResponse,
  ThreadListResponse,
  ThreadResponse,
  UsageRecordListResponse,
} from "@muse/shared";
import { createControlPlane, type ControlPlane } from "../src/app.js";
import type { AgentTool } from "../src/agent/tools.js";
import type { LlmStreamEvent } from "../src/llm/gateway.js";
import {
  createTempDir,
  readJson,
  sessionCookieFrom,
  startHttpServer,
  TEST_MASTER_KEY,
  TEST_OWNER_PASSWORD,
  type RunningServer,
  type TempDir,
} from "./helpers.js";
import {
  ScriptedLlmGateway,
  deferred,
  streamText,
  toolCallStream,
  waitWithAbort,
} from "./scripted-gateway.js";
import {
  createFakeClock,
  createGmailTool,
  type EmailToolRecorder,
  type FakeClock,
} from "./sentinel-helpers.js";
import { connectRealtime, type RealtimeTestClient } from "./ws-helpers.js";

function createGmailDraftTool(recorder: {
  calls: Array<Record<string, unknown>>;
}): AgentTool {
  return {
    name: "gmail_create_draft",
    description: "Save a Gmail draft",
    paramsSchema: z.object({
      to: z.string().min(1),
      subject: z.string().min(1),
      body: z.string().min(1),
    }),
    buildAction(params) {
      return {
        kind: "connector",
        target: "gmail",
        method: "create_draft",
        params,
      };
    },
    async execute(params) {
      recorder.calls.push(params);
      return { saved: true, to: params.to };
    },
  };
}

function createDemoTool(recorder: { calls: Array<Record<string, unknown>> }): AgentTool {
  return {
    name: "demo_tool",
    description: "Demo tool used by integration tests",
    paramsSchema: z.object({ query: z.string().min(1) }),
    buildAction(params) {
      return {
        kind: "tool",
        target: "sandbox",
        method: "demo_tool",
        access: "read",
        params,
      };
    },
    async execute(params) {
      recorder.calls.push(params);
      return { echoed: params.query };
    },
  };
}

interface Harness {
  cp: ControlPlane;
  server: RunningServer;
  cookie: string;
  gateway: ScriptedLlmGateway;
  clock: FakeClock;
  email: EmailToolRecorder;
  demo: { calls: Array<Record<string, unknown>> };
}

async function createHarness(
  temp: TempDir,
  options: {
    configureModel?: boolean;
    tools?: AgentTool[];
  } = {},
): Promise<Harness> {
  const clock = createFakeClock("2026-06-02T09:00:00.000Z");
  const gateway = new ScriptedLlmGateway();
  const email: EmailToolRecorder = { calls: [] };
  const demo = { calls: [] as Array<Record<string, unknown>> };
  const cp = createControlPlane({
    dataDir: temp.dir,
    masterKey: TEST_MASTER_KEY,
    sandboxUrl: null,
    clock: clock.clock,
    llmGateway: gateway,
    tools:
      options.tools ?? [
        createGmailTool(email),
        createGmailDraftTool(email),
        createDemoTool(demo),
      ],
    approvalSweepIntervalMs: 0,
    routineSweepIntervalMs: 0,
    heartbeatSweepIntervalMs: 0,
  });
  const server = await startHttpServer(cp.app);
  const setup = await fetch(`${server.url}/api/auth/setup`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ password: TEST_OWNER_PASSWORD }),
  });
  expect(setup.status).toBe(201);
  const cookie = sessionCookieFrom(setup);
  if (options.configureModel !== false) {
    await api(server.url, cookie, "/api/settings/models/providers/anthropic", {
      method: "PUT",
      body: { apiKey: "sk-ant-v13-chat-4321" },
    });
    await api(server.url, cookie, "/api/settings/models/routes/reasoning", {
      method: "PUT",
      body: { provider: "anthropic", model: "claude-sonnet-4-5" },
    });
    await api(server.url, cookie, "/api/settings/memory", {
      method: "PUT",
      body: { autoExtract: false },
    });
  }
  return { cp, server, cookie, gateway, clock, email, demo };
}

async function api<T>(
  baseUrl: string,
  cookie: string,
  pathName: string,
  init: { method?: string; body?: unknown } = {},
): Promise<T> {
  const response = await fetch(`${baseUrl}${pathName}`, {
    method: init.method ?? "GET",
    headers: {
      cookie,
      ...(init.body !== undefined
        ? { "content-type": "application/json" }
        : {}),
    },
    ...(init.body !== undefined ? { body: JSON.stringify(init.body) } : {}),
  });
  const text = await response.text();
  expect(
    response.ok,
    `${init.method ?? "GET"} ${pathName} -> ${response.status} ${text}`,
  ).toBe(true);
  return (text ? JSON.parse(text) : null) as T;
}

async function waitUntil<T>(
  check: () => Promise<T | null | undefined | false> | T | null | undefined | false,
  timeoutMs = 6_000,
): Promise<T> {
  const deadline = Date.now() + timeoutMs;
  let last: unknown;
  while (Date.now() < deadline) {
    try {
      const value = await check();
      if (value) return value;
    } catch (error) {
      last = error;
    }
    await new Promise((resolve) => setTimeout(resolve, 15));
  }
  throw new Error(`Timed out waiting for condition: ${String(last ?? "")}`);
}

async function waitForRun(
  harness: Harness,
  runId: string,
  status: RunDto["status"],
): Promise<RunDto> {
  return waitUntil(async () => {
    const run = await api<RunDto>(
      harness.server.url,
      harness.cookie,
      `/api/runs/${runId}`,
    );
    return run.status === status ? run : null;
  });
}

async function sendMessage(
  harness: Harness,
  threadId: string,
  content: string,
): Promise<SendMessageResponse> {
  return api<SendMessageResponse>(
    harness.server.url,
    harness.cookie,
    `/api/threads/${threadId}/messages`,
    { method: "POST", body: { content } },
  );
}

async function getThread(harness: Harness, threadId: string): Promise<ThreadResponse> {
  return api<ThreadResponse>(
    harness.server.url,
    harness.cookie,
    `/api/threads/${threadId}`,
  );
}

describe("Ticket 20 Side Chat auto-title, reasoning detail and approval history", () => {
  let temp: TempDir;
  let harness: Harness | null = null;
  let socket: RealtimeTestClient | null = null;

  beforeEach(async () => {
    temp = await createTempDir("v13-chat");
  });

  afterEach(async () => {
    await socket?.close();
    socket = null;
    await harness?.server.close();
    harness?.cp.close();
    harness = null;
    await temp.cleanup();
  });

  it("pins Side Chats, immediately trims the default title on the first message and refines it asynchronously without overriding manual renames", async () => {
    harness = await createHarness(temp);
    socket = await connectRealtime(harness.server.url, harness.cookie);

    const created = await api<ThreadResponse>(
      harness.server.url,
      harness.cookie,
      "/api/threads",
      { method: "POST", body: {} },
    );
    expect(created.thread.title).toBe("New side chat");
    const threadId = created.thread.id;

    const firstMessage = "请帮我规划一下东京五日游的行程安排吧";
    const expectedProvisional = Array.from(firstMessage).slice(0, 16).join("");
    harness.gateway.enqueue(streamText(["好的，我来规划。"]));
    const titleGate = deferred();
    harness.gateway.enqueueMemory(async function* (
      request,
    ): AsyncIterable<LlmStreamEvent> {
      await waitWithAbort(titleGate.promise, request.signal);
      yield { type: "text-delta", text: "东京五日游行程" };
      yield {
        type: "done",
        usage: { inputTokens: 8, outputTokens: 4 },
        finishReason: "stop",
      };
    });

    const sent = await sendMessage(harness, threadId, firstMessage);
    const immediate = await getThread(harness, threadId);
    expect(immediate.thread).toMatchObject({
      id: threadId,
      title: expectedProvisional,
      titleManuallySet: false,
    });
    const provisionalEvent = await socket.waitFor(
      (event): event is Extract<RealtimeServerEvent, { type: "thread.updated" }> =>
        event.type === "thread.updated" &&
        event.thread.id === threadId &&
        event.thread.title === expectedProvisional,
    );
    expect(provisionalEvent.thread.title).toBe(expectedProvisional);

    titleGate.resolve();
    await harness.cp.chat.waitForTitleRefinements();
    await waitForRun(harness, sent.run.id, "completed");
    const refined = await getThread(harness, threadId);
    expect(refined.thread.title).toBe("东京五日游行程");
    expect(harness.gateway.memoryRequests).toHaveLength(1);
    expect(harness.gateway.memoryRequests[0]?.messages.at(-1)?.content).toContain(
      "东京五日游",
    );
    const refinementEvent = await socket.waitFor(
      (event): event is Extract<RealtimeServerEvent, { type: "thread.updated" }> =>
        event.type === "thread.updated" &&
        event.thread.id === threadId &&
        event.thread.title === "东京五日游行程",
    );
    expect(refinementEvent.thread.title).toBe("东京五日游行程");

    const other = await api<ThreadResponse>(
      harness.server.url,
      harness.cookie,
      "/api/threads",
      { method: "POST", body: { title: "其它对话" } },
    );
    await api<ThreadResponse>(
      harness.server.url,
      harness.cookie,
      `/api/threads/${threadId}`,
      { method: "PATCH", body: { pinned: true } },
    );
    const listed = await api<ThreadListResponse>(
      harness.server.url,
      harness.cookie,
      "/api/threads?archived=all",
    );
    expect(listed.threads.map((thread) => thread.id)).toEqual([
      "main",
      threadId,
      other.thread.id,
    ]);

    const manualThread = await api<ThreadResponse>(
      harness.server.url,
      harness.cookie,
      "/api/threads",
      { method: "POST", body: {} },
    );
    const gate = deferred();
    harness.gateway.enqueue(async function* (): AsyncIterable<LlmStreamEvent> {
      yield { type: "text-delta", text: "手动对话的回答" };
      yield {
        type: "done",
        usage: { inputTokens: 4, outputTokens: 2 },
        finishReason: "stop",
      };
    });
    harness.gateway.enqueueMemory(async function* (
      request,
    ): AsyncIterable<LlmStreamEvent> {
      await waitWithAbort(gate.promise, request.signal);
      yield { type: "text-delta", text: "不应该覆盖的标题" };
      yield {
        type: "done",
        usage: { inputTokens: 4, outputTokens: 2 },
        finishReason: "stop",
      };
    });
    await sendMessage(
      harness,
      manualThread.thread.id,
      "这条消息稍后会被主人手动改名",
    );
    const renamed = await api<ThreadResponse>(
      harness.server.url,
      harness.cookie,
      `/api/threads/${manualThread.thread.id}`,
      { method: "PATCH", body: { title: "我的手动标题" } },
    );
    expect(renamed.thread).toMatchObject({
      title: "我的手动标题",
      titleManuallySet: true,
    });
    gate.resolve();
    await harness.cp.chat.waitForTitleRefinements();
    const afterRefinement = await getThread(harness, manualThread.thread.id);
    expect(afterRefinement.thread.title).toBe("我的手动标题");
    expect(afterRefinement.thread.titleManuallySet).toBe(true);
  });

  it("captures reasoning-delta, persists structured model step details and exposes them in run detail", async () => {
    harness = await createHarness(temp);

    harness.gateway.enqueue(async function* (): AsyncIterable<LlmStreamEvent> {
      yield { type: "reasoning-delta", text: "先检查可用信息。" };
      yield { type: "reasoning-delta", text: "再给出结论。" };
      yield { type: "text-delta", text: "这是给主人的回答。" };
      yield {
        type: "done",
        usage: { inputTokens: 20, outputTokens: 10 },
        finishReason: "stop",
      };
    });
    const first = await sendMessage(harness, "main", "请思考后回答");
    await waitForRun(harness, first.run.id, "completed");
    const firstDetail = await api<RunDetailResponse>(
      harness.server.url,
      harness.cookie,
      `/api/runs/${first.run.id}/detail`,
    );
    const firstStep = firstDetail.mainSteps[0];
    expect(firstStep).toMatchObject({
      kind: "model",
      reasoning: "先检查可用信息。再给出结论。",
      summaryText: "这是给主人的回答。",
      toolCallSummary: null,
      hasVisibleContent: true,
      isEmptyModelTurn: false,
    });
    expect(JSON.parse(firstStep?.detail ?? "{}")).toMatchObject({
      reasoning: "先检查可用信息。再给出结论。",
      textPreview: "这是给主人的回答。",
      toolCalls: [],
      hasVisibleContent: true,
    });

    harness.gateway.enqueue(async function* (): AsyncIterable<LlmStreamEvent> {
      yield { type: "reasoning-delta", text: "先调用演示工具。" };
      yield {
        type: "tool-call",
        toolCallId: "call-demo-1",
        toolName: "demo_tool",
        input: { query: "abc" },
      };
      yield {
        type: "done",
        usage: { inputTokens: 12, outputTokens: 6 },
        finishReason: "tool-calls",
      };
    });
    harness.gateway.enqueue(streamText(["演示工具执行完成。"]));
    const second = await sendMessage(harness, "main", "请使用演示工具");
    await waitForRun(harness, second.run.id, "completed");
    const secondDetail = await api<RunDetailResponse>(
      harness.server.url,
      harness.cookie,
      `/api/runs/${second.run.id}/detail`,
    );
    const toolDecisionStep = secondDetail.mainSteps[0];
    expect(toolDecisionStep).toMatchObject({
      kind: "model",
      reasoning: "先调用演示工具。",
      hasVisibleContent: false,
      isEmptyModelTurn: false,
    });
    expect(toolDecisionStep?.toolCallSummary).toContain("demo_tool");
    expect(toolDecisionStep?.toolCallSummary).toContain("abc");
    expect(toolDecisionStep?.toolCalls).toEqual([
      { name: "demo_tool", argumentsSummary: expect.stringContaining("abc") },
    ]);
    expect(harness.demo.calls).toEqual([{ query: "abc" }]);

    harness.gateway.enqueue(async function* (): AsyncIterable<LlmStreamEvent> {
      yield {
        type: "done",
        usage: { inputTokens: 3, outputTokens: 0 },
        finishReason: "stop",
      };
    });
    const third = await sendMessage(harness, "main", "触发一次空模型轮次");
    await waitForRun(harness, third.run.id, "completed");
    const thirdDetail = await api<RunDetailResponse>(
      harness.server.url,
      harness.cookie,
      `/api/runs/${third.run.id}/detail`,
    );
    expect(thirdDetail.mainSteps[0]).toMatchObject({
      kind: "model",
      reasoning: null,
      summaryText: null,
      toolCallSummary: null,
      hasVisibleContent: false,
      isEmptyModelTurn: true,
    });
    const usage = await api<UsageRecordListResponse>(
      harness.server.url,
      harness.cookie,
      "/api/usage/records?role=reasoning",
    );
    expect(usage.records.length).toBeGreaterThanOrEqual(3);
  });

  it("returns human-readable approval history with filters and revokes always-allow policies with audit logging", async () => {
    harness = await createHarness(temp);
    const call = {
      id: "call-gmail-v13",
      name: "gmail_create_draft",
      arguments: {
        to: "friend@example.com",
        subject: "Weekend plan",
        body: "Are we still on for Saturday?",
      },
    };
    harness.gateway.enqueue(toolCallStream([call]));
    const sent = await sendMessage(harness, "main", "给朋友发一封周末计划邮件");
    await waitForRun(harness, sent.run.id, "waiting_approval");

    const pending = await api<ApprovalListResponse>(
      harness.server.url,
      harness.cookie,
      "/api/approvals?status=pending",
    );
    expect(pending.approvals).toHaveLength(1);
    const approval = pending.approvals[0]!;
    expect(approval).toMatchObject({
      status: "pending",
      decisionKind: "pending",
      iconKind: "gmail",
      humanTitle: "在 Gmail 中保存草稿",
      policyId: null,
      policyRevoked: false,
    });
    expect(approval.humanDescription).toContain("friend@example.com");
    expect(approval.humanDescription).toContain("Weekend plan");

    harness.gateway.enqueue(streamText(["邮件已经发送给朋友。"]));
    const decided = await api<ApprovalResponse>(
      harness.server.url,
      harness.cookie,
      `/api/approvals/${approval.id}/decision`,
      { method: "POST", body: { action: "approve", remember: true } },
    );
    expect(decided.approval).toMatchObject({
      status: "approved",
      decisionKind: "approved_always",
      remember: true,
      policyId: expect.any(String),
      policyRevoked: false,
    });
    const policyId = decided.approval.policyId!;
    await waitForRun(harness, sent.run.id, "completed");
    expect(harness.email.calls).toHaveLength(1);

    const resolved = await api<ApprovalListResponse>(
      harness.server.url,
      harness.cookie,
      "/api/approvals?status=resolved",
    );
    expect(resolved.approvals.map((item) => item.id)).toContain(approval.id);
    const stillPending = await api<ApprovalListResponse>(
      harness.server.url,
      harness.cookie,
      "/api/approvals?status=pending",
    );
    expect(stillPending.approvals).toHaveLength(0);
    const all = await api<ApprovalListResponse>(
      harness.server.url,
      harness.cookie,
      "/api/approvals?status=all",
    );
    expect(all.approvals.map((item) => item.id)).toContain(approval.id);
    const always = await api<ApprovalListResponse>(
      harness.server.url,
      harness.cookie,
      "/api/approvals?status=approved_always",
    );
    expect(always.approvals.map((item) => item.id)).toEqual([approval.id]);

    const policiesBefore = await api<PolicyListResponse>(
      harness.server.url,
      harness.cookie,
      "/api/sentinel/policies",
    );
    expect(policiesBefore.policies.map((policy) => policy.id)).toContain(policyId);

    const revoked = await api<ApprovalRevokeResponse>(
      harness.server.url,
      harness.cookie,
      `/api/approvals/${approval.id}/revoke`,
      { method: "POST" },
    );
    expect(revoked).toMatchObject({
      policyId,
      revoked: true,
      approval: {
        id: approval.id,
        policyId,
        policyRevoked: true,
      },
    });
    const policiesAfter = await api<PolicyListResponse>(
      harness.server.url,
      harness.cookie,
      "/api/sentinel/policies",
    );
    expect(policiesAfter.policies.map((policy) => policy.id)).not.toContain(
      policyId,
    );
    const audit = await api<AuditLogListResponse>(
      harness.server.url,
      harness.cookie,
      "/api/sentinel/audit?limit=200",
    );
    expect(
      audit.entries.some(
        (entry) =>
          entry.policyId === policyId &&
          entry.approvalId === approval.id &&
          entry.reason.includes("revoked"),
      ),
    ).toBe(true);

    // A one-time approval has no persistent policy to revoke.
    harness.gateway.enqueue(
      toolCallStream([
        {
          id: "call-gmail-once",
          name: "gmail_send_email",
          arguments: {
            to: "other@example.com",
            subject: "One-off",
            body: "Just once.",
          },
        },
      ]),
    );
    const secondRun = await sendMessage(harness, "main", "再发一封一次性邮件");
    await waitForRun(harness, secondRun.run.id, "waiting_approval");
    const secondPending = await api<ApprovalListResponse>(
      harness.server.url,
      harness.cookie,
      "/api/approvals?status=pending",
    );
    const secondApproval = secondPending.approvals[0]!;
    const once = await api<ApprovalResponse>(
      harness.server.url,
      harness.cookie,
      `/api/approvals/${secondApproval.id}/decision`,
      { method: "POST", body: { action: "approve", remember: false } },
    );
    expect(once.approval).toMatchObject({
      status: "approved",
      decisionKind: "approved_once",
      remember: false,
      policyId: null,
    });
    const revokeOnce = await fetch(
      `${harness.server.url}/api/approvals/${secondApproval.id}/revoke`,
      { method: "POST", headers: { cookie: harness.cookie } },
    );
    expect(revokeOnce.status).toBe(409);
    expect(await readJson<{ error: { code: string } }>(revokeOnce)).toMatchObject({
      error: { code: "NO_REVOCABLE_POLICY" },
    });
    const onceFilter = await api<ApprovalListResponse>(
      harness.server.url,
      harness.cookie,
      "/api/approvals?status=approved_once",
    );
    expect(onceFilter.approvals.map((item) => item.id)).toEqual([
      secondApproval.id,
    ]);
  });
});
