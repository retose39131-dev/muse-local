import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type {
  ApprovalListResponse,
  ApprovalResponse,
  AuditLogListResponse,
  MainChatStateResponse,
  PolicyListResponse,
  RunDto,
  SendMessageResponse,
} from "@muse/shared";
import { createControlPlane, type ControlPlane } from "../src/app.js";
import type { AgentTool } from "../src/agent/tools.js";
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
  streamText,
  toolCallStream,
} from "./scripted-gateway.js";
import {
  createFakeClock,
  createGmailTool,
  type EmailToolRecorder,
  type FakeClock,
} from "./sentinel-helpers.js";
import { connectRealtime } from "./ws-helpers.js";

interface Harness {
  cp: ControlPlane;
  server: RunningServer;
  cookie: string;
  clock: FakeClock;
  gateway: ScriptedLlmGateway;
  recorder: EmailToolRecorder;
}

async function createHarness(
  temp: TempDir,
  options: {
    clock?: ReturnType<typeof createFakeClock>;
    approvalTimeoutMs?: number;
    approvalSweepIntervalMs?: number;
    tool?: AgentTool;
  } = {},
): Promise<Harness> {
  const clock =
    options.clock ?? createFakeClock("2026-02-01T09:00:00.000Z");
  const gateway = new ScriptedLlmGateway();
  const recorder: EmailToolRecorder = { calls: [] };
  const cp = createControlPlane({
    dataDir: temp.dir,
    masterKey: TEST_MASTER_KEY,
    sandboxUrl: null,
    clock: clock.clock,
    llmGateway: gateway,
    tools: [options.tool ?? createGmailTool(recorder)],
    approvalTimeoutMs: options.approvalTimeoutMs,
    approvalSweepIntervalMs: options.approvalSweepIntervalMs ?? 0,
  });
  const server = await startHttpServer(cp.app);
  const setup = await fetch(`${server.url}/api/auth/setup`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ password: TEST_OWNER_PASSWORD }),
  });
  expect(setup.status).toBe(201);
  const cookie = sessionCookieFrom(setup);
  const key = await fetch(
    `${server.url}/api/settings/models/providers/anthropic`,
    {
      method: "PUT",
      headers: { cookie, "content-type": "application/json" },
      body: JSON.stringify({ apiKey: "sk-ant-test-key-4321" }),
    },
  );
  expect(key.status).toBe(200);
  const route = await fetch(
    `${server.url}/api/settings/models/routes/reasoning`,
    {
      method: "PUT",
      headers: { cookie, "content-type": "application/json" },
      body: JSON.stringify({
        provider: "anthropic",
        model: "claude-sonnet-4-5",
      }),
    },
  );
  expect(route.status).toBe(200);
  return { cp, server, cookie, clock, gateway, recorder };
}

