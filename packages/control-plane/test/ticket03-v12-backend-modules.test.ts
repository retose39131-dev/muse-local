import { X509Certificate } from "node:crypto";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { and, eq } from "drizzle-orm";
import { z } from "zod";
import {
  BROWSER_PERMISSION_DEFAULTS,
  CONNECTOR_ACCESSES,
  CONNECTOR_SERVICES,
  MAIN_THREAD_ID,
  type RunDto,
  type RunStatus,
} from "@muse/shared";
import type { SubagentExecutor } from "../src/chat/subagent-executor.js";
import type { TakeoverController } from "../src/chat/takeover-controller.js";
import { ApprovalCoordinator } from "../src/chat/approval-coordinator.js";
import { RunStepLedger } from "../src/chat/run-step-ledger.js";
import { toMessageDto, type RunRow } from "../src/chat/run-model.js";
import { ThreadStore } from "../src/chat/thread-store.js";
import { ToolCallCoordinator } from "../src/chat/tool-call-coordinator.js";
import { ToolExecutionService } from "../src/chat/tool-execution.js";
import { AgentToolRegistry } from "../src/agent/tools.js";
import { openDatabase, type DatabaseHandle } from "../src/db/client.js";
import {
  artifacts,
  connectorMcpServers,
  connectorMcpTools,
  connectorPermissionSettings,
  messages,
  routines,
  runs,
  sentinelPassthroughDomains,
  threads,
} from "../src/db/schema.js";
import type { RealtimeHub } from "../src/realtime/hub.js";
import { InternalCertificateAuthority } from "../src/sentinel/certificate-authority.js";
import { SentinelService } from "../src/sentinel/service.js";
import {
  parseIpv6Bytes,
  subjectAltName,
} from "../src/sentinel/x509-asn1.js";
import { UsageService } from "../src/usage/service.js";
import { createTempDir } from "./helpers.js";

const BASE_NOW = Date.parse("2026-12-28T12:00:00.000Z");

async function waitFor(check: () => boolean, timeoutMs = 1_000): Promise<void> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (check()) return;
    await new Promise((resolve) => setTimeout(resolve, 1));
  }
  throw new Error("Timed out waiting for condition");
}

function createRunHelpers(handle: DatabaseHandle) {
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
  return { getRunRow, toRunDto };
}

function insertRun(
  fixture: {
    handle: DatabaseHandle;
    nowMs: () => number;
  },
  input: {
    id: string;
    status?: string;
    title?: string;
    threadId?: string;
  },
): void {
  const now = fixture.nowMs();
  fixture.handle.db
    .insert(runs)
    .values({
      id: input.id,
      threadId: input.threadId ?? MAIN_THREAD_ID,
      status: input.status ?? "running",
      title: input.title ?? "Ticket 03 run",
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
      startedAt: input.status === "queued" ? null : now,
      completedAt: null,
    })
    .run();
}

function createApprovalFixture() {
  let now = BASE_NOW;
  const clock = () => new Date(now);
  const handle = openDatabase({ dbPath: ":memory:" });
  const events: Array<Record<string, unknown>> = [];
  const realtime = {
    broadcast: (event: Record<string, unknown>) => {
      events.push(event);
    },
  } as unknown as RealtimeHub;
  new ThreadStore({ db: handle.db, clock, realtime }).ensureMainThread();
  const sentinel = new SentinelService(handle.db, { clock });
  const usage = new UsageService({
    db: handle.db,
    clock,
    defaultMaxSteps: 20,
  });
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
  const { getRunRow, toRunDto } = createRunHelpers(handle);
  const scheduledRuns: string[] = [];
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
    scheduleRun: (runId) => scheduledRuns.push(runId),
  });
  return {
    handle,
    clock,
    nowMs: () => now,
    advance: (ms: number) => {
      now += ms;
    },
    events,
    sentinel,
    usage,
    tools,
    coordinator,
    scheduledRuns,
    terminalEvents,
  };
}

