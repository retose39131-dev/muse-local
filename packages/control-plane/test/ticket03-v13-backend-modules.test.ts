import { existsSync, readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { asc, eq } from "drizzle-orm";
import { Hono } from "hono";
import { describe, expect, it } from "vitest";
import {
  APPROVAL_DECISIONS,
  MAIN_THREAD_ID,
  APPROVAL_DECISION_KINDS,
  APPROVAL_DECISION_SCOPES,
  APPROVAL_HISTORY_FILTERS,
  APPROVAL_ICON_KINDS,
  APPROVAL_RISK_LEVELS,
  APPROVAL_STATUSES,
  AUDIT_SOURCES,
  DEFAULT_APPROVAL_TIMEOUT_MS,
  POLICY_EFFECTS,
  SENSITIVE_WRITE_CATEGORIES,
  SENTINEL_ACTION_KINDS,
  SENTINEL_PROXY_TOOL_NAME,
  SENTINEL_REASON_CODES,
  SENTINEL_REASON_TEMPLATES,
  SENTINEL_SIMULATE_TAINT_MODES,
  SANDBOX_RPC_METHODS,
  approvalDecisionRequestSchema,
  browserRefSchema,
  formatSentinelReason,
  passthroughDomainCreateRequestSchema,
  passthroughDomainUpdateRequestSchema,
  policyCreateRequestSchema,
  policyReorderRequestSchema,
  policyUpdateRequestSchema,
  sandboxFileWriteRequestSchema,
  sandboxProxyAuthSchema,
  sandboxResetRequestSchema,
  sandboxRpcFailureSchema,
  sandboxRpcRequestSchema,
  sentinelSimulateRequestSchema,
  standInTokenCreateRequestSchema,
  type ApprovalDto,
  type AuditLogSummaryDto,
  type CalendarAgendaResponse,
  type ConnectorListResponse,
  type GmailInboxResponse,
  type GmailMessageDetailResponse,
  type GoogleWorkspaceConnectorDto,
  type McpServerDto,
  type McpServerListResponse,
  type McpServerTestResponse,
  type PassthroughDomainDto,
  type PolicyDto,
  type RunDto,
  type RunStatus,
  type SandboxRpcRequest,
  type SandboxRpcResponse,
  type StandInTokenDto,
} from "@muse/shared";
import type { ActivitySummarizer } from "../src/chat/activity-summarizer.js";
import type { GoogleWorkspaceConnectorService } from "../src/connectors/service.js";
import type { McpConnectorService } from "../src/connectors/mcp/service.js";
import type { MuseAppEnv } from "../src/http/context.js";
import { registerConnectorRoutes } from "../src/http/routes/connectors-routes.js";
import type { ApprovalCoordinator } from "../src/chat/approval-coordinator.js";
import { RunQueueManager } from "../src/chat/run-queue-manager.js";
import { resolveRunKind, type RunRow } from "../src/chat/run-model.js";
import { RunStepLedger } from "../src/chat/run-step-ledger.js";
import { ThreadStore } from "../src/chat/thread-store.js";
import type { TakeoverController } from "../src/chat/takeover-controller.js";
import { openDatabase } from "../src/db/client.js";
import { runSteering, runs, runSteps } from "../src/db/schema.js";
import {
  createAbortError,
  llmContentText as gatewayLlmContentText,
} from "../src/llm/gateway.js";
import {
  extractRawReasoningText,
  llmContentText,
  normalizeArguments,
  toModelMessages,
  toToolSet,
} from "../src/llm/llm-message-adapter.js";
import type { ModelSettingsService } from "../src/llm/settings.js";
import type { NotificationService } from "../src/notifications/service.js";
import type { RealtimeHub } from "../src/realtime/hub.js";
import { SentinelService } from "../src/sentinel/service.js";

const REPO_ROOT = fileURLToPath(new URL("../../..", import.meta.url));

function readRepoFile(relativePath: string): string {
  return readFileSync(path.join(REPO_ROOT, relativePath), "utf8");
}

describe("Ticket 03 v13 shared sandbox RPC decomposition", () => {
  it("keeps the sandbox RPC public surface behind the decomposed schema and type modules", () => {
    const facade = readRepoFile("packages/shared/src/sandbox-rpc.ts");
    expect(
      existsSync(
        path.join(REPO_ROOT, "packages/shared/src/sandbox-rpc-schemas.ts"),
      ),
    ).toBe(true);
    expect(
      existsSync(
        path.join(REPO_ROOT, "packages/shared/src/sandbox-rpc-types.ts"),
      ),
    ).toBe(true);
    expect(facade).toContain("./sandbox-rpc-schemas.js");
    expect(facade).toContain("./sandbox-rpc-types.js");

    expect(SANDBOX_RPC_METHODS).toContain("fs.read");
    expect(SANDBOX_RPC_METHODS).toContain("browser.takeover.lock");
    expect(SANDBOX_RPC_METHODS).toContain("workspace.reset");

    const fsRead: SandboxRpcRequest = sandboxRpcRequestSchema.parse({
      method: "fs.read",
      path: "/workspace/notes.md",
    });
    expect(fsRead).toEqual({
      method: "fs.read",
      path: "/workspace/notes.md",
    });
    expect(
      sandboxRpcRequestSchema.safeParse({ method: "fs.read", path: "" })
        .success,
    ).toBe(false);
    expect(
      sandboxRpcRequestSchema.safeParse({
        method: "browser.navigate",
        runId: "run-1",
        url: "ftp://example.com",
      }).success,
    ).toBe(false);
    expect(
      sandboxRpcRequestSchema.safeParse({
        method: "browser.navigate",
        runId: "run-1",
        url: "https://example.com",
      }).success,
    ).toBe(true);
    expect(browserRefSchema.safeParse("[ref=e12]").success).toBe(true);
    expect(browserRefSchema.safeParse("not-a-ref").success).toBe(false);
    expect(
      sandboxProxyAuthSchema.safeParse({
        username: "owner",
        password: "secret",
      }).success,
    ).toBe(true);
    expect(
      sandboxFileWriteRequestSchema.safeParse({
        path: "/workspace/a.txt",
        content: "hello",
      }).success,
    ).toBe(true);
    expect(
      sandboxResetRequestSchema.safeParse({ clearBrowserProfile: true })
        .success,
    ).toBe(true);

    const failure: SandboxRpcResponse = sandboxRpcFailureSchema.parse({
      ok: false,
      error: { code: "FS_ERROR", message: "Cannot read file" },
    });
    expect(failure).toEqual({
      ok: false,
      error: { code: "FS_ERROR", message: "Cannot read file" },
    });
  });
});

describe("Ticket 03 v13 shared sentinel decomposition", () => {
  it("re-exports sentinel reasons, schemas and DTOs with unchanged behavior", () => {
    const facade = readRepoFile("packages/shared/src/sentinel.ts");
    expect(
      existsSync(
        path.join(REPO_ROOT, "packages/shared/src/sentinel-reasons.ts"),
      ),
    ).toBe(true);
    expect(
      existsSync(path.join(REPO_ROOT, "packages/shared/src/sentinel-types.ts")),
    ).toBe(true);
    expect(facade).toContain("./sentinel-reasons.js");
    expect(facade).toContain("./sentinel-types.js");

    expect(POLICY_EFFECTS).toEqual(["allow", "deny", "ask"]);
    expect(SENTINEL_ACTION_KINDS).toEqual(["connector", "http", "tool"]);
    expect(SENTINEL_SIMULATE_TAINT_MODES).toEqual([
      "none",
      "sensitive_data",
      "prompt_injection",
    ]);
    expect(SENTINEL_REASON_CODES).toContain("prompt_injection_detected");
    expect(Object.keys(SENTINEL_REASON_TEMPLATES).sort()).toEqual(
      [...SENTINEL_REASON_CODES].sort(),
    );
    expect(
      formatSentinelReason("connector_permission_effect", {
        connector: "gmail",
        access: "read",
        effect: "ask",
      }),
    ).toBe("Connector permission: gmail read is ask");
    expect(formatSentinelReason("web_search_allowed")).toBe(
      "Default: Built-in web search is allowed; domain policies still apply",
    );
    expect(DEFAULT_APPROVAL_TIMEOUT_MS).toBe(24 * 60 * 60 * 1000);
    expect(SENTINEL_PROXY_TOOL_NAME).toBe("sentinel_proxy");
    expect(AUDIT_SOURCES).toEqual(["rule", "default", "security"]);
    expect(APPROVAL_STATUSES).toContain("pending");
    expect(APPROVAL_HISTORY_FILTERS).toContain("approved_always");
    expect(APPROVAL_DECISION_KINDS).toContain("approved_once");
    expect(APPROVAL_ICON_KINDS).toContain("gmail");
    expect(APPROVAL_DECISIONS).toEqual(["approve", "edit_approve", "deny"]);
    expect(APPROVAL_DECISION_SCOPES).toEqual(["once", "task", "site", "always"]);
    expect(APPROVAL_RISK_LEVELS).toEqual(["normal", "sensitive_write"]);
    expect(SENSITIVE_WRITE_CATEGORIES).toContain("email_send");

    expect(
      sentinelSimulateRequestSchema.safeParse({
        actionKind: "http",
        target: "example.com",
        method: "GET",
        path: "/docs",
        taintMode: "sensitive_data",
      }).success,
    ).toBe(true);
    expect(
      sentinelSimulateRequestSchema.safeParse({
        actionKind: "http",
        target: "example.com",
        method: "GET",
        taintMode: "made-up",
      }).success,
    ).toBe(false);

    expect(
      policyCreateRequestSchema.safeParse({
        name: "Allow docs",
        effect: "allow",
        host: "docs.example.com",
      }).success,
    ).toBe(true);
    expect(
      policyCreateRequestSchema.safeParse({
        name: "Missing constraint",
        effect: "allow",
      }).success,
    ).toBe(false);
    expect(
      policyUpdateRequestSchema.safeParse({ name: "Updated", effect: "deny" })
        .success,
    ).toBe(true);
    expect(policyUpdateRequestSchema.safeParse({}).success).toBe(false);
    expect(
      policyReorderRequestSchema.safeParse({ ids: ["policy-1"] }).success,
    ).toBe(true);
    expect(
      approvalDecisionRequestSchema.safeParse({
        action: "approve",
        scope: "once",
      }).success,
    ).toBe(true);
    expect(
      approvalDecisionRequestSchema.safeParse({ action: "deny" }).success,
    ).toBe(false);
    expect(
      approvalDecisionRequestSchema.safeParse({
        action: "deny",
        feedback: "Do not send that email",
      }).success,
    ).toBe(true);
    expect(
      passthroughDomainCreateRequestSchema.safeParse({
        domain: "example.com",
      }).success,
    ).toBe(true);
    expect(passthroughDomainUpdateRequestSchema.safeParse({}).success).toBe(
      false,
    );
    expect(
      standInTokenCreateRequestSchema.safeParse({
        label: "Mail token",
        allowedHosts: ["gmail.googleapis.com"],
        vaultScope: "google",
        vaultName: "access_token",
      }).success,
    ).toBe(true);
    expect(
      standInTokenCreateRequestSchema.safeParse({
        label: "Mail token",
        allowedHosts: [],
        vaultScope: "google",
        vaultName: "access_token",
      }).success,
    ).toBe(false);

    const summary: AuditLogSummaryDto = {
      total: 1,
      allow: 1,
      ask: 0,
      deny: 0,
      security: 0,
      promptInjection: 0,
    };
    const policy: PolicyDto = {
      id: "policy-1",
      name: "Allow docs",
      effect: "allow",
      target: null,
      connector: null,
      action: null,
      host: "docs.example.com",
      method: null,
      path: null,
      description: null,
      enabled: true,
      priority: 100,
      createdAt: "2026-01-01T00:00:00.000Z",
      updatedAt: "2026-01-01T00:00:00.000Z",
    };
    const approval: ApprovalDto = {
      id: "approval-1",
      runId: "run-1",
      threadId: "main",
      toolCallId: null,
      toolName: "sentinel_proxy",
      actionKind: "http",
      target: "example.com",
      method: "POST",
      path: "/send",
      params: {},
      editedParams: null,
      status: "pending",
      decisionKind: "pending",
      decision: "pending",
      decisionScope: "once",
      riskLevel: "normal",
      riskCategory: null,
      canAlwaysAllow: false,
      site: null,
      feedback: null,
      remember: false,
      policyId: null,
      policyRevoked: false,
      humanTitle: "Review request",
      humanDescription: "Review outbound request",
      iconKind: "web",
      createdAt: "2026-01-01T00:00:00.000Z",
      expiresAt: "2026-01-02T00:00:00.000Z",
      decidedAt: null,
    };
    const passthrough: PassthroughDomainDto = {
      id: "domain-1",
      domain: "example.com",
      description: null,
      enabled: true,
      createdAt: "2026-01-01T00:00:00.000Z",
      updatedAt: "2026-01-01T00:00:00.000Z",
    };
    const standIn: StandInTokenDto = {
      id: "token-1",
      label: "Mail token",
      tokenPrefix: "muse_standin_",
      allowedHosts: ["gmail.googleapis.com"],
      allowedMethods: ["GET"],
      vaultScope: "google",
      vaultName: "access_token",
      createdAt: "2026-01-01T00:00:00.000Z",
    };
    expect(summary.total).toBe(1);
    expect(policy.effect).toBe("allow");
    expect(approval.iconKind).toBe("web");
    expect(passthrough.domain).toBe("example.com");
    expect(standIn.label).toBe("Mail token");
  });
});

const RUN_LIFECYCLE_NOW = Date.parse("2026-03-01T12:00:00.000Z");

function createRunLifecycleFixture() {
  let now = RUN_LIFECYCLE_NOW;
  const clock = () => new Date(now);
  const handle = openDatabase({ dbPath: ":memory:" });
  const events: Array<Record<string, unknown>> = [];
  const realtime = {
    broadcast: (event: Record<string, unknown>) => {
      events.push(event);
    },
  } as unknown as RealtimeHub;
  const sentinel = new SentinelService(handle.db, { clock });
  const getRunRow = (runId: string): RunRow | undefined =>
    handle.db.select().from(runs).where(eq(runs.id, runId)).get();
  const getRunDto = (runId: string): RunDto => {
    const row = getRunRow(runId);
    if (!row) throw new Error(`Run ${runId} was not found`);
    return {
      id: row.id,
      threadId: row.threadId,
      title: row.title,
      activitySummary: row.activitySummary,
      statusPhrase: row.statusPhrase ?? null,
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
    };
  };
  const threadStore = new ThreadStore({ db: handle.db, clock, realtime });
  threadStore.ensureMainThread();
  const runStepsLedger = new RunStepLedger({
    db: handle.db,
    realtime,
    getRunRow,
  });
  const canceledApprovals: Array<{ runId: string; now: number }> = [];
  const stoppedTakeovers: string[] = [];
  const notified: Array<Record<string, unknown>> = [];
  const tracked: Array<Promise<unknown>> = [];
  const notifications = {
    notifyBudgetExceeded: (input: Record<string, unknown>) => {
      notified.push(input);
      return Promise.resolve({ ok: true, deliveries: [], sent: 0, failed: 0 });
    },
    track: (promise: Promise<unknown>) => {
      tracked.push(promise);
      return promise;
    },
  };
  const approvals = {
    cancelPendingForRun: (runId: string, at: number) => {
      canceledApprovals.push({ runId, now: at });
      sentinel.approvals.cancelPendingForRun(runId, at);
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
  const summarizer: Pick<
    ActivitySummarizer,
    "latestAssistantSummary" | "scheduleSideTitleRefinement"
  > = {
    latestAssistantSummary: () => null,
    scheduleSideTitleRefinement: () => {},
  };
  const queue = new RunQueueManager({
    db: handle.db,
    clock,
    models,
    realtime,
    threadStore,
    runSteps: runStepsLedger,
    activitySummarizer: summarizer,
    notifications: notifications as unknown as NotificationService,
    sentinel,
    approvals,
    takeover,
    getRunRow,
    getActiveRunRow: () => undefined,
    getRunDto,
    emitRunUpdated: (runId) => {
      const row = getRunRow(runId);
      if (row) {
        realtime.broadcast({
          type: "run.updated",
          threadId: row.threadId,
          run: getRunDto(runId),
        });
      }
    },
    scheduleRun: () => {},
  });
  const insertRun = (
    id: string,
    status = "running",
    threadId = MAIN_THREAD_ID,
  ): void => {
    handle.db
      .insert(runs)
      .values({
        id,
        threadId,
        status,
        title: id,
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
        startedAt: status === "queued" ? null : now,
        completedAt: null,
      })
      .run();
  };
  return {
    handle,
    queue,
    sentinel,
    events,
    canceledApprovals,
    stoppedTakeovers,
    notified,
    tracked,
    nowMs: () => now,
    insertRun,
    getRunRow,
  };
}

describe("Ticket 03 v13 RunQueueManager lifecycle decomposition", () => {
  it("pauses and cancels Runs through the extracted lifecycle seam", () => {
    const fixture = createRunLifecycleFixture();
    try {
      expect(
        existsSync(
          path.join(
            REPO_ROOT,
            "packages/control-plane/src/chat/run-lifecycle-ops.ts",
          ),
        ),
      ).toBe(true);
      expect(
        readRepoFile("packages/control-plane/src/chat/run-queue-manager.ts"),
      ).toContain("./run-lifecycle-ops.js");

      fixture.insertRun("run-cancel", "running");
      fixture.insertRun("run-pause", "waiting_approval");
      const controller = fixture.queue.attachController("run-cancel");
      fixture.sentinel.issueRunProxyToken("run-cancel");
      fixture.sentinel.issueRunProxyToken("run-pause");
      const terminalEvents: Array<Record<string, unknown>> = [];
      const unsubscribe = fixture.queue.registerRunTerminalListener((event) => {
        terminalEvents.push(event as unknown as Record<string, unknown>);
      });

      const cancelled = fixture.queue.cancelRun("run-cancel");
      expect(cancelled).toMatchObject({
        id: "run-cancel",
        status: "cancelled",
        completedAt: new Date(RUN_LIFECYCLE_NOW).toISOString(),
      });
      expect(controller.signal.aborted).toBe(true);
      expect(fixture.sentinel.runProxyAuth.hasToken("run-cancel")).toBe(false);
      expect(fixture.canceledApprovals).toEqual([
        { runId: "run-cancel", now: RUN_LIFECYCLE_NOW },
      ]);
      expect(fixture.stoppedTakeovers).toEqual(["run-cancel"]);
      expect(terminalEvents).toEqual([
        expect.objectContaining({
          runId: "run-cancel",
          status: "cancelled",
          summary: null,
        }),
      ]);
      expect(fixture.events).toContainEqual(
        expect.objectContaining({
          type: "run.updated",
          run: expect.objectContaining({ id: "run-cancel", status: "cancelled" }),
        }),
      );
      unsubscribe();
      fixture.queue.releaseController("run-cancel");

      const paused = fixture.queue.pauseRun("run-pause");
      expect(paused.status).toBe("paused");
      expect(fixture.queue.pauseRun("run-pause").status).toBe("paused");
      expect(terminalEvents).toHaveLength(1);
      expect(() => fixture.queue.cancelRun("run-pause")).toThrowError(
        expect.objectContaining({ code: "RUN_NOT_ACTIVE", status: 409 }),
      );
      expect(() => fixture.queue.pauseRun("missing-run")).toThrowError(
        expect.objectContaining({ code: "RUN_NOT_FOUND", status: 404 }),
      );
    } finally {
      fixture.queue.close();
      fixture.handle.close();
    }
  });

  it("consumes pending steering into ordered ledger steps", () => {
    const fixture = createRunLifecycleFixture();
    try {
      fixture.insertRun("run-steer", "running");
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
      expect(fixture.queue.consumePendingSteering("run-steer", 0)).toEqual({
        count: 2,
        nextStepIndex: 2,
      });
      expect(fixture.queue.pendingSteeringCount("run-steer")).toBe(0);
      const steeringRows = fixture.handle.db
        .select()
        .from(runSteering)
        .where(eq(runSteering.runId, "run-steer"))
        .all();
      expect(
        steeringRows.map((row) => [row.content, row.status, row.consumedAt]),
      ).toEqual([
        ["先查 A", "consumed", now],
        ["再查 B", "consumed", now],
      ]);
      const stepRows = fixture.handle.db
        .select()
        .from(runSteps)
        .where(eq(runSteps.runId, "run-steer"))
        .orderBy(asc(runSteps.stepIndex))
        .all();
      expect(
        stepRows.map((step) => [step.stepIndex, step.kind, step.detail]),
      ).toEqual([
        [0, "steering", "先查 A"],
        [1, "steering", "再查 B"],
      ]);
      expect(
        fixture.events.filter((event) => event.type === "run.step"),
      ).toHaveLength(2);
      expect(fixture.queue.consumePendingSteering("run-steer", 2)).toEqual({
        count: 0,
        nextStepIndex: 2,
      });
    } finally {
      fixture.queue.close();
      fixture.handle.close();
    }
  });

  it("updates status phrases, budget transitions and terminal failures", () => {
    const fixture = createRunLifecycleFixture();
    try {
      fixture.insertRun("run-budget", "running");
      const terminalEvents: Array<Record<string, unknown>> = [];
      fixture.queue.registerRunTerminalListener(() => {
        throw new Error("listener failure must not break lifecycle");
      });
      const unsubscribe = fixture.queue.registerRunTerminalListener((event) => {
        terminalEvents.push(event as unknown as Record<string, unknown>);
      });

      fixture.events.length = 0;
      fixture.queue.updateRunStatusPhrase("run-budget", "  检索资料…  ");
      expect(fixture.getRunRow("run-budget")?.statusPhrase).toBe("检索资料…");
      expect(fixture.events).toHaveLength(1);
      fixture.queue.updateRunStatusPhrase("run-budget", "检索资料…");
      fixture.queue.updateRunStatusPhrase("run-budget", "   ");
      expect(fixture.events).toHaveLength(1);

      fixture.queue.markRunBudgetExceeded(
        "run-budget",
        "Run budget limit reached",
        "max_cost_run",
      );
      expect(fixture.getRunRow("run-budget")).toMatchObject({
        status: "budget_exceeded",
        error: "Run budget limit reached",
        completedAt: RUN_LIFECYCLE_NOW,
      });
      expect(fixture.notified).toEqual([
        {
          runId: "run-budget",
          threadId: MAIN_THREAD_ID,
          message: "Run budget limit reached",
        },
      ]);
      expect(terminalEvents.at(-1)).toMatchObject({
        runId: "run-budget",
        status: "budget_exceeded",
        budgetKind: "max_cost_run",
        summary: null,
      });
      fixture.queue.markRunBudgetExceeded(
        "run-budget",
        "Duplicate budget notice",
        "max_cost_run",
      );
      expect(fixture.notified).toHaveLength(1);
      expect(terminalEvents).toHaveLength(1);

      fixture.insertRun("run-fail", "running");
      fixture.queue.failRun("run-fail", "Upstream gateway unavailable");
      expect(fixture.getRunRow("run-fail")).toMatchObject({
        status: "failed",
        error: "Upstream gateway unavailable",
        completedAt: RUN_LIFECYCLE_NOW,
      });
      expect(terminalEvents.at(-1)).toMatchObject({
        runId: "run-fail",
        status: "failed",
      });
      unsubscribe();
    } finally {
      fixture.queue.close();
      fixture.handle.close();
    }
  });
});

describe("Ticket 03 v13 connector route composition", () => {
  it("composes Google and MCP routes while preserving Gmail and Calendar redaction output", async () => {
    expect(
      existsSync(
        path.join(
          REPO_ROOT,
          "packages/control-plane/src/http/routes/google-connector-routes.ts",
        ),
      ),
    ).toBe(true);
    expect(
      existsSync(
        path.join(
          REPO_ROOT,
          "packages/control-plane/src/http/routes/mcp-connector-routes.ts",
        ),
      ),
    ).toBe(true);
    const compositionRoot = readRepoFile(
      "packages/control-plane/src/http/routes/connectors-routes.ts",
    );
    expect(compositionRoot).toContain("./google-connector-routes.js");
    expect(compositionRoot).toContain("./mcp-connector-routes.js");

    const calls: string[] = [];
    const connectorStatus: GoogleWorkspaceConnectorDto = {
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
    };
    const permissions = {
      gmail: { read: "allow" as const, write: "ask" as const },
      calendar: { read: "allow" as const, write: "ask" as const },
    };
    const connectors = {
      getStatus: (redirectUri: string) => {
        calls.push("connector-status");
        return { ...connectorStatus, redirectUri };
      },
      getPermissions: () => permissions,
      listGmailMessages: async (input: { maxResults: number }) => {
        calls.push(`gmail-inbox:${input.maxResults}`);
        return [
          {
            id: "msg-1",
            threadId: "thread-1",
            from: "Alice <alice@example.com>",
            subject: "Weekly digest",
            snippet: "Summary text",
            date: "2026-09-01T09:00:00.000Z",
            labelIds: ["INBOX"],
          },
        ];
      },
      getGmailMessage: async (messageId: string) => {
        calls.push(`gmail-detail:${messageId}`);
        return {
          id: messageId,
          threadId: "thread-1",
          from: "Alice <alice@example.com>",
          to: "owner@example.com",
          cc: null,
          subject: "Security notice",
          snippet: "Summary text",
          body: "Sanitized body",
          date: "2026-09-01T09:00:00.000Z",
          labelIds: ["INBOX"],
          redactions: {
            otpCodes: 1,
            resetLinks: 0,
            magicLinks: 0,
            total: 1,
            categories: ["one_time_code"] as const,
            notice: "Sensitive email content redacted: one_time_code",
          },
        };
      },
      listCalendarEvents: async (input: { maxResults: number }) => {
        calls.push(`calendar:${input.maxResults}`);
        return [
          {
            id: "evt-1",
            summary: "Security review — verification code 482913",
            description:
              "Your one-time passcode is 731904 (expires in 10 minutes).",
            location:
              "Room 4 · https://accounts.example.com/reset-password?token=loc-secret",
            start: { dateTime: "2026-09-02T09:00:00.000Z" },
            end: { dateTime: "2026-09-02T10:00:00.000Z" },
            htmlLink: "https://calendar.google.com/event?eid=evt-1",
            status: "confirmed",
            attendees: [
              { email: "alice@example.com", displayName: "Alice" },
              "bob@example.com",
            ],
          },
        ];
      },
    } as unknown as GoogleWorkspaceConnectorService;

    const mcpServer: McpServerDto = {
      id: "mcp-1",
      name: "Docs MCP",
      transport: "http",
      url: "https://mcp.example.com",
      command: null,
      args: [],
      headerNames: [],
      envNames: [],
      enabled: true,
      status: "connected",
      lastError: null,
      serverName: "docs",
      serverVersion: "1.0.0",
      protocolVersion: "2025-06-18",
      restartCount: 0,
      createdAt: "2026-09-01T00:00:00.000Z",
      updatedAt: "2026-09-01T00:00:00.000Z",
      tools: [],
    };
    const mcp = {
      listServers: () => {
        calls.push("mcp-list");
        return [mcpServer];
      },
      createServer: async (input: { name: string }) => {
        calls.push(`mcp-create:${input.name}`);
        return { ...mcpServer, id: "mcp-2", name: input.name };
      },
      testServer: async (serverId: string) => {
        calls.push(`mcp-test:${serverId}`);
        return { ok: true, server: mcpServer, tools: [], error: null };
      },
      deleteServer: async (serverId: string) => {
        calls.push(`mcp-delete:${serverId}`);
      },
    } as unknown as McpConnectorService;

    const app = new Hono<MuseAppEnv>();
    registerConnectorRoutes(app, {
      connectors,
      mcp,
      clock: () => new Date("2026-09-01T10:00:00.000Z"),
    });

    const listResponse = await app.request("/api/connectors");
    expect(listResponse.status).toBe(200);
    const listBody = (await listResponse.json()) as ConnectorListResponse;
    expect(listBody.connectors[0]).toMatchObject({
      id: "google",
      accountEmail: "owner@example.com",
      connected: true,
    });
    expect(listBody.permissions).toEqual(permissions);

    const inboxResponse = await app.request("/api/connectors/gmail/inbox?limit=5");
    expect(inboxResponse.status).toBe(200);
    const inboxBody = (await inboxResponse.json()) as GmailInboxResponse;
    expect(inboxBody).toMatchObject({
      connected: true,
      accountEmail: "owner@example.com",
    });
    expect(inboxBody.messages[0]).toMatchObject({
      id: "msg-1",
      sender: "Alice <alice@example.com>",
      subject: "Weekly digest",
    });

    const detailResponse = await app.request(
      "/api/connectors/gmail/messages/msg-1",
    );
    expect(detailResponse.status).toBe(200);
    const detailBody =
      (await detailResponse.json()) as GmailMessageDetailResponse;
    expect(detailBody.message).toMatchObject({
      id: "msg-1",
      redacted: true,
      redactionNotice: "Sensitive email content redacted: one_time_code",
      body: "Sanitized body",
    });

    const invalidIdResponse = await app.request(
      "/api/connectors/gmail/messages/bad%20id",
    );
    expect(invalidIdResponse.status).toBe(400);
    expect(await invalidIdResponse.json()).toMatchObject({
      error: { code: "GMAIL_MESSAGE_ID_INVALID" },
    });

    const calendarResponse = await app.request(
      "/api/connectors/calendar/events?days=7&limit=10",
    );
    expect(calendarResponse.status).toBe(200);
    const calendarBody =
      (await calendarResponse.json()) as CalendarAgendaResponse;
    expect(calendarBody.events).toHaveLength(1);
    expect(calendarBody.events[0]).toMatchObject({
      id: "evt-1",
      start: "2026-09-02T09:00:00.000Z",
      end: "2026-09-02T10:00:00.000Z",
      attendees: ["alice@example.com", "bob@example.com"],
      redacted: true,
    });
    expect(calendarBody.events[0]?.redactionNotice).toBeTruthy();
    expect(calendarBody.events[0]?.summary).not.toContain("482913");
    expect(calendarBody.events[0]?.description).not.toContain("731904");
    expect(calendarBody.events[0]?.location).not.toContain("loc-secret");

    const mcpListResponse = await app.request("/api/connectors/mcp");
    expect(mcpListResponse.status).toBe(200);
    const mcpListBody =
      (await mcpListResponse.json()) as McpServerListResponse;
    expect(mcpListBody.servers).toHaveLength(1);
    expect(mcpListBody.servers[0]).toMatchObject({
      id: "mcp-1",
      name: "Docs MCP",
    });

    const mcpTestResponse = await app.request(
      "/api/connectors/mcp/mcp-1/test",
      { method: "POST" },
    );
    expect(mcpTestResponse.status).toBe(200);
    const mcpTestBody = (await mcpTestResponse.json()) as McpServerTestResponse;
    expect(mcpTestBody).toMatchObject({ ok: true, error: null });

    const mcpDeleteResponse = await app.request("/api/connectors/mcp/mcp-1", {
      method: "DELETE",
    });
    expect(mcpDeleteResponse.status).toBe(204);
    expect(calls).toEqual(
      expect.arrayContaining([
        "connector-status",
        "gmail-inbox:5",
        "gmail-detail:msg-1",
        "calendar:10",
        "mcp-list",
        "mcp-test:mcp-1",
        "mcp-delete:mcp-1",
      ]),
    );
  });
});

describe("Ticket 03 v13 LLM message adapter decomposition", () => {
  it("converts multi-part messages, tool calls/results and reasoning payloads", () => {
    expect(
      existsSync(
        path.join(
          REPO_ROOT,
          "packages/control-plane/src/llm/llm-message-adapter.ts",
        ),
      ),
    ).toBe(true);
    expect(
      readRepoFile("packages/control-plane/src/llm/gateway.ts"),
    ).toContain("./llm-message-adapter.js");

    expect(gatewayLlmContentText).toBe(llmContentText);
    expect(llmContentText("plain text")).toBe("plain text");
    expect(
      llmContentText([
        { type: "text", text: "first" },
        { type: "image", image: "AAAA", mimeType: "image/png" },
        { type: "text", text: "second" },
      ]),
    ).toBe("first\nsecond");

    expect(normalizeArguments(null)).toEqual({});
    expect(normalizeArguments(["not-an-object"])).toEqual({});
    expect(normalizeArguments({ path: "notes" })).toEqual({ path: "notes" });

    expect(
      toModelMessages([
        {
          role: "system",
          content: [{ type: "text", text: "system prompt" }],
        },
        {
          role: "user",
          content: [
            { type: "text", text: "look" },
            { type: "image", image: "AAAA", mimeType: "image/png" },
          ],
        },
        {
          role: "user",
          content: [
            {
              type: "image",
              image: "data:image/jpeg;base64,BBBB",
              mimeType: "image/jpeg",
            },
          ],
        },
        {
          role: "assistant",
          content: "calling",
          toolCalls: [
            {
              id: "call-1",
              name: "sandbox_list_dir",
              arguments: { path: "notes" },
            },
          ],
        },
        { role: "assistant", content: "done" },
        {
          role: "tool",
          toolCallId: "call-1",
          toolName: "sandbox_list_dir",
          content: [
            { type: "text", text: "line 1" },
            { type: "text", text: "line 2" },
          ],
        },
      ]),
    ).toEqual([
      { role: "system", content: "system prompt" },
      {
        role: "user",
        content: [
          { type: "text", text: "look" },
          {
            type: "image",
            image: "data:image/png;base64,AAAA",
            mediaType: "image/png",
          },
        ],
      },
      {
        role: "user",
        content: [
          {
            type: "image",
            image: "data:image/jpeg;base64,BBBB",
            mediaType: "image/jpeg",
          },
        ],
      },
      {
        role: "assistant",
        content: [
          { type: "text", text: "calling" },
          {
            type: "tool-call",
            toolCallId: "call-1",
            toolName: "sandbox_list_dir",
            input: { path: "notes" },
          },
        ],
      },
      { role: "assistant", content: "done" },
      {
        role: "tool",
        content: [
          {
            type: "tool-result",
            toolCallId: "call-1",
            toolName: "sandbox_list_dir",
            output: { type: "text", value: "line 1\nline 2" },
          },
        ],
      },
    ]);

    const tools = toToolSet([
      {
        name: "lookup",
        description: "Look up a note",
        inputSchema: {
          type: "object",
          properties: { q: { type: "string" } },
        },
      },
      {
        name: "legacy_tool",
        description: "Legacy descriptor",
        parameters: { type: "object", properties: {} },
      },
    ]);
    expect(Object.keys(tools).sort()).toEqual(["legacy_tool", "lookup"]);
    expect(tools.lookup?.description).toBe("Look up a note");
    expect(tools.legacy_tool?.description).toBe("Legacy descriptor");
    expect(toToolSet(undefined)).toEqual({});

    expect(
      extractRawReasoningText({ reasoning_content: "step one" }),
    ).toBe("step one");
    expect(extractRawReasoningText({ reasoning: { text: "step two" } })).toBe(
      "step two",
    );
    expect(
      extractRawReasoningText({
        choices: [{ delta: { reasoning: "step three" } }],
      }),
    ).toBe("step three");
    expect(
      extractRawReasoningText({
        choices: [{ message: { thinking: "step four" } }],
      }),
    ).toBe("step four");
    expect(
      extractRawReasoningText({
        delta: { type: "thinking_delta", thinking: "step five" },
      }),
    ).toBe("step five");
    expect(
      extractRawReasoningText({
        delta: { type: "reasoning_delta", reasoning: "step six" },
      }),
    ).toBe("step six");
    expect(
      extractRawReasoningText({
        choices: [{ delta: { content: "visible answer" } }],
      }),
    ).toBeNull();
    expect(extractRawReasoningText(null)).toBeNull();
    expect(extractRawReasoningText("plain")).toBeNull();

    const abortError = createAbortError();
    expect(abortError.name).toBe("AbortError");
    expect(abortError.message).toBe("The operation was aborted");
  });
});

describe("Ticket 03 v13 extracted module import graph", () => {
  it("keeps extracted shared and control-plane modules wired without circular ESM imports", () => {
    const roots = [
      path.join(REPO_ROOT, "packages/shared/src"),
      path.join(REPO_ROOT, "packages/control-plane/src"),
    ];
    const requiredModules = [
      "packages/shared/src/sandbox-rpc-schemas.ts",
      "packages/shared/src/sandbox-rpc-types.ts",
      "packages/shared/src/sentinel-reasons.ts",
      "packages/shared/src/sentinel-types.ts",
      "packages/control-plane/src/chat/run-lifecycle-ops.ts",
      "packages/control-plane/src/http/routes/google-connector-routes.ts",
      "packages/control-plane/src/http/routes/mcp-connector-routes.ts",
      "packages/control-plane/src/llm/llm-message-adapter.ts",
    ];
    for (const relativePath of requiredModules) {
      expect(
        existsSync(path.join(REPO_ROOT, relativePath)),
        `missing extracted module ${relativePath}`,
      ).toBe(true);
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
    for (const root of roots) walk(root);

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
            path.relative(REPO_ROOT, item),
          ),
        );
        return;
      }
      if (visited.has(file)) return;
      visiting.add(file);
      stack.push(file);
      for (const dependency of graph.get(file) ?? []) {
        visit(dependency);
      }
      stack.pop();
      visiting.delete(file);
      visited.add(file);
    };
    for (const file of files) visit(file);

    expect(cycles).toEqual([]);
  });
});