async function waitUntil<T>(
  check: () => Promise<T | null | undefined | false> | T | null | undefined | false,
  timeoutMs = 5_000,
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

async function sendMessage(
  harness: Harness,
  content: string,
): Promise<SendMessageResponse> {
  const response = await fetch(
    `${harness.server.url}/api/threads/main/messages`,
    {
      method: "POST",
      headers: {
        cookie: harness.cookie,
        "content-type": "application/json",
      },
      body: JSON.stringify({ content }),
    },
  );
  expect(response.status).toBe(201);
  return readJson<SendMessageResponse>(response);
}

async function getState(harness: Harness): Promise<MainChatStateResponse> {
  const response = await fetch(`${harness.server.url}/api/threads/main`, {
    headers: { cookie: harness.cookie },
  });
  expect(response.status).toBe(200);
  return readJson<MainChatStateResponse>(response);
}

async function getRun(harness: Harness, runId: string): Promise<RunDto> {
  const response = await fetch(`${harness.server.url}/api/runs/${runId}`, {
    headers: { cookie: harness.cookie },
  });
  expect(response.status).toBe(200);
  return readJson<RunDto>(response);
}

async function listApprovals(
  harness: Harness,
  query = "",
): Promise<ApprovalListResponse> {
  const response = await fetch(
    `${harness.server.url}/api/approvals${query}`,
    { headers: { cookie: harness.cookie } },
  );
  expect(response.status).toBe(200);
  return readJson<ApprovalListResponse>(response);
}

async function decide(
  harness: Harness,
  approvalId: string,
  body: Record<string, unknown>,
): Promise<Response> {
  return fetch(
    `${harness.server.url}/api/approvals/${approvalId}/decision`,
    {
      method: "POST",
      headers: {
        cookie: harness.cookie,
        "content-type": "application/json",
      },
      body: JSON.stringify(body),
    },
  );
}

async function getAudit(harness: Harness): Promise<AuditLogListResponse> {
  const response = await fetch(`${harness.server.url}/api/sentinel/audit`, {
    headers: { cookie: harness.cookie },
  });
  expect(response.status).toBe(200);
  return readJson<AuditLogListResponse>(response);
}

const EMAIL_CALL = {
  id: "call-email-1",
  name: "gmail_send_email",
  arguments: {
    to: "friend@example.com",
    subject: "Weekend plan",
    body: "Are we still on for Saturday?",
  },
};

describe("Sentinel approvals, suspension, decision and timeout", () => {
  let temp: TempDir;
  let harness: Harness | null = null;

  beforeEach(async () => {
    temp = await createTempDir("sentinel-approvals");
  });

  afterEach(async () => {
    await harness?.server.close();
    harness?.cp.close();
    harness = null;
    await temp.cleanup();
  });

  it("suspends an Ask action, keeps other Runs unblocked, then resumes after approval", async () => {
    harness = await createHarness(temp);
    harness.gateway.enqueue(
      toolCallStream([EMAIL_CALL], { chunks: ["Preparing your email…"] }),
    );
    harness.gateway.enqueue(
      streamText(["Your calendar is clear."], {
        usage: { inputTokens: 9, outputTokens: 4 },
      }),
    );
    harness.gateway.enqueue(
      streamText(["Email sent to friend@example.com."], {
        usage: { inputTokens: 15, outputTokens: 7 },
      }),
    );
    const socket = await connectRealtime(
      harness.server.url,
      harness.cookie,
    );
    try {
      const first = await sendMessage(harness, "Send the weekend email");
      const waitingState = await waitUntil(async () => {
        const state = await getState(harness!);
        return state.latestRun?.id === first.run.id &&
          state.latestRun.status === "waiting_approval" &&
          state.approvals.some((approval) => approval.status === "pending")
          ? state
          : null;
      });

      await socket.waitFor(
        (event) =>
          event.type === "run.updated" &&
          event.run.id === first.run.id &&
          event.run.status === "waiting_approval",
      );
      await socket.waitFor(
        (event) =>
          event.type === "approval.created" &&
          event.approval.runId === first.run.id,
      );

      // A waiting Run is not an active Run, so it does not block the Thread.
      expect(waitingState.activeRun).toBeNull();
      const approval = waitingState.approvals[0]!;
      expect(approval).toMatchObject({
        runId: first.run.id,
        threadId: "main",
        status: "pending",
        toolName: "gmail_send_email",
        actionKind: "connector",
        target: "gmail",
        method: "send_email",
        params: EMAIL_CALL.arguments,
      });
      expect(harness.recorder.calls).toHaveLength(0);

      const pendingList = await listApprovals(harness, "?status=pending");
      expect(pendingList.approvals).toHaveLength(1);
      expect(pendingList.approvals[0]?.id).toBe(approval.id);

      const audit = await getAudit(harness);
      expect(audit.entries).toHaveLength(1);
      expect(audit.entries[0]).toMatchObject({
        runId: first.run.id,
        decision: "ask",
        policyId: null,
        approvalId: approval.id,
        approvalStatus: "pending",
        target: "gmail",
        method: "send_email",
        params: EMAIL_CALL.arguments,
      });

      // Owner can keep working in the same Thread while the Run waits.
      const second = await sendMessage(harness, "What is on my calendar?");
      expect(second.steering).toBe(false);
      expect(second.run.id).not.toBe(first.run.id);
      await waitUntil(async () => {
        const run = await getRun(harness!, second.run.id);
        return run.status === "completed" ? run : null;
      });
      const stillWaiting = await getRun(harness, first.run.id);
      expect(stillWaiting.status).toBe("waiting_approval");
      expect((await listApprovals(harness, "?status=pending")).approvals).toHaveLength(1);

      // Owner approves the original parameters.
      const decisionResponse = await decide(harness, approval.id, {
        action: "approve",
      });
      expect(decisionResponse.status).toBe(200);
      const decided = await readJson<ApprovalResponse>(decisionResponse);
      expect(decided.approval).toMatchObject({
        status: "approved",
        feedback: null,
        remember: false,
      });

      await socket.waitFor(
        (event) =>
          event.type === "approval.updated" &&
          event.approval.id === approval.id &&
          event.approval.status === "approved",
      );
      await waitUntil(async () => {
        const run = await getRun(harness!, first.run.id);
        return run.status === "completed" ? run : null;
      });
      expect(harness.recorder.calls).toEqual([EMAIL_CALL.arguments]);

      const finalState = await getState(harness);
      expect(finalState.activeRun).toBeNull();
      const finishedFirst = await getRun(harness, first.run.id);
      expect(finishedFirst.status).toBe("completed");
      expect(finalState.messages.map((message) => message.content)).toContain(
        "Email sent to friend@example.com.",
      );

      // The resumed model step sees the tool result in conversation order.
      expect(harness.gateway.requests).toHaveLength(3);
      const resumedMessages = harness.gateway.requests[2]!.messages;
      const assistantToolCall = resumedMessages.find(
        (message) =>
          message.role === "assistant" &&
          message.toolCalls?.some((call) => call.id === EMAIL_CALL.id),
      );
      expect(assistantToolCall).toBeDefined();
      const toolResult = resumedMessages.find(
        (message) =>
          message.role === "tool" && message.toolCallId === EMAIL_CALL.id,
      );
      expect(toolResult?.content).toContain('"sent":true');

      const finalAudit = await getAudit(harness);
      expect(finalAudit.entries[0]).toMatchObject({
        approvalId: approval.id,
        approvalStatus: "approved",
      });
    } finally {
      await socket.close();
    }
  });

  it("validates edited parameters, executes them, and remembers an Allow rule", async () => {
    harness = await createHarness(temp);
    harness.gateway.enqueue(toolCallStream([EMAIL_CALL]));
    harness.gateway.enqueue(streamText(["Edited email sent."]));
    harness.gateway.enqueue(
      toolCallStream([
        {
          id: "call-email-2",
          name: "gmail_send_email",
          arguments: {
            to: "second@example.com",
            subject: "Second",
            body: "Auto allowed now.",
          },
        },
      ]),
    );
    harness.gateway.enqueue(streamText(["Second email sent automatically."]));

    const first = await sendMessage(harness, "Send an email");
    const waiting = await waitUntil(async () => {
      const state = await getState(harness!);
      return state.latestRun?.id === first.run.id &&
        state.approvals.some((approval) => approval.status === "pending")
        ? state
        : null;
    });
    const approval = waiting.approvals[0]!;

    const invalid = await decide(harness, approval.id, {
      action: "edit_approve",
      params: { to: "", subject: "Updated", body: "New body" },
    });
    expect(invalid.status).toBe(400);
    const invalidBody = await readJson<{ error: { code: string } }>(invalid);
    expect(invalidBody.error.code).toBe("INVALID_APPROVAL_PARAMS");
    expect(
      (await listApprovals(harness, "?status=pending")).approvals,
    ).toHaveLength(1);

    const editedParams = {
      to: "edited@example.com",
      subject: "Updated subject",
      body: "Edited body content",
    };
    const rejectedRemember = await decide(harness, approval.id, {
      action: "edit_approve",
      params: editedParams,
      remember: true,
    });
    expect(rejectedRemember.status).toBe(400);
    const rejectedBody = await readJson<{ error: { code: string } }>(
      rejectedRemember,
    );
    expect(rejectedBody.error.code).toBe("SENSITIVE_WRITE_NOT_REMEMBERABLE");

    const response = await decide(harness, approval.id, {
      action: "edit_approve",
      params: editedParams,
      scope: "once",
    });
    expect(response.status).toBe(200);
    const decided = await readJson<ApprovalResponse>(response);
    expect(decided.approval).toMatchObject({
      status: "edited",
      editedParams,
      remember: false,
      decisionKind: "approved_once",
      riskLevel: "sensitive_write",
      canAlwaysAllow: false,
    });
    expect(decided.approval.policyId).toBeNull();

    await waitUntil(async () => {
      const run = await getRun(harness!, first.run.id);
      return run.status === "completed" ? run : null;
    });
    expect(harness.recorder.calls).toEqual([editedParams]);

    const policyResponse = await fetch(
      `${harness.server.url}/api/sentinel/policies`,
      { headers: { cookie: harness.cookie } },
    );
    const policies = await readJson<PolicyListResponse>(policyResponse);
    expect(policies.policies).toHaveLength(0);

    // Sensitive Write approvals cannot create a persistent Always allow rule.
    const second = await sendMessage(harness, "Send another email");
    const secondApproval = await waitUntil(async () => {
      const pending = await listApprovals(harness!, "?status=pending");
      return pending.approvals.find(
        (item) => item.runId === second.run.id && item.status === "pending",
      );
    });
    expect(secondApproval.toolName).toBe("gmail_send_email");
    const secondDecision = await decide(harness, secondApproval.id, {
      action: "approve",
      scope: "once",
    });
    expect(secondDecision.status).toBe(200);
    await waitUntil(async () => {
      const run = await getRun(harness!, second.run.id);
      return run.status === "completed" ? run : null;
    });
    expect(harness.recorder.calls).toHaveLength(2);
    expect(harness.recorder.calls[1]).toMatchObject({
      to: "second@example.com",
    });
    const audit = await getAudit(harness);
    const secondEntry = audit.entries.find(
      (entry) => entry.runId === second.run.id,
    );
    expect(secondEntry).toMatchObject({
      decision: "ask",
      approvalId: secondApproval.id,
    });
  });

  it("feeds a denial reason back to the model as a tool result", async () => {
    harness = await createHarness(temp);
    harness.gateway.enqueue(
      toolCallStream([EMAIL_CALL], { chunks: ["Drafting the email…"] }),
    );
    harness.gateway.enqueue(streamText(["Understood — I will not send it."]));

    const first = await sendMessage(harness, "Email my boss");
    const state = await waitUntil(async () => {
      const current = await getState(harness!);
      return current.latestRun?.id === first.run.id &&
        current.approvals.some((approval) => approval.status === "pending")
        ? current
        : null;
    });
    const approval = state.approvals[0]!;

    const denied = await decide(harness, approval.id, {
      action: "deny",
      feedback: "Do not email my boss yet",
    });
    expect(denied.status).toBe(200);
    const deniedBody = await readJson<ApprovalResponse>(denied);
    expect(deniedBody.approval).toMatchObject({
      status: "denied",
      feedback: "Do not email my boss yet",
    });

    const completed = await waitUntil(async () => {
      const run = await getRun(harness!, first.run.id);
      return run.status === "completed" ? run : null;
    });
    expect(completed.status).toBe("completed");
    expect(harness.recorder.calls).toHaveLength(0);

    expect(harness.gateway.requests).toHaveLength(2);
    const secondRequestMessages = harness.gateway.requests[1]!.messages;
    const toolResult = secondRequestMessages.find(
      (message) =>
        message.role === "tool" && message.toolCallId === EMAIL_CALL.id,
    );
    expect(toolResult?.content).toContain("Do not email my boss yet");
    expect(toolResult?.content).toContain("Owner denied");

    const finalState = await getState(harness);
    expect(finalState.messages.map((message) => message.content)).toContain(
      "Understood — I will not send it.",
    );
    const audit = await getAudit(harness);
    expect(audit.entries[0]).toMatchObject({
      approvalId: approval.id,
      approvalStatus: "denied",
      approvalFeedback: "Do not email my boss yet",
    });
  });

  it("expires pending Approvals after 24h via the Clock seam and recovers the live Run gracefully", async () => {
    const clock = createFakeClock("2026-03-01T08:00:00.000Z");
    harness = await createHarness(temp, {
      clock,
      approvalSweepIntervalMs: 5,
    });
    harness.gateway.enqueue(toolCallStream([EMAIL_CALL]));
    harness.gateway.enqueue(
      streamText([
        "The email approval expired before you responded, so I did not send it.",
      ]),
    );

    const first = await sendMessage(harness, "Send email later");
    const state = await waitUntil(async () => {
      const current = await getState(harness!);
      return current.latestRun?.id === first.run.id &&
        current.approvals.some((approval) => approval.status === "pending")
        ? current
        : null;
    });
    const approval = state.approvals[0]!;
    const createdAt = Date.parse(approval.createdAt);
    const expiresAt = Date.parse(approval.expiresAt);
    expect(expiresAt - createdAt).toBe(24 * 60 * 60 * 1000);
    expect(state.latestRun?.status).toBe("waiting_approval");

    clock.advance(24 * 60 * 60 * 1000 + 1);
    const recovered = await waitUntil(async () => {
      const current = await getState(harness!);
      const updated = current.approvals.find(
        (item) => item.id === approval.id,
      );
      const run = await getRun(harness!, first.run.id);
      return updated?.status === "expired" && run.status === "completed"
        ? { current, updated, run }
        : null;
    });

    expect(recovered.updated.decidedAt).toBeTruthy();
    expect(harness.recorder.calls).toHaveLength(0);
    expect(harness.gateway.requests).toHaveLength(2);
    const followUpMessages = harness.gateway.requests[1]!.messages;
    const toolResult = followUpMessages.find(
      (message) =>
        message.role === "tool" && message.toolCallId === EMAIL_CALL.id,
    );
    expect(toolResult?.content).toContain('"decision":"expired"');
    expect(toolResult?.content).toContain(approval.id);
    expect(
      recovered.current.messages.map((message) => message.content),
    ).toContain(
      "The email approval expired before you responded, so I did not send it.",
    );

    const audit = await getAudit(harness);
    expect(audit.entries[0]).toMatchObject({
      approvalId: approval.id,
      approvalStatus: "expired",
    });

    // Deciding after expiry is rejected and cannot execute the expired action.
    const late = await decide(harness, approval.id, { action: "approve" });
    expect(late.status).toBe(409);
  });

  it("cancels an orphaned waiting_approval Run when no live waiter is attached on expiry", async () => {
    const clock = createFakeClock("2026-03-02T08:00:00.000Z");
    harness = await createHarness(temp, {
      clock,
      approvalTimeoutMs: 60_000,
      approvalSweepIntervalMs: 0,
    });
    const now = clock.nowMs();
    harness.cp.sqlite
      .prepare(
        `INSERT INTO runs (id, thread_id, status, title, run_kind, input_tokens, output_tokens, created_at, started_at)
         VALUES (?, ?, ?, ?, ?, 0, 0, ?, ?)`,
      )
      .run(
        "run-orphaned-expiry",
        "main",
        "waiting_approval",
        "Orphaned approval run",
        "chat",
        now,
        now,
      );
    const orphanApproval = harness.cp.sentinel.approvals.create({
      runId: "run-orphaned-expiry",
      threadId: "main",
      toolCallId: "call-orphan",
      toolName: "gmail_send_email",
      action: {
        kind: "connector",
        target: "gmail",
        method: "send_email",
        params: EMAIL_CALL.arguments,
        access: "write",
      },
      createdAt: now,
      expiresAt: now + 60_000,
    });

    clock.advance(60_001);
    const expired = harness.cp.chat.expireDueApprovals();
    expect(expired.map((item) => item.id)).toEqual([orphanApproval.id]);
    expect(expired[0]?.status).toBe("expired");
    const run = await getRun(harness, "run-orphaned-expiry");
    expect(run.status).toBe("cancelled");
    expect(run.error).toMatch(/expired/i);
  });

  it("honours a configurable Approval timeout threshold", async () => {
    const clock = createFakeClock("2026-04-01T00:00:00.000Z");
    harness = await createHarness(temp, {
      clock,
      approvalTimeoutMs: 60_000,
      approvalSweepIntervalMs: 0,
    });
    harness.gateway.enqueue(toolCallStream([EMAIL_CALL]));
    harness.gateway.enqueue(
      streamText(["Approval timed out after 60s; let me know to retry."]),
    );

    const first = await sendMessage(harness, "Send soon");
    const state = await waitUntil(async () => {
      const current = await getState(harness!);
      return current.latestRun?.id === first.run.id &&
        current.approvals.some((approval) => approval.status === "pending")
        ? current
        : null;
    });
    const approval = state.approvals[0]!;
    expect(Date.parse(approval.expiresAt) - Date.parse(approval.createdAt)).toBe(
      60_000,
    );

    clock.advance(60_001);
    const expired = harness.cp.chat.expireDueApprovals();
    expect(expired).toHaveLength(1);
    expect(expired[0]?.status).toBe("expired");
    const run = await waitUntil(async () => {
      const current = await getRun(harness!, first.run.id);
      return current.status === "completed" ? current : null;
    });
    expect(run.status).toBe("completed");
    expect(harness.recorder.calls).toHaveLength(0);
    expect(harness.gateway.requests).toHaveLength(2);
    const toolResult = harness.gateway.requests[1]!.messages.find(
      (message) =>
        message.role === "tool" && message.toolCallId === EMAIL_CALL.id,
    );
    expect(toolResult?.content).toContain('"decision":"expired"');
  });

  it("denies automatically on Deny policy and allows silently on explicit Allow policy", async () => {
    harness = await createHarness(temp);
    harness.cp.sentinel.policies.create({
      name: "Never email from here",
      effect: "deny",
      connector: "gmail",
      action: "send_email",
    });
    harness.gateway.enqueue(toolCallStream([EMAIL_CALL]));
    harness.gateway.enqueue(streamText(["I cannot send that email."]));

    const deniedRun = await sendMessage(harness, "Try to send");
    await waitUntil(async () => {
      const run = await getRun(harness!, deniedRun.run.id);
      return run.status === "completed" ? run : null;
    });
    expect(harness.recorder.calls).toHaveLength(0);
    expect((await listApprovals(harness)).approvals).toHaveLength(0);
    const deniedRequest = harness.gateway.requests[1]!;
    const deniedResult = deniedRequest.messages.find(
      (message) => message.role === "tool",
    );
    expect(deniedResult?.content).toContain("Sentinel denied");
    let audit = await getAudit(harness);
    expect(audit.entries[0]).toMatchObject({
      decision: "deny",
      source: "rule",
      policyName: "Never email from here",
      approvalId: null,
    });

    const policies = await readJson<PolicyListResponse>(
      await fetch(`${harness.server.url}/api/sentinel/policies`, {
        headers: { cookie: harness.cookie },
      }),
    );
    for (const policy of policies.policies) {
      harness.cp.sentinel.policies.delete(policy.id);
    }
    harness.cp.sentinel.policies.create({
      name: "Always allow gmail send",
      effect: "allow",
      connector: "gmail",
      action: "send_email",
    });
    harness.gateway.enqueue(toolCallStream([EMAIL_CALL]));
    harness.gateway.enqueue(streamText(["Sent without Approval."]));

    const allowedRun = await sendMessage(harness, "Send now");
    await waitUntil(async () => {
      const run = await getRun(harness!, allowedRun.run.id);
      return run.status === "completed" ? run : null;
    });
    expect(harness.recorder.calls).toHaveLength(1);
    expect((await listApprovals(harness)).approvals).toHaveLength(0);
    audit = await getAudit(harness);
    const allowedEntry = audit.entries.find(
      (entry) => entry.runId === allowedRun.run.id,
    );
    expect(allowedEntry).toMatchObject({
      decision: "allow",
      source: "rule",
      policyName: "Always allow gmail send",
    });
  });
});