describe("Ticket 03 v12 ApprovalCoordinator deep module", () => {
  it("waits, decides, remembers, edits and revokes approvals across scopes", async () => {
    const fixture = createApprovalFixture();
    try {
      insertRun(fixture, { id: "run-approval" });
      const first = fixture.sentinel.approvals.create({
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
        createdAt: fixture.nowMs(),
        expiresAt: fixture.nowMs() + 60_000,
      });
      const waiting = fixture.coordinator.waitForApproval(first.id);
      const approved = fixture.coordinator.decideApproval(first.id, {
        action: "approve",
        scope: "always",
      });
      expect(approved).toMatchObject({
        id: first.id,
        status: "approved",
        decisionScope: "always",
        remember: true,
      });
      expect(approved.policyId).toBeTruthy();
      await expect(waiting).resolves.toMatchObject({
        id: first.id,
        status: "approved",
      });
      expect(fixture.sentinel.policies.get(approved.policyId!)).toMatchObject({
        effect: "allow",
        target: "sandbox",
        action: "probe_tool",
      });
      expect(fixture.events).toContainEqual(
        expect.objectContaining({
          type: "approval.updated",
          approval: expect.objectContaining({ id: first.id }),
        }),
      );

      const revoked = fixture.coordinator.revokeApprovalPolicy(first.id);
      expect(revoked).toMatchObject({
        policyId: approved.policyId,
        revoked: true,
      });
      expect(revoked.approval.policyRevoked).toBe(true);
      expect(fixture.sentinel.policies.get(approved.policyId!)).toBeNull();
      const audit = fixture.sentinel.listAudit().entries;
      expect(audit).toContainEqual(
        expect.objectContaining({
          reasonCode: "owner_revoked_policy",
          policyId: approved.policyId,
        }),
      );

      const siteApproval = fixture.sentinel.approvals.create({
        runId: "run-approval",
        threadId: MAIN_THREAD_ID,
        toolCallId: "call-site",
        toolName: "web_request",
        action: {
          kind: "http",
          target: "example.com",
          method: "POST",
          path: "/submit",
          params: { url: "https://example.com/submit" },
        },
        createdAt: fixture.nowMs(),
        expiresAt: fixture.nowMs() + 60_000,
      });
      const siteDecided = fixture.coordinator.decideApproval(siteApproval.id, {
        action: "approve",
        scope: "site",
      });
      expect(siteDecided).toMatchObject({
        status: "approved",
        decisionScope: "site",
      });
      const sitePolicy = fixture.sentinel.policies.get(siteDecided.policyId!);
      expect(sitePolicy).toMatchObject({
        effect: "allow",
        host: "example.com",
      });

      const editedApproval = fixture.sentinel.approvals.create({
        runId: "run-approval",
        threadId: MAIN_THREAD_ID,
        toolCallId: "call-edit",
        toolName: "probe_tool",
        action: {
          kind: "tool",
          target: "sandbox",
          method: "probe_tool",
          params: { target: "notes" },
        },
        createdAt: fixture.nowMs(),
        expiresAt: fixture.nowMs() + 60_000,
      });
      expect(() =>
        fixture.coordinator.decideApproval(editedApproval.id, {
          action: "edit_approve",
          params: { target: "" },
        }),
      ).toThrowError(/failed validation/);
      const edited = fixture.coordinator.decideApproval(editedApproval.id, {
        action: "edit_approve",
        params: { target: "updated-target" },
      });
      expect(edited).toMatchObject({
        status: "edited",
        editedParams: { target: "updated-target" },
        decisionScope: "once",
      });

      const deniedApproval = fixture.sentinel.approvals.create({
        runId: "run-approval",
        threadId: MAIN_THREAD_ID,
        toolCallId: "call-deny",
        toolName: "probe_tool",
        action: {
          kind: "tool",
          target: "sandbox",
          method: "probe_tool",
          params: { target: "notes" },
        },
        createdAt: fixture.nowMs(),
        expiresAt: fixture.nowMs() + 60_000,
      });
      const denied = fixture.coordinator.decideApproval(deniedApproval.id, {
        action: "deny",
        feedback: "  Too risky  ",
      });
      expect(denied).toMatchObject({
        status: "denied",
        feedback: "Too risky",
        remember: false,
      });

      const unscoped = fixture.sentinel.approvals.create({
        runId: null,
        threadId: MAIN_THREAD_ID,
        toolCallId: "call-task",
        toolName: "probe_tool",
        action: {
          kind: "tool",
          target: "sandbox",
          method: "probe_tool",
          params: { target: "notes" },
        },
        createdAt: fixture.nowMs(),
        expiresAt: fixture.nowMs() + 60_000,
      });
      expect(() =>
        fixture.coordinator.decideApproval(unscoped.id, {
          action: "approve",
          scope: "task",
        }),
      ).toThrowError(/requires an approval bound to a Run/);
    } finally {
      fixture.coordinator.close();
      fixture.handle.close();
    }
  });

  it("rolls back persistent allow policy creation if approvals.decide() throws", () => {
    const fixture = createApprovalFixture();
    try {
      const pending = fixture.sentinel.approvals.create({
        runId: null,
        threadId: MAIN_THREAD_ID,
        toolCallId: "call-rollback",
        toolName: "probe_tool",
        action: {
          kind: "tool",
          target: "sandbox",
          method: "probe_tool",
          params: { target: "notes" },
        },
        createdAt: fixture.nowMs(),
        expiresAt: fixture.nowMs() + 60_000,
      });
      const policiesBefore = fixture.sentinel.policies.list().length;
      const originalDecide = fixture.sentinel.approvals.decide.bind(
        fixture.sentinel.approvals,
      );
      fixture.sentinel.approvals.decide = () => {
        throw new Error("simulated decide failure");
      };
      try {
        expect(() =>
          fixture.coordinator.decideApproval(pending.id, {
            action: "approve",
            scope: "always",
          }),
        ).toThrowError(/simulated decide failure/);
      } finally {
        fixture.sentinel.approvals.decide = originalDecide;
      }
      expect(fixture.sentinel.policies.list().length).toBe(policiesBefore);
      expect(fixture.sentinel.approvals.get(pending.id)?.status).toBe(
        "pending",
      );
    } finally {
      fixture.coordinator.close();
      fixture.handle.close();
    }
  });

  it("expires due approvals, cancels suspended Runs and relaxes exhausted budgets", async () => {
    const fixture = createApprovalFixture();
    try {
      insertRun(fixture, {
        id: "run-waiting",
        status: "waiting_approval",
      });
      const expiring = fixture.sentinel.approvals.create({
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
        createdAt: fixture.nowMs(),
        expiresAt: fixture.nowMs() + 100,
      });
      const waiting = fixture.coordinator.waitForApproval(expiring.id);
      const phaseWait = fixture.coordinator.waitForApprovalPhase(
        "run-waiting",
        new AbortController().signal,
      );
      fixture.advance(200);
      const expired = fixture.coordinator.expireDueApprovals();
      expect(expired.map((approval) => approval.id)).toEqual([expiring.id]);
      expect(expired[0]).toMatchObject({ status: "expired" });
      await expect(waiting).resolves.toMatchObject({ status: "expired" });
      await expect(phaseWait).resolves.toBeUndefined();
      expect(
        fixture.handle.db
          .select()
          .from(runs)
          .where(eq(runs.id, "run-waiting"))
          .get(),
      ).toMatchObject({
        status: "cancelled",
        error: "Approval expired before the Owner responded",
      });
      expect(fixture.terminalEvents).toContainEqual({
        runId: "run-waiting",
        status: "cancelled",
      });

      insertRun(fixture, {
        id: "run-budget",
        status: "budget_exceeded",
      });
      const relaxed = fixture.coordinator.relaxRunBudget("run-budget", {
        maxSteps: 30,
      });
      expect(relaxed).toMatchObject({
        id: "run-budget",
        status: "queued",
        error: null,
      });
      expect(fixture.scheduledRuns).toContain("run-budget");
      expect(
        fixture.handle.db
          .select()
          .from(runs)
          .where(eq(runs.id, "run-budget"))
          .get(),
      ).toMatchObject({ status: "queued", error: null, completedAt: null });
      expect(() =>
        fixture.coordinator.relaxRunBudget("run-budget", {}),
      ).toThrowError(/does not need a budget relaxation/);
    } finally {
      fixture.coordinator.close();
      fixture.handle.close();
    }
  });
});

function createToolCallFixture() {
  let now = BASE_NOW;
  const clock = () => new Date(now);
  const handle = openDatabase({ dbPath: ":memory:" });
  const events: Array<Record<string, unknown>> = [];
  const realtime = {
    broadcast: (event: Record<string, unknown>) => {
      events.push(event);
    },
  } as unknown as RealtimeHub;
  new ThreadStore({ db: handle.db, clock, realtime }).ensureMainThread();
  const sentinel = new SentinelService(handle.db, { clock });
  const usage = new UsageService({
    db: handle.db,
    clock,
    defaultMaxSteps: 20,
  });
  const tools = new AgentToolRegistry();
  const notesWrites: Array<Record<string, unknown>> = [];
  const echoCalls: Array<Record<string, unknown>> = [];
  tools.register({
    name: "echo_tool",
    description: "Echo a value",
    paramsSchema: z.object({ value: z.string().min(1) }),
    buildAction: (params) => ({
      kind: "tool",
      target: "sandbox",
      method: "echo_tool",
      params,
      access: "read",
    }),
    execute: async (params) => {
      echoCalls.push(params);
      return { echoed: params.value };
    },
  });
  tools.register({
    name: "notes_write",
    description: "Write a note",
    paramsSchema: z.object({ value: z.string().min(1) }),
    buildAction: (params) => ({
      kind: "tool",
      target: "notes",
      method: "notes_write",
      params,
      access: "write",
    }),
    execute: async (params) => {
      notesWrites.push(params);
      return { saved: params.value };
    },
  });
  const { getRunRow, toRunDto } = createRunHelpers(handle);
  const scheduledRuns: string[] = [];
  const terminalEvents: Array<{ runId: string; status: string }> = [];
  const approvals = new ApprovalCoordinator({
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
  const runSteps = new RunStepLedger({ db: handle.db, realtime, getRunRow });
  const emitRunUpdated = (runId: string) => {
    const row = getRunRow(runId);
    if (row) {
      realtime.broadcast({
        type: "run.updated",
        threadId: row.threadId,
        run: toRunDto(row),
      });
    }
  };
  const toolExecution = new ToolExecutionService({
    db: handle.db,
    clock,
    tools,
    realtime,
    taint: sentinel.taint,
    audit: sentinel.audit,
    getRunRow,
    serializeMessage: (row) => toMessageDto(row),
    executeSubagent: async () => {
      throw new Error("not used in this test");
    },
    updateRunStep: (stepId, patch) => runSteps.update(stepId, patch),
    emitRunStep: (step) => runSteps.emit(step),
    emitRunUpdated,
  });
  const statusPhrases: Array<{ runId: string; phrase: string }> = [];
  const coordinator = new ToolCallCoordinator({
    db: handle.db,
    clock,
    tools,
    sentinel,
    realtime,
    approvals,
    takeover: {
      waitForRunResume: async () => {},
    } as unknown as TakeoverController,
    toolExecution,
    subagents: {
      runConcurrentToolBatch: async () => {},
      setStatusPhrase: () => {},
    } as unknown as Pick<
      SubagentExecutor,
      "runConcurrentToolBatch" | "setStatusPhrase"
    >,
    runSteps,
    getRunRow,
    updateRunStatusPhrase: (runId, phrase) =>
      statusPhrases.push({ runId, phrase }),
    emitRunUpdated,
    isClosed: () => false,
  });
  return {
    handle,
    nowMs: () => now,
    advance: (ms: number) => {
      now += ms;
    },
    events,
    sentinel,
    tools,
    approvals,
    coordinator,
    runSteps,
    echoCalls,
    notesWrites,
    statusPhrases,
  };
}

describe("Ticket 03 v12 ToolCallCoordinator deep module", () => {
  it("executes multi-step tool calls and records failed steps without breaking the sequence", async () => {
    const fixture = createToolCallFixture();
    try {
      insertRun(fixture, { id: "run-tools" });
      const result = await fixture.coordinator.handleToolCalls({
        runId: "run-tools",
        threadId: MAIN_THREAD_ID,
        toolCalls: [
          { id: "call-ok", name: "echo_tool", arguments: { value: "hello" } },
          { id: "call-unknown", name: "missing_tool", arguments: {} },
          { id: "call-invalid", name: "echo_tool", arguments: { value: "" } },
          { id: "call-ok-2", name: "echo_tool", arguments: { value: "world" } },
        ],
        nextStepIndex: 0,
        controller: new AbortController(),
      });
      expect(result.nextStepIndex).toBe(4);
      expect(fixture.echoCalls).toEqual([{ value: "hello" }, { value: "world" }]);

      const toolMessages = fixture.handle.db
        .select()
        .from(messages)
        .where(and(eq(messages.runId, "run-tools"), eq(messages.role, "tool")))
        .all();
      expect(toolMessages.map((message) => message.toolCallId)).toEqual([
        "call-ok",
        "call-unknown",
        "call-invalid",
        "call-ok-2",
      ]);
      expect(JSON.parse(toolMessages[0]!.content)).toEqual({
        echoed: "hello",
      });
      expect(JSON.parse(toolMessages[1]!.content)).toEqual({
        error: "Unknown tool: missing_tool",
      });
      expect(JSON.parse(toolMessages[2]!.content)).toMatchObject({
        error: "Invalid tool arguments",
        issues: [expect.objectContaining({ path: "value" })],
      });
      expect(JSON.parse(toolMessages[3]!.content)).toEqual({
        echoed: "world",
      });

      const steps = fixture.runSteps.list("run-tools");
      expect(steps.map((step) => step.status)).toEqual([
        "completed",
        "failed",
        "failed",
        "completed",
      ]);
      expect(steps[1]).toMatchObject({
        toolName: "missing_tool",
        error: "Unknown tool: missing_tool",
      });
      expect(steps[2]!.error).toContain("Invalid tool arguments: value");
      expect(
        fixture.events.filter(
          (event) =>
            event.type === "run.step" && event.runId === "run-tools",
        ),
      ).not.toHaveLength(0);
      expect(fixture.statusPhrases.length).toBeGreaterThan(0);
    } finally {
      fixture.approvals.close();
      fixture.handle.close();
    }
  });

  it("pauses for approval and resumes with approved, edited and denied outcomes", async () => {
    const fixture = createToolCallFixture();
    try {
      insertRun(fixture, { id: "run-approval-tools" });
      const pending = fixture.coordinator.handleToolCalls({
        runId: "run-approval-tools",
        threadId: MAIN_THREAD_ID,
        toolCalls: [
          {
            id: "call-write",
            name: "notes_write",
            arguments: { value: "draft" },
          },
        ],
        nextStepIndex: 0,
        controller: new AbortController(),
      });
      await waitFor(
        () => fixture.sentinel.approvals.list({ status: "pending" }).length === 1,
      );
      const approval = fixture.sentinel.approvals.list({
        status: "pending",
      })[0]!;
      expect(
        fixture.handle.db
          .select()
          .from(runs)
          .where(eq(runs.id, "run-approval-tools"))
          .get(),
      ).toMatchObject({ status: "waiting_approval" });
      expect(fixture.runSteps.list("run-approval-tools")[0]).toMatchObject({
        status: "waiting_approval",
      });
      expect(fixture.events).toContainEqual(
        expect.objectContaining({
          type: "approval.created",
          approval: expect.objectContaining({ id: approval.id }),
        }),
      );
      fixture.approvals.decideApproval(approval.id, {
        action: "edit_approve",
        params: { value: "edited draft" },
      });
      await expect(pending).resolves.toEqual({ nextStepIndex: 1 });
      expect(fixture.notesWrites).toEqual([{ value: "edited draft" }]);
      expect(
        fixture.handle.db
          .select()
          .from(runs)
          .where(eq(runs.id, "run-approval-tools"))
          .get(),
      ).toMatchObject({ status: "running" });
      expect(fixture.runSteps.list("run-approval-tools")[0]).toMatchObject({
        status: "completed",
      });
      const executedMessage = fixture.handle.db
        .select()
        .from(messages)
        .where(eq(messages.runId, "run-approval-tools"))
        .get();
      expect(JSON.parse(executedMessage!.content)).toEqual({
        saved: "edited draft",
      });

      const deniedPending = fixture.coordinator.handleToolCalls({
        runId: "run-approval-tools",
        threadId: MAIN_THREAD_ID,
        toolCalls: [
          {
            id: "call-write-denied",
            name: "notes_write",
            arguments: { value: "unsafe" },
          },
        ],
        nextStepIndex: 1,
        controller: new AbortController(),
      });
      await waitFor(
        () => fixture.sentinel.approvals.list({ status: "pending" }).length === 1,
      );
      const deniedApproval = fixture.sentinel.approvals.list({
        status: "pending",
      })[0]!;
      fixture.approvals.decideApproval(deniedApproval.id, {
        action: "deny",
        feedback: "Do not write this",
      });
      await expect(deniedPending).resolves.toEqual({ nextStepIndex: 2 });
      expect(fixture.notesWrites).toHaveLength(1);
      const deniedStep = fixture.runSteps.list("run-approval-tools")[1];
      expect(deniedStep).toMatchObject({
        status: "denied",
        error: "Denied by Owner: Do not write this",
      });
      const deniedMessage = fixture.handle.db
        .select()
        .from(messages)
        .where(eq(messages.toolCallId, "call-write-denied"))
        .get();
      expect(JSON.parse(deniedMessage!.content)).toMatchObject({
        decision: "denied",
        feedback: "Do not write this",
      });
    } finally {
      fixture.approvals.close();
      fixture.handle.close();
    }
  });

  it("records Sentinel denials and invalid sub-agent tool calls as failed steps", async () => {
    const fixture = createToolCallFixture();
    try {
      insertRun(fixture, { id: "run-denied" });
      fixture.sentinel.policies.create({
        name: "Deny echo tool",
        effect: "deny",
        target: "sandbox",
        action: "echo_tool",
      });
      const result = await fixture.coordinator.handleToolCalls({
        runId: "run-denied",
        threadId: MAIN_THREAD_ID,
        toolCalls: [
          { id: "call-denied", name: "echo_tool", arguments: { value: "x" } },
        ],
        nextStepIndex: 0,
        controller: new AbortController(),
      });
      expect(result.nextStepIndex).toBe(1);
      expect(fixture.echoCalls).toEqual([]);
      expect(fixture.runSteps.list("run-denied")[0]).toMatchObject({
        status: "denied",
      });
      const deniedMessage = fixture.handle.db
        .select()
        .from(messages)
        .where(eq(messages.toolCallId, "call-denied"))
        .get();
      expect(JSON.parse(deniedMessage!.content)).toMatchObject({
        decision: "deny",
        policy: "Deny echo tool",
      });

      const subagent = {
        index: 1,
        label: "探索",
        messages: [],
        allowedTools: new Set(["echo_tool"]),
      };
      const blocked = await fixture.coordinator.handleToolCalls({
        runId: "run-denied",
        threadId: MAIN_THREAD_ID,
        toolCalls: [
          {
            id: "call-subagent-blocked",
            name: "notes_write",
            arguments: { value: "x" },
          },
        ],
        nextStepIndex: 1,
        controller: new AbortController(),
        subagent,
      });
      expect(blocked.nextStepIndex).toBe(2);
      expect(subagent.messages).toContainEqual(
        expect.objectContaining({
          role: "tool",
          toolCallId: "call-subagent-blocked",
          content: JSON.stringify({
            error: "Tool notes_write is not available to sub-agents",
          }),
        }),
      );
      expect(fixture.runSteps.list("run-denied")[1]).toMatchObject({
        status: "failed",
        error: "Tool notes_write is not available to sub-agents",
      });
    } finally {
      fixture.approvals.close();
      fixture.handle.close();
    }
  });
});

describe("Ticket 03 v12 SecuritySettingsService overview builder", () => {
  it("groups browser, connector, tool, website, space, routine and network permissions after updates", () => {
    const handle = openDatabase({ dbPath: ":memory:" });
    try {
      let now = BASE_NOW;
      const clock = () => new Date(now);
      const sentinel = new SentinelService(handle.db, { clock });
      const service = sentinel.securitySettings;
      handle.db
        .insert(threads)
        .values({
          id: MAIN_THREAD_ID,
          kind: "main",
          title: "Main Chat",
          createdAt: now,
          updatedAt: now,
        })
        .run();
      handle.db
        .insert(connectorPermissionSettings)
        .values({
          connector: "gmail",
          access: "write",
          effect: "allow",
          updatedAt: now,
        })
        .run();
      handle.db
        .insert(connectorMcpServers)
        .values({
          id: "srv-1",
          name: "Notes",
          transport: "http",
          url: "https://mcp.example.test",
          status: "connected",
          createdAt: now,
          updatedAt: now,
        })
        .run();
      handle.db
        .insert(connectorMcpTools)
        .values([
          {
            id: "tool-1",
            serverId: "srv-1",
            name: "search",
            agentToolName: "mcp_notes_search",
            discoveredAt: now,
            updatedAt: now,
          },
          {
            id: "tool-2",
            serverId: "srv-1",
            name: "create",
            agentToolName: "mcp_notes_create",
            discoveredAt: now,
            updatedAt: now,
          },
        ])
        .run();
      handle.db
        .insert(artifacts)
        .values([
          {
            id: "art-html",
            title: "Space page",
            fileName: "space.html",
            storagePath: "library/space.html",
            mimeType: "text/html",
            size: 120,
            createdAt: now,
          },
          {
            id: "art-md",
            title: "Notes",
            fileName: "notes.md",
            storagePath: "library/notes.md",
            mimeType: "text/markdown",
            size: 80,
            createdAt: now + 1,
          },
        ])
        .run();
      handle.db
        .insert(routines)
        .values([
          {
            id: "routine-cron",
            name: "Morning report",
            scheduleType: "cron",
            cronExpression: "0 8 * * *",
            instruction: "Summarize inbox",
            threadId: MAIN_THREAD_ID,
            enabled: true,
            createdAt: now,
            updatedAt: now,
          },
          {
            id: "routine-paused",
            name: "Evening reminder",
            scheduleType: "once",
            runAt: now + 60_000,
            instruction: "Remind me",
            threadId: MAIN_THREAD_ID,
            enabled: false,
            createdAt: now + 1,
            updatedAt: now + 1,
          },
        ])
        .run();
      handle.db
        .insert(sentinelPassthroughDomains)
        .values([
          {
            id: "dom-allow",
            domain: "api.example.com",
            description: "API",
            enabled: true,
            createdAt: now,
            updatedAt: now,
          },
          {
            id: "dom-deny",
            domain: "blocked.example.com",
            description: "Blocked",
            enabled: false,
            createdAt: now + 1,
            updatedAt: now + 1,
          },
        ])
        .run();

      service.updateBrowserPermissions({ visit: "deny" });
      service.updatePresets({
        connectorDefault: "always",
        networkDefault: "partial",
      });
      const websitePolicy = sentinel.policies.create({
        name: "Allow docs",
        effect: "allow",
        host: "docs.example.com",
      });
      const connectorPolicy = sentinel.policies.create({
        name: "Gmail send ask",
        effect: "ask",
        connector: "gmail",
        action: "send_email",
      });
      const toolPolicy = sentinel.policies.create({
        name: "Shell ask",
        effect: "ask",
        target: "sandbox",
        action: "run_command",
      });

      const overview = service.getOverview();
      expect(overview.groups.map((group) => group.id)).toEqual([
        "browser_permissions",
        "permission_presets",
        "connectors",
        "tool_policies",
        "websites",
        "spaces",
        "routines",
        "direct_network",
      ]);
      const byId = new Map(
        overview.groups.map((group) => [group.id, group]),
      );

      const browser = byId.get("browser_permissions")!;
      expect(browser.count).toBe(5);
      expect(browser.items.find((item) => item.id === "browser:visit")).toMatchObject({
        effect: "deny",
        editable: true,
        navigateTab: "browser",
      });

      const presets = byId.get("permission_presets")!;
      expect(presets.items).toContainEqual(
        expect.objectContaining({
          id: "preset:connectorDefault",
          detail: "Always ask",
          presetValue: "always",
          effect: null,
        }),
      );
      expect(presets.items).toContainEqual(
        expect.objectContaining({
          id: "preset:networkDefault",
          detail: "Ask before some actions",
          presetValue: "partial",
        }),
      );

      const connectors = byId.get("connectors")!;
      expect(connectors.count).toBe(
        CONNECTOR_SERVICES.length * CONNECTOR_ACCESSES.length + 1 + 1,
      );
      expect(connectors.items).toContainEqual(
        expect.objectContaining({
          id: "gmail:write",
          detail: "Preset: Always ask",
          effect: "ask",
          kind: "connector",
        }),
      );
      expect(connectors.items).toContainEqual(
        expect.objectContaining({
          id: "mcp:srv-1",
          name: "MCP · Notes",
          detail: "http · connected · 2 tools",
          kind: "mcp",
          effect: null,
        }),
      );
      expect(connectors.items).toContainEqual(
        expect.objectContaining({
          id: connectorPolicy.id,
          name: "Gmail send ask",
          effect: "ask",
          kind: "connector",
        }),
      );

      const toolsGroup = byId.get("tool_policies")!;
      expect(toolsGroup.items).toEqual([
        expect.objectContaining({
          id: toolPolicy.id,
          name: "Shell ask",
          detail: "target=sandbox · action=run_command",
          effect: "ask",
          kind: "tool_policy",
          editable: true,
        }),
      ]);
      const websites = byId.get("websites")!;
      expect(websites.items).toEqual([
        expect.objectContaining({
          id: websitePolicy.id,
          name: "docs.example.com",
          detail: "Allow docs",
          effect: "allow",
          kind: "website_policy",
          editable: true,
        }),
      ]);
      const spaces = byId.get("spaces")!;
      expect(spaces.items.map((item) => item.id)).toEqual(["art-html"]);
      expect(spaces.items[0]).toMatchObject({
        name: "Space page",
        detail: "space.html",
        navigateTab: "library",
      });
      const routineGroup = byId.get("routines")!;
      expect(routineGroup.items).toEqual([
        expect.objectContaining({
          id: "routine-cron",
          detail: "0 8 * * *",
          navigateTab: "notifications",
        }),
        expect.objectContaining({
          id: "routine-paused",
          detail: "paused",
        }),
      ]);
      const network = byId.get("direct_network")!;
      expect(network.items).toContainEqual(
        expect.objectContaining({
          id: "dom-allow",
          name: "api.example.com",
          effect: "allow",
        }),
      );
      expect(network.items).toContainEqual(
        expect.objectContaining({
          id: "dom-deny",
          name: "blocked.example.com",
          effect: "deny",
        }),
      );

      const reset = service.resetDefaults();
      expect(reset).toEqual({
        permissions: { ...BROWSER_PERMISSION_DEFAULTS },
        presets: { connectorDefault: "partial", networkDefault: "partial" },
        policiesRemoved: 3,
      });
      expect(service.getOverview().groups.find((g) => g.id === "websites")?.items).toEqual([]);
    } finally {
      handle.close();
    }
  });
});

describe("Ticket 03 v12 InternalCertificateAuthority and X.509 ASN.1 primitives", () => {
  it("parses compressed IPv6 addresses and encodes IPv4/IPv6/DNS subjectAltName extensions", () => {
    expect(parseIpv6Bytes("::1")?.toString("hex")).toBe(
      "00000000000000000000000000000001",
    );
    expect(parseIpv6Bytes("2001:db8::1")?.toString("hex")).toBe(
      "20010db8000000000000000000000001",
    );
    expect(parseIpv6Bytes("::ffff:127.0.0.1")?.toString("hex")).toBe(
      "00000000000000000000ffff7f000001",
    );
    expect(parseIpv6Bytes("2001:db8:::1")).toBeNull();
    expect(parseIpv6Bytes("example.com")).toBeNull();

    const ipv6San = subjectAltName("2001:db8::1");
    expect(ipv6San.toString("hex")).toBe(
      "3012871020010db8000000000000000000000001",
    );
    const ipv4MappedSan = subjectAltName("::ffff:127.0.0.1");
    expect(ipv4MappedSan.toString("hex")).toBe(
      "3012871000000000000000000000ffff7f000001",
    );
    const ipv4San = subjectAltName("127.0.0.1");
    expect(ipv4San.toString("hex")).toContain("87047f000001");
    const dnsSan = subjectAltName("LocalHost");
    expect(dnsSan.toString("hex")).toContain(
      Buffer.from("localhost", "ascii").toString("hex"),
    );
  });

  it("issues verifiable PEM certificates for DNS names, IPv4 and compressed IPv6 SANs and persists the CA", async () => {
    const ca = InternalCertificateAuthority.createEphemeral();
    expect(ca.certificate.ca).toBe(true);
    expect(ca.certificate.subject).toContain("Muse Sentinel Local Root CA");
    expect(InternalCertificateAuthority.createEphemeral().certPem).not.toBe(
      ca.certPem,
    );

    const dns = ca.issueCertificate("Example.LOCAL");
    const dnsCert = new X509Certificate(dns.certPem);
    expect(dnsCert.subjectAltName).toBe("DNS:example.local");
    expect(dnsCert.checkHost("example.local")).toBe("example.local");
    expect(dnsCert.verify(ca.certificate.publicKey)).toBe(true);

    const ipv4 = ca.issueCertificate("127.0.0.1");
    const ipv4Cert = new X509Certificate(ipv4.certPem);
    expect(ipv4Cert.subjectAltName).toBe("IP Address:127.0.0.1");
    expect(ipv4Cert.checkIP("127.0.0.1")).toBe("127.0.0.1");
    expect(ipv4Cert.verify(ca.certificate.publicKey)).toBe(true);

    const ipv6Loopback = ca.issueCertificate("::1");
    const ipv6LoopbackCert = new X509Certificate(ipv6Loopback.certPem);
    expect(ipv6LoopbackCert.subjectAltName).toBe(
      "IP Address:0:0:0:0:0:0:0:1",
    );
    expect(ipv6LoopbackCert.checkIP("::1")).toBe("::1");
    expect(ipv6LoopbackCert.verify(ca.certificate.publicKey)).toBe(true);

    const ipv6 = ca.issueCertificate("[2001:db8::1]");
    const ipv6Cert = new X509Certificate(ipv6.certPem);
    expect(ipv6Cert.subjectAltName).toBe(
      "IP Address:2001:DB8:0:0:0:0:0:1",
    );
    expect(ipv6Cert.checkIP("2001:db8::1")).toBe("2001:db8::1");
    expect(ipv6Cert.verify(ca.certificate.publicKey)).toBe(true);

    const ipv4Mapped = ca.issueCertificate("[::ffff:127.0.0.1]");
    const ipv4MappedCert = new X509Certificate(ipv4Mapped.certPem);
    expect(ipv4MappedCert.subjectAltName).toMatch(/^IP Address:/);
    expect(ipv4MappedCert.subjectAltName).not.toContain("DNS:");
    expect(ipv4MappedCert.verify(ca.certificate.publicKey)).toBe(true);

    const repeated = ca.issueCertificate("example.local");
    expect(repeated).toEqual(dns);
    const context = ca.secureContextFor("example.local");
    expect(ca.secureContextFor("EXAMPLE.local")).toBe(context);
    expect(() => ca.issueCertificate("   ")).toThrowError(
      /empty host/,
    );

    const temp = await createTempDir("t03-v12-ca");
    try {
      const persisted = InternalCertificateAuthority.loadOrCreate(temp.dir);
      expect(persisted.certPath).toBe(path.join(temp.dir, "ca.crt"));
      expect(persisted.keyPath).toBe(path.join(temp.dir, "ca-key.pem"));
      const reloaded = InternalCertificateAuthority.loadOrCreate(temp.dir);
      expect(reloaded.certPem).toBe(persisted.certPem);
      const leaf = reloaded.issueCertificate("localhost");
      const leafCert = new X509Certificate(leaf.certPem);
      expect(leafCert.verify(reloaded.certificate.publicKey)).toBe(true);
      expect(leafCert.checkHost("localhost")).toBe("localhost");
    } finally {
      await temp.cleanup();
    }
  });
});

describe("Ticket 03 v12 decomposed module import graph", () => {
  it("keeps the extracted modules wired and free of circular ESM imports", () => {
    const srcRoot = fileURLToPath(new URL("../src", import.meta.url));
    const requiredModules = [
      "chat/approval-decision-effects.ts",
      "chat/tool-call-resolution.ts",
      "sentinel/security-overview-builder.ts",
      "sentinel/x509-asn1.ts",
    ];
    for (const relativePath of requiredModules) {
      expect(
        existsSync(path.join(srcRoot, relativePath)),
        `missing extracted module ${relativePath}`,
      ).toBe(true);
    }
    const wiring: Array<[string, string]> = [
      ["chat/approval-coordinator.ts", "approval-decision-effects"],
      ["chat/tool-call-coordinator.ts", "tool-call-resolution"],
      ["sentinel/security-settings-service.ts", "security-overview-builder"],
      ["sentinel/certificate-authority.ts", "x509-asn1"],
    ];
    for (const [target, leaf] of wiring) {
      const source = readFileSync(path.join(srcRoot, target), "utf8");
      expect(source).toMatch(
        new RegExp(`from\\s+["']\\./${leaf}\\.js["']`),
      );
    }

    const files: string[] = [];
    const walk = (dir: string): void => {
      for (const entry of readdirSync(dir, { withFileTypes: true })) {
        if (entry.name === "node_modules" || entry.name === "dist") continue;
        const full = path.join(dir, entry.name);
        if (entry.isDirectory()) walk(full);
        else if (
          entry.isFile() &&
          entry.name.endsWith(".ts") &&
          !entry.name.endsWith(".test.ts")
        ) {
          files.push(full);
        }
      }
    };
    walk(srcRoot);
    const fileSet = new Set(files);
    const importRe =
      /(?:^|\n)\s*(?:import|export)\s+(?:type\s+)?(?:[^'";]*?\s+from\s+)?["']([^"']+)["']/g;
    const graph = new Map<string, string[]>();
    for (const file of files) {
      const source = readFileSync(file, "utf8");
      const dependencies: string[] = [];
      for (const match of source.matchAll(importRe)) {
        const specifier = match[1]!;
        if (!specifier.startsWith(".")) continue;
        const resolved = path.resolve(
          path.dirname(file),
          specifier.replace(/\.js$/, ".ts"),
        );
        if (fileSet.has(resolved)) dependencies.push(resolved);
      }
      graph.set(file, dependencies);
    }
    const visiting = new Set<string>();
    const visited = new Set<string>();
    const cycles: string[][] = [];
    const stack: string[] = [];
    const visit = (file: string): void => {
      if (visiting.has(file)) {
        const index = stack.indexOf(file);
        cycles.push(
          [...stack.slice(index), file].map((item) =>
            path.relative(srcRoot, item),
          ),
        );
        return;
      }
      if (visited.has(file)) return;
      visiting.add(file);
      stack.push(file);
      for (const dependency of graph.get(file) ?? []) visit(dependency);
      stack.pop();
      visiting.delete(file);
      visited.add(file);
    };
    for (const file of files) visit(file);
    expect(cycles).toEqual([]);
  });
});
