import { describe, expect, it, vi } from "vitest";
import type {
  ApprovalDto,
  NotificationPayloadDto,
  SandboxListDirectoryResult,
  SandboxReadFileRawResult,
  SandboxReadFileResult,
  SandboxWriteFileResult,
} from "@muse/shared";
import { openDatabase } from "../src/db/client.js";
import { AppError } from "../src/errors.js";
import type { AssistantService } from "../src/assistant/service.js";
import type { MemoryService } from "../src/memory/service.js";
import type { SandboxClientLike } from "../src/sandbox/client.js";
import { SystemFilesService } from "../src/system-files/service.js";
import { eq } from "drizzle-orm";
import type { ChatOrchestrator } from "../src/chat/orchestrator.js";
import { heartbeatSettings, runs, threads } from "../src/db/schema.js";
import {
  DEFAULT_HEARTBEAT_INTERVAL_MS,
  DEFAULT_HEARTBEAT_SWEEP_INTERVAL_MS,
  extractHeartbeatChecklistItems,
  HeartbeatService,
  type HeartbeatServiceOptions,
  type HeartbeatSettingsRow,
  type HeartbeatTickResult,
} from "../src/heartbeat/service.js";
import { SPAWN_SUBAGENT_TOOL_NAME } from "../src/agent/control-tools.js";
import type { AgentToolRegistry } from "../src/agent/tools.js";
import type { RunStepRow } from "../src/chat/run-model.js";
import type { SubagentRuntime } from "../src/chat/subagent-executor.js";
import {
  beginApprovalWait,
  executeToolCall,
  ownerDeniedFailure,
  recordToolFailure,
  reopenToolStep,
  resolveToolCall,
  resumeRunAfterApproval,
  updateToolStep,
  type ResolvedToolCall,
  type ToolCallFailure,
  type ToolCallRuntimeDeps,
} from "../src/chat/tool-call-resolution.js";
import type { SentinelAction, PolicyDecision } from "../src/sentinel/policy.js";
import {
  buildApprovalCreatedDispatch,
  buildApprovalDeepLink,
  buildBudgetExceededDispatch,
  buildNotificationPayload,
  buildRoutinePausedDispatch,
  buildRunCompletedDispatch,
  buildThreadDeepLink,
  buildWaitingTakeoverDispatch,
  defaultWebhookBody,
  interpolateTemplate,
  isChannel,
  isDeliveryStatus,
  isNotificationEvent,
  parseHeaderNames,
  toLogDto,
  toSettingsDto,
  toSubscriptionDto,
  toWebhookDto,
  webhookCompatibleBody,
  type LogRow,
  type SettingsRow,
  type SubscriptionRow,
  type WebhookRow,
} from "../src/notifications/payload-builder.js";

const SAMPLE_DATE = new Date("2026-06-01T12:00:00.000Z");
const SAMPLE_MS = SAMPLE_DATE.getTime();

const SAMPLE_APPROVAL: ApprovalDto = {
  id: "apr-1/x",
  runId: "run-1",
  threadId: "thread 1",
  toolCallId: "tc-1",
  toolName: "http_request",
  actionKind: "http",
  target: "api.example.com",
  method: "POST",
  path: "/send",
  params: {},
  status: "pending",
  feedback: null,
  editedParams: null,
  createdAt: SAMPLE_DATE.toISOString(),
  expiresAt: SAMPLE_DATE.toISOString(),
  decidedAt: null,
};

describe("Ticket 03 v20 notifications payload-builder facade", () => {
  it("validates notification enum guards and parses stored header names safely", () => {
    expect(isNotificationEvent("approval_created")).toBe(true);
    expect(isNotificationEvent("test")).toBe(false);
    expect(isNotificationEvent("unknown")).toBe(false);

    expect(isChannel("web_push")).toBe(true);
    expect(isChannel("webhook")).toBe(true);
    expect(isChannel("sms")).toBe(false);

    expect(isDeliveryStatus("sent")).toBe(true);
    expect(isDeliveryStatus("skipped")).toBe(true);
    expect(isDeliveryStatus("failed")).toBe(true);
    expect(isDeliveryStatus("queued")).toBe(false);

    expect(parseHeaderNames(null)).toEqual([]);
    expect(parseHeaderNames("{bad-json")).toEqual([]);
    expect(parseHeaderNames('{"a":1}')).toEqual([]);
    expect(parseHeaderNames('["Authorization", 42, "X-Muse", null]')).toEqual([
      "Authorization",
      "X-Muse",
    ]);
  });

  it("maps persisted DB rows to DTOs with safe fallbacks for unknown log enums", () => {
    const settingsRow: SettingsRow = {
      id: 1,
      enabled: true,
      webPushEnabled: true,
      webhookEnabled: false,
      approvalCreated: true,
      waitingTakeover: true,
      budgetExceeded: false,
      runCompleted: true,
      routinePaused: false,
      quietHoursEnabled: true,
      quietStart: "22:00",
      quietEnd: "07:30",
      dedupWindowMinutes: 10,
      updatedAt: SAMPLE_MS,
    };
    expect(toSettingsDto(settingsRow)).toEqual({
      enabled: true,
      webPushEnabled: true,
      webhookEnabled: false,
      events: {
        approvalCreated: true,
        waitingTakeover: true,
        budgetExceeded: false,
        runCompleted: true,
        routinePaused: false,
      },
      quietHoursEnabled: true,
      quietStart: "22:00",
      quietEnd: "07:30",
      dedupWindowMinutes: 10,
      updatedAt: SAMPLE_DATE.toISOString(),
    });

    const subscriptionRow: SubscriptionRow = {
      id: "sub-1",
      endpoint: "https://push.example/1",
      p256dh: "p256",
      auth: "auth",
      enabled: true,
      lastSuccessAt: null,
      lastFailureAt: null,
      lastError: null,
      createdAt: SAMPLE_MS,
      updatedAt: SAMPLE_MS,
    };
    expect(toSubscriptionDto(subscriptionRow)).toEqual({
      id: "sub-1",
      endpoint: "https://push.example/1",
      enabled: true,
      createdAt: SAMPLE_DATE.toISOString(),
      updatedAt: SAMPLE_DATE.toISOString(),
    });

    const webhookRow: WebhookRow = {
      id: "wh-1",
      name: "Primary",
      url: "https://hook.example/in",
      enabled: true,
      template: null,
      headersCiphertext: null,
      headerNames: '["X-Token"]',
      createdAt: SAMPLE_MS,
      updatedAt: SAMPLE_MS,
    };
    expect(toWebhookDto(webhookRow)).toEqual({
      id: "wh-1",
      name: "Primary",
      url: "https://hook.example/in",
      enabled: true,
      template: null,
      headerNames: ["X-Token"],
      createdAt: SAMPLE_DATE.toISOString(),
      updatedAt: SAMPLE_DATE.toISOString(),
    });

    const unknownLogRow: LogRow = {
      id: 1,
      channel: "pager",
      event: "unexpected",
      target: "ops",
      status: "weird",
      statusCode: 500,
      error: "boom",
      deepLink: "/threads/main",
      threadId: "main",
      runId: null,
      approvalId: null,
      createdAt: SAMPLE_MS,
    };
    expect(toLogDto(unknownLogRow)).toMatchObject({
      channel: "webhook",
      event: "test",
      status: "failed",
      createdAt: SAMPLE_DATE.toISOString(),
    });

    const validTestLogRow: LogRow = {
      ...unknownLogRow,
      id: 2,
      channel: "web_push",
      event: "test",
      status: "sent",
    };
    expect(toLogDto(validTestLogRow)).toMatchObject({
      channel: "web_push",
      event: "test",
      status: "sent",
    });
  });

  it("formats deep links, interpolates templates, and shapes webhook payloads", () => {
    expect(buildThreadDeepLink({})).toBe("/threads/main");
    expect(
      buildThreadDeepLink({
        threadId: " side/1 ",
        runId: "run-9",
        approvalId: "apr-9",
      }),
    ).toBe("/threads/side%2F1?run=run-9&approval=apr-9");

    expect(buildApprovalDeepLink(SAMPLE_APPROVAL)).toBe(
      "/threads/thread%201?run=run-1&approval=apr-1%2Fx",
    );
    expect(
      buildApprovalDeepLink({
        ...SAMPLE_APPROVAL,
        threadId: null,
      }),
    ).toBe("/sentinel?approval=apr-1%2Fx");

    const payload: NotificationPayloadDto = buildNotificationPayload(
      {
        event: "budget_exceeded",
        title: "Limit hit",
        body: "Reached daily cap",
        threadId: null,
        runId: "run-2",
        approvalId: "apr-2",
      },
      SAMPLE_DATE,
    );
    expect(payload.deepLink).toBe("/sentinel?approval=apr-2");
    expect(payload.createdAt).toBe(SAMPLE_DATE.toISOString());

    const explicitDeepLinkPayload = buildNotificationPayload(
      {
        event: "test",
        title: "Ping",
        body: "Hello",
        deepLink: "/custom/path",
        threadId: "main",
      },
      SAMPLE_DATE,
    );
    expect(explicitDeepLinkPayload.deepLink).toBe("/custom/path");

    expect(
      interpolateTemplate(
        "{{ title }}: {{body}} ({{threadId}}) [{{url}}] {{unknown}}",
        payload,
      ),
    ).toBe("Limit hit: Reached daily cap () [/sentinel?approval=apr-2] {{unknown}}");

    expect(webhookCompatibleBody(payload)).toMatchObject({
      message: "Reached daily cap",
      text: "Reached daily cap",
      url: "/sentinel?approval=apr-2",
      click: "/sentinel?approval=apr-2",
      data: payload,
    });
    expect(defaultWebhookBody(payload, "  {{title}} - {{body}}  ")).toBe(
      "  Limit hit - Reached daily cap  ",
    );
    expect(JSON.parse(defaultWebhookBody(payload, "   "))).toMatchObject({
      title: "Limit hit",
      text: "Reached daily cap",
    });
  });

  it("builds dispatch inputs for approval, takeover, budget, run, and routine events", () => {
    expect(buildApprovalCreatedDispatch(SAMPLE_APPROVAL)).toMatchObject({
      event: "approval_created",
      title: "Approval needed",
      body: "http api.example.com POST is waiting for your decision.",
      approvalId: "apr-1/x",
      actionKind: "http",
      target: "api.example.com",
      method: "POST",
    });

    expect(
      buildWaitingTakeoverDispatch({ runId: "run-t", threadId: "main" }),
    ).toEqual({
      event: "waiting_takeover",
      title: "Takeover requested",
      body: "Muse needs your help in the Live Browser to finish this Run.",
      deepLink: "/threads/main?run=run-t",
      threadId: "main",
      runId: "run-t",
      approvalId: null,
    });

    expect(
      buildBudgetExceededDispatch({
        runId: "run-b",
        threadId: "main",
        message: "Token cap hit",
      }),
    ).toEqual({
      event: "budget_exceeded",
      title: "Budget limit reached",
      body: "Token cap hit",
      deepLink: "/threads/main?run=run-b",
      threadId: "main",
      runId: "run-b",
      approvalId: null,
    });

    const longSummary = "x".repeat(300);
    expect(
      buildRunCompletedDispatch({
        runId: "run-r1",
        threadId: "main",
        routineId: "rt-1",
        routineName: "Morning brief",
        summary: `  ${longSummary}  `,
      }),
    ).toMatchObject({
      title: "Routine completed",
      body: `Routine “Morning brief” finished: ${"x".repeat(220)}`,
    });
    expect(
      buildRunCompletedDispatch({
        runId: "run-r2",
        threadId: "main",
        routineId: "rt-2",
      }),
    ).toMatchObject({
      title: "Routine completed",
      body: "Routine “rt-2” finished.",
    });
    expect(
      buildRunCompletedDispatch({
        runId: "run-hb",
        threadId: "main",
        runKind: "heartbeat",
        summary: "   ",
      }),
    ).toMatchObject({
      title: "Heartbeat completed",
      body: "Muse finished the background Run.",
    });
    expect(
      buildRunCompletedDispatch({
        runId: "run-chat",
        threadId: "main",
        summary: longSummary,
      }),
    ).toMatchObject({
      title: "Run completed",
      body: "x".repeat(240),
    });

    const paused = buildRoutinePausedDispatch({
      routineId: "rt/1",
      routineName: "Digest",
      threadId: "main",
      reason: "error_limit",
      message: "z".repeat(600),
    });
    expect(paused.deepLink).toBe("/routines?routine=rt%2F1");
    expect(paused.body).toHaveLength(480);
  });
});

function createSystemFilesSandboxFake(
  overrides: Partial<SandboxClientLike> = {},
): SandboxClientLike {
  const files = new Map<string, Buffer>([
    ["notes.md", Buffer.from("# Workspace note", "utf8")],
    ["image.png", Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00])],
  ]);
  const listDirectory = vi.fn(async (): Promise<SandboxListDirectoryResult> => ({
    path: ".",
    entries: [
      { name: "SOUL.md", kind: "file", size: 99 },
      { name: "zeta.md", kind: "file", size: 12 },
      { name: "docs", kind: "directory", size: 0 },
      { name: "alpha", kind: "directory", size: 0 },
      { name: "notes.md", kind: "file", size: 16 },
    ],
  }));
  const readFile = vi.fn(async (filePath: string): Promise<SandboxReadFileResult> => {
    const content = files.get(filePath)?.toString("utf8") ?? "";
    return {
      path: filePath,
      content,
      size: Buffer.byteLength(content, "utf8"),
      truncated: false,
    };
  });
  const readFileRaw = vi.fn(async (filePath: string): Promise<SandboxReadFileRawResult> => {
    const bytes = files.get(filePath) ?? Buffer.alloc(0);
    return {
      path: filePath,
      contentBase64: bytes.toString("base64"),
      size: bytes.byteLength,
      truncated: false,
    };
  });
  const writeFile = vi.fn(
    async (filePath: string, content: string): Promise<SandboxWriteFileResult> => {
      const bytes = Buffer.from(content, "utf8");
      files.set(filePath, bytes);
      return { path: filePath, bytes: bytes.byteLength };
    },
  );
  return {
    isConfigured: () => true,
    health: async () => ({
      ok: true,
      health: { status: "ok", service: "muse-sandbox", version: "0.1.0" },
      latencyMs: 1,
    }),
    readFile,
    readFileRaw,
    writeFile,
    listDirectory,
    ...overrides,
  } as unknown as SandboxClientLike;
}

describe("Ticket 03 v20 SystemFilesService workspace projection", () => {
  it("merges core files with sorted Sandbox entries and ignores core shadows or list errors", async () => {
    const handle = openDatabase({ dbPath: ":memory:" });
    try {
      const sandbox = createSystemFilesSandboxFake();
      const service = new SystemFilesService({
        db: handle.db,
        clock: () => SAMPLE_DATE,
        sandboxClient: sandbox,
      });

      const listed = await service.list();
      const workspaceEntries = listed.files.filter((file) => !file.isCore);
      expect(workspaceEntries.map((entry) => entry.name)).toEqual([
        "alpha",
        "docs",
        "notes.md",
        "zeta.md",
      ]);
      expect(workspaceEntries[0]).toMatchObject({
        kind: "directory",
        size: null,
        description: "Sandbox workspace directory",
        editable: false,
        isCore: false,
      });
      expect(workspaceEntries[2]).toMatchObject({
        kind: "file",
        size: 16,
        description: null,
        editable: true,
        isCore: false,
      });

      const failingSandbox = createSystemFilesSandboxFake({
        listDirectory: vi.fn(async () => {
          throw new Error("sandbox offline");
        }),
      });
      const offlineService = new SystemFilesService({
        db: handle.db,
        clock: () => SAMPLE_DATE,
        sandboxClient: failingSandbox,
      });
      const offlineList = await offlineService.list();
      expect(offlineList.files.every((file) => file.isCore)).toBe(true);
    } finally {
      handle.close();
    }
  });

  it("enforces path validation and Sandbox error codes while projecting text and binary files", async () => {
    const handle = openDatabase({ dbPath: ":memory:" });
    try {
      const broadcast = vi.fn();
      const unconfigured = new SystemFilesService({
        db: handle.db,
        clock: () => SAMPLE_DATE,
        realtime: { broadcast },
      });

      await expect(unconfigured.getContent("   ")).rejects.toMatchObject({
        status: 400,
        code: "VALIDATION_ERROR",
      } satisfies Partial<AppError>);
      await expect(unconfigured.saveContent("  ", "x")).rejects.toMatchObject({
        status: 400,
        code: "VALIDATION_ERROR",
      } satisfies Partial<AppError>);
      await expect(unconfigured.getContent("notes.md")).rejects.toMatchObject({
        status: 404,
        code: "SYSTEM_FILE_NOT_FOUND",
      } satisfies Partial<AppError>);
      await expect(
        unconfigured.saveContent("notes.md", "updated"),
      ).rejects.toMatchObject({
        status: 503,
        code: "SANDBOX_NOT_CONFIGURED",
      } satisfies Partial<AppError>);

      const sandbox = createSystemFilesSandboxFake();
      const configured = new SystemFilesService({
        db: handle.db,
        clock: () => SAMPLE_DATE,
        sandboxClient: sandbox,
        realtime: { broadcast },
      });

      const textFile = await configured.getContent("notes.md");
      expect(textFile).toMatchObject({
        name: "notes.md",
        path: "notes.md",
        isBinary: false,
        editable: true,
        content: "# Workspace note",
        isCore: false,
      });

      const binaryFile = await configured.getContent("image.png");
      expect(binaryFile).toMatchObject({
        name: "image.png",
        path: "image.png",
        isBinary: true,
        editable: false,
        content: "",
        mimeType: "image/png",
        isCore: false,
      });

      const saved = await configured.saveContent("notes.md", "# Updated note");
      expect(saved).toMatchObject({
        path: "notes.md",
        content: "# Updated note",
        isCore: false,
      });
      expect(broadcast).toHaveBeenCalledWith({
        type: "system_file.updated",
        path: "notes.md",
        name: "notes.md",
        updatedAt: SAMPLE_DATE.toISOString(),
        isCore: false,
      });
    } finally {
      handle.close();
    }
  });

  it("synchronizes SOUL.md and MEMORY.md, emits core updates, and filters blank prompt files", async () => {
    const handle = openDatabase({ dbPath: ":memory:" });
    try {
      let soul = "Initial soul";
      let memoryMarkdown = "# Memory\n- likes tea";
      const assistant = {
        getSoulMarkdown: vi.fn(() => soul),
        updateSoul: vi.fn((next: string) => {
          soul = next;
        }),
      } as unknown as AssistantService;
      const memory = {
        exportMarkdown: vi.fn(() => memoryMarkdown),
        importMarkdown: vi.fn((next: string) => {
          memoryMarkdown = next;
        }),
      } as unknown as MemoryService;
      const broadcast = vi.fn();

      const service = new SystemFilesService({
        db: handle.db,
        clock: () => SAMPLE_DATE,
        assistant,
        memory,
        realtime: { broadcast },
      });

      const savedSoul = await service.saveContent("SOUL.md", "Calm helper");
      expect(assistant.updateSoul).toHaveBeenCalledWith("Calm helper");
      expect(savedSoul).toMatchObject({
        name: "SOUL.md",
        content: "Calm helper",
        isCore: true,
      });

      const savedMemory = await service.saveContent("MEMORY.md", "# New memory");
      expect(memory.importMarkdown).toHaveBeenCalledWith("# New memory", {
        replace: true,
      });
      expect(savedMemory).toMatchObject({
        name: "MEMORY.md",
        content: "# New memory",
        isCore: true,
      });

      broadcast.mockClear();
      service.syncSoulFromAssistant();
      expect(broadcast).not.toHaveBeenCalled();

      soul = "Updated externally";
      service.syncSoulFromAssistant();
      expect(broadcast).toHaveBeenCalledWith({
        type: "system_file.updated",
        path: "SOUL.md",
        name: "SOUL.md",
        updatedAt: SAMPLE_DATE.toISOString(),
        isCore: true,
      });

      await service.saveContent("USER.md", "Prefers concise replies");
      await service.saveContent("TOOLS.md", "   ");
      await service.saveContent("HEARTBEAT.md", "- [ ] check inbox");
      const prompts = service.getPromptFiles();
      expect(prompts["SOUL.md"]).toBe("Updated externally");
      expect(prompts["USER.md"]).toBe("Prefers concise replies");
      expect(prompts["TOOLS.md"]).toBeUndefined();
      expect(prompts["MEMORY.md"]).toBeUndefined();
      expect(prompts["HEARTBEAT.md"]).toBeUndefined();
    } finally {
      handle.close();
    }
  });
});

describe("Ticket 03 v20 HeartbeatService schedule decomposition", () => {
  it("extracts only explicit unchecked checklist items and preserves default interval exports", () => {
    expect(DEFAULT_HEARTBEAT_INTERVAL_MS).toBe(30 * 60 * 1000);
    expect(DEFAULT_HEARTBEAT_SWEEP_INTERVAL_MS).toBe(60 * 1000);
    const markdown = [
      "# Heartbeat",
      "Plain prose note",
      "<!--",
      "- [ ] commented out task",
      "-->",
      "```md",
      "- [ ] fenced task",
      "```",
      "~~~",
      "* [ ] tilde fenced task",
      "~~~",
      "- [x] already done",
      "- [ ] Check daily summary",
      "* [ ] Review pending approvals",
    ].join("\n");
    expect(extractHeartbeatChecklistItems(markdown)).toEqual([
      "Check daily summary",
      "Review pending approvals",
    ]);
  });

  it("clamps initial intervals, restores null nextCheckAt when enabled, and validates updates", () => {
    const handle = openDatabase({ dbPath: ":memory:" });
    let nowMs = SAMPLE_MS;
    const systemFiles = {
      getCoreContentSync: vi.fn(() => ""),
    } as unknown as SystemFilesService;
    const orchestrator = {
      hasActiveRun: vi.fn(() => false),
      startHeartbeatRun: vi.fn(() => ({ id: "hb-1" })),
    } as unknown as ChatOrchestrator;

    try {
      const options: HeartbeatServiceOptions = {
        db: handle.db,
        clock: () => new Date(nowMs),
        systemFiles,
        orchestrator,
        intervalMs: 10_000,
        sweepIntervalMs: 0,
      };
      const clampedLow = new HeartbeatService(options);
      expect(clampedLow.getSettings()).toMatchObject({
        enabled: true,
        intervalMinutes: 1,
        nextCheckAt: new Date(nowMs + 60_000).toISOString(),
      });
      clampedLow.close();

      // Simulate persisted enabled row with missing nextCheckAt.
      handle.db
        .update(heartbeatSettings)
        .set({ intervalMinutes: 45, nextCheckAt: null })
        .where(eq(heartbeatSettings.id, 1))
        .run();
      nowMs += 5_000;
      const restored = new HeartbeatService({
        db: handle.db,
        clock: () => new Date(nowMs),
        systemFiles,
        orchestrator,
        sweepIntervalMs: 0,
      });
      expect(restored.getSettings().intervalMinutes).toBe(45);
      const restoredNext = new Date(nowMs + 45 * 60_000).toISOString();
      expect(restored.getNextCheckAt()).toBe(restoredNext);

      // No-op update keeps the existing nextCheckAt.
      nowMs += 10_000;
      expect(restored.updateSettings({ intervalMinutes: 45 }).nextCheckAt).toBe(
        restoredNext,
      );

      // Disabling clears nextCheckAt; re-enabling schedules from current clock.
      expect(restored.updateSettings({ enabled: false }).nextCheckAt).toBeNull();
      nowMs += 10_000;
      expect(restored.updateSettings({ enabled: true }).nextCheckAt).toBe(
        new Date(nowMs + 45 * 60_000).toISOString(),
      );

      // Interval validation rejects non-integers and out-of-range values.
      expect(() => restored.updateSettings({ intervalMinutes: 0 })).toThrowError(
        AppError,
      );
      expect(() =>
        restored.updateSettings({ intervalMinutes: 1441 }),
      ).toThrowError(AppError);
      expect(() =>
        restored.updateSettings({ intervalMinutes: 2.5 }),
      ).toThrowError(AppError);

      const persisted: HeartbeatSettingsRow | undefined = handle.db
        .select()
        .from(heartbeatSettings)
        .where(eq(heartbeatSettings.id, 1))
        .get();
      expect(persisted?.enabled).toBe(true);
      expect(persisted?.intervalMinutes).toBe(45);
      restored.close();
    } finally {
      handle.close();
    }
  });

  it("handles all tick transitions across not_due, active_run, empty, triggered, error, disabled, and closed", () => {
    const handle = openDatabase({ dbPath: ":memory:" });
    let nowMs = SAMPLE_MS;
    let heartbeatContent = "";
    const systemFiles = {
      getCoreContentSync: vi.fn(() => heartbeatContent),
    } as unknown as SystemFilesService;
    let hasActive = false;
    let shouldThrow = false;
    const startHeartbeatRun = vi.fn(() => {
      if (shouldThrow) throw new Error("model not configured");
      return { id: "hb-run-42" };
    });
    const orchestrator = {
      hasActiveRun: vi.fn(() => hasActive),
      startHeartbeatRun,
    } as unknown as ChatOrchestrator;

    try {
      const service = new HeartbeatService({
        db: handle.db,
        clock: () => new Date(nowMs),
        systemFiles,
        orchestrator,
        intervalMs: 10 * 60_000,
        sweepIntervalMs: 0,
      });

      const notDue: HeartbeatTickResult = service.tick();
      expect(notDue).toMatchObject({
        checked: false,
        triggered: false,
        skipped: true,
        reason: "not_due",
        runId: null,
      });

      nowMs += 10 * 60_000;
      hasActive = true;
      expect(service.check()).toMatchObject({
        checked: true,
        triggered: false,
        skipped: true,
        reason: "active_run",
        runId: null,
      });

      hasActive = false;
      expect(service.tick()).toMatchObject({
        checked: true,
        triggered: false,
        skipped: true,
        reason: "empty",
        runId: null,
        nextCheckAt: new Date(nowMs + 10 * 60_000).toISOString(),
      });

      nowMs += 10 * 60_000;
      heartbeatContent = "- [ ] Check overdue tasks";
      expect(service.tick()).toMatchObject({
        checked: true,
        triggered: true,
        skipped: false,
        reason: null,
        runId: "hb-run-42",
        nextCheckAt: new Date(nowMs + 10 * 60_000).toISOString(),
      });
      expect(startHeartbeatRun).toHaveBeenCalledTimes(1);

      nowMs += 10 * 60_000;
      shouldThrow = true;
      expect(service.tick()).toMatchObject({
        checked: true,
        triggered: false,
        skipped: true,
        reason: "error",
        runId: null,
        nextCheckAt: new Date(nowMs + 10 * 60_000).toISOString(),
      });

      service.updateSettings({ enabled: false });
      expect(service.tick()).toEqual({
        checked: false,
        triggered: false,
        skipped: true,
        reason: "disabled",
        runId: null,
        nextCheckAt: null,
      });

      service.close();
      expect(service.tick()).toMatchObject({
        checked: false,
        triggered: false,
        skipped: true,
        reason: "closed",
        runId: null,
      });
    } finally {
      handle.close();
    }
  });
});

function makeToolStepRow(overrides: Partial<RunStepRow> = {}): RunStepRow {
  return {
    id: 1,
    runId: "run-1",
    stepIndex: 0,
    kind: "tool",
    status: "running",
    provider: null,
    model: null,
    toolName: "http_request",
    inputTokens: null,
    outputTokens: null,
    detail: null,
    output: null,
    error: null,
    subagentIndex: null,
    subagentLabel: null,
    iconKind: "tool",
    startedAt: SAMPLE_MS,
    completedAt: null,
    ...overrides,
  };
}

function makeToolCallDeps(
  db: ReturnType<typeof openDatabase>["db"],
  overrides: {
    decision?: PolicyDecision;
    closed?: boolean;
    stopped?: boolean;
    peekNext?: number;
  } = {},
) {
  const action: SentinelAction = {
    kind: "http",
    target: "api.example.com",
    method: "POST",
    path: "/send",
    params: { url: "https://api.example.com/send" },
  };
  const decision: PolicyDecision = overrides.decision ?? {
    effect: "allow",
    source: "default",
    policyId: null,
    policyName: null,
    reason: "Allowed",
    reasonCode: null,
    reasonParams: null,
  };
  const auditAppend = vi.fn();
  const approvalCreate = vi.fn((input: {
    runId: string;
    threadId: string;
    toolCallId: string;
    toolName: string;
    action: SentinelAction;
    createdAt: number;
    expiresAt: number;
  }): ApprovalDto => ({
    ...SAMPLE_APPROVAL,
    id: "apr-created",
    runId: input.runId,
    threadId: input.threadId,
    toolCallId: input.toolCallId,
    toolName: input.toolName,
    createdAt: new Date(input.createdAt).toISOString(),
    expiresAt: new Date(input.expiresAt).toISOString(),
  }));
  const tool = {
    name: "http_request",
    describe: vi.fn((params: Record<string, unknown>) => `POST ${String(params.url ?? "")}`),
    buildAction: vi.fn(() => action),
  };
  const tools = {
    get: vi.fn((name: string) => (name === "http_request" ? tool : undefined)),
    validate: vi.fn((_name: string, raw: Record<string, unknown>) =>
      raw.invalid
        ? { ok: false as const, issues: [{ path: "url", message: "is required" }] }
        : { ok: true as const, data: raw },
    ),
  } as unknown as AgentToolRegistry;
  const sentinel = {
    evaluate: vi.fn(() => decision),
    audit: { append: auditAppend },
    approvals: { create: approvalCreate },
  };
  const realtime = { broadcast: vi.fn() };
  const recordToolResultMessage = vi.fn();
  const executeSafely = vi.fn(async () => ({ ok: true as const, content: "{}" }));
  const recordOutcome = vi.fn(() => ({ stopped: Boolean(overrides.stopped) }));
  const stepUpdate = vi.fn((id: number, patch: Partial<RunStepRow>) =>
    makeToolStepRow({ id, ...patch }),
  );
  const stepEmit = vi.fn();
  const peekNextStepIndex = vi.fn(() => overrides.peekNext ?? 5);
  const emitRunUpdated = vi.fn();
  const deps: ToolCallRuntimeDeps = {
    db,
    clock: () => SAMPLE_DATE,
    tools,
    sentinel: sentinel as unknown as ToolCallRuntimeDeps["sentinel"],
    realtime: realtime as unknown as ToolCallRuntimeDeps["realtime"],
    approvalTimeoutMs: 60_000,
    toolExecution: {
      recordToolResultMessage,
      executeSafely: executeSafely as unknown as ToolCallRuntimeDeps["toolExecution"]["executeSafely"],
      recordOutcome,
    },
    runSteps: {
      update: stepUpdate,
      emit: stepEmit,
      peekNextStepIndex,
    },
    emitRunUpdated,
    isClosed: () => Boolean(overrides.closed),
  };
  return {
    deps,
    action,
    decision,
    auditAppend,
    approvalCreate,
    realtime,
    recordToolResultMessage,
    executeSafely,
    recordOutcome,
    stepUpdate,
    stepEmit,
    emitRunUpdated,
  };
}

describe("Ticket 03 v20 tool-call-resolution and approval ops facade", () => {
  it("resolves subagent restrictions, unknown tools, validation errors, denies, and allowed decisions", () => {
    const handle = openDatabase({ dbPath: ":memory:" });
    try {
      const subagent = {
        allowedTools: new Set(["http_request"]),
        index: 1,
        label: "Worker 1",
      } as unknown as SubagentRuntime;

      const deniedSetup = makeToolCallDeps(handle.db, {
        decision: {
          effect: "deny",
          source: "rule",
          policyId: "p-1",
          policyName: "Block POST",
          reason: "Blocked by policy",
          reasonCode: null,
          reasonParams: null,
        },
      });

      const depthBlocked: ResolvedToolCall = resolveToolCall(deniedSetup.deps, {
        runId: "run-1",
        threadId: "main",
        call: { id: "c1", name: SPAWN_SUBAGENT_TOOL_NAME, arguments: {} },
        rawParams: {},
        subagent,
      });
      expect(depthBlocked).toMatchObject({
        kind: "failure",
        failure: { status: "failed" },
      });

      const disallowed = resolveToolCall(deniedSetup.deps, {
        runId: "run-1",
        threadId: "main",
        call: { id: "c2", name: "shell_exec", arguments: {} },
        rawParams: {},
        subagent,
      });
      expect(disallowed).toMatchObject({
        kind: "failure",
        failure: { error: "Tool shell_exec is not available to sub-agents" },
      });

      const unknown = resolveToolCall(deniedSetup.deps, {
        runId: "run-1",
        threadId: "main",
        call: { id: "c3", name: "missing_tool", arguments: {} },
        rawParams: {},
      });
      expect(unknown).toMatchObject({
        kind: "failure",
        failure: { error: "Unknown tool: missing_tool" },
      });

      const invalid = resolveToolCall(deniedSetup.deps, {
        runId: "run-1",
        threadId: "main",
        call: { id: "c4", name: "http_request", arguments: {} },
        rawParams: { invalid: true },
      });
      expect(invalid).toMatchObject({
        kind: "failure",
        failure: { error: "Invalid tool arguments: url is required" },
      });

      const policyDenied = resolveToolCall(deniedSetup.deps, {
        runId: "run-1",
        threadId: "main",
        call: { id: "c5", name: "http_request", arguments: {} },
        rawParams: { url: "https://api.example.com/send" },
      });
      expect(policyDenied).toMatchObject({
        kind: "failure",
        failure: { status: "denied", error: "Blocked by policy" },
      });
      expect(deniedSetup.auditAppend).toHaveBeenCalledTimes(1);

      const allowedSetup = makeToolCallDeps(handle.db);
      const allowed = resolveToolCall(allowedSetup.deps, {
        runId: "run-1",
        threadId: "main",
        call: { id: "c6", name: "http_request", arguments: {} },
        rawParams: { url: "https://api.example.com/send" },
      });
      expect(allowed).toMatchObject({
        kind: "decision",
        params: { url: "https://api.example.com/send" },
        decision: { effect: "allow" },
      });
    } finally {
      handle.close();
    }
  });

  it("handles beginApprovalWait, resumeRunAfterApproval, step transitions, and ownerDeniedFailure", () => {
    const handle = openDatabase({ dbPath: ":memory:" });
    try {
      handle.db
        .insert(threads)
        .values({
          id: "main",
          kind: "main",
          title: null,
          createdAt: SAMPLE_MS,
          updatedAt: SAMPLE_MS,
        })
        .run();
      handle.db
        .insert(runs)
        .values([
          {
            id: "run-1",
            threadId: "main",
            status: "running",
            createdAt: SAMPLE_MS,
          },
          {
            id: "run-paused",
            threadId: "main",
            status: "paused",
            createdAt: SAMPLE_MS,
          },
        ])
        .run();

      const ctx = makeToolCallDeps(handle.db, {
        decision: {
          effect: "ask",
          source: "default",
          policyId: null,
          policyName: null,
          reason: "Needs approval",
          reasonCode: null,
          reasonParams: null,
        },
      });
      const step = makeToolStepRow();
      const approval = beginApprovalWait(ctx.deps, {
        runId: "run-1",
        threadId: "main",
        callId: "c-ask",
        toolName: "http_request",
        toolStep: step,
        action: ctx.action,
        decision: ctx.decision,
      });

      expect(approval.id).toBe("apr-created");
      expect(ctx.approvalCreate).toHaveBeenCalledWith(
        expect.objectContaining({
          createdAt: SAMPLE_MS,
          expiresAt: SAMPLE_MS + 60_000,
        }),
      );
      expect(
        handle.db.select().from(runs).where(eq(runs.id, "run-1")).get()?.status,
      ).toBe("waiting_approval");
      expect(ctx.stepUpdate).toHaveBeenCalledWith(step.id, {
        status: "waiting_approval",
      });
      expect(ctx.stepEmit).toHaveBeenCalled();
      expect(ctx.emitRunUpdated).toHaveBeenCalledWith("run-1");
      expect(ctx.realtime.broadcast).toHaveBeenCalledWith({
        type: "approval.created",
        threadId: "main",
        runId: "run-1",
        approval,
      });

      resumeRunAfterApproval(ctx.deps, "run-1");
      expect(
        handle.db.select().from(runs).where(eq(runs.id, "run-1")).get()?.status,
      ).toBe("running");
      resumeRunAfterApproval(ctx.deps, "run-paused");
      expect(
        handle.db.select().from(runs).where(eq(runs.id, "run-paused")).get()
          ?.status,
      ).toBe("paused");

      const updated = updateToolStep(ctx.deps, step, { status: "paused" });
      expect(updated?.status).toBe("paused");

      const reopened = reopenToolStep(ctx.deps, step, "http_request", {
        url: "https://api.example.com/retry",
      });
      expect(reopened.status).toBe("running");
      expect(reopened.detail).toContain("https://api.example.com/retry");

      const deniedWithFeedback: ToolCallFailure = ownerDeniedFailure({
        ...SAMPLE_APPROVAL,
        feedback: "wrong recipient",
      });
      expect(deniedWithFeedback).toEqual({
        status: "denied",
        content: JSON.stringify({
          error: "Owner denied this action: wrong recipient",
          decision: "denied",
          feedback: "wrong recipient",
        }),
        error: "Denied by Owner: wrong recipient",
      });

      const deniedPlain = ownerDeniedFailure({
        ...SAMPLE_APPROVAL,
        feedback: null,
      });
      expect(deniedPlain.error).toBe("Denied by Owner");
    } finally {
      handle.close();
    }
  });

  it("records tool failures and executes tool calls with stop and step-index guards", async () => {
    const handle = openDatabase({ dbPath: ":memory:" });
    try {
      const ctx = makeToolCallDeps(handle.db, { peekNext: 8 });
      const step = makeToolStepRow();

      const afterFailure = recordToolFailure(ctx.deps, {
        runId: "run-1",
        threadId: "main",
        callId: "c-fail",
        toolName: "http_request",
        toolStep: step,
        failure: {
          status: "denied",
          content: '{"error":"no"}',
          error: "no",
        },
        nextStepIndex: 2,
      });
      expect(afterFailure).toBe(8);
      expect(ctx.recordToolResultMessage).toHaveBeenCalledTimes(1);

      const okRun = await executeToolCall(ctx.deps, {
        runId: "run-1",
        threadId: "main",
        callId: "c-ok",
        toolName: "http_request",
        toolStep: step,
        params: { url: "https://api.example.com/send" },
        controller: new AbortController(),
        nextStepIndex: 10,
      });
      expect(okRun).toEqual({ nextStepIndex: 10, stopped: false });

      const closedCtx = makeToolCallDeps(handle.db, { closed: true });
      const closedRun = await executeToolCall(closedCtx.deps, {
        runId: "run-1",
        threadId: "main",
        callId: "c-closed",
        toolName: "http_request",
        toolStep: step,
        params: {},
        controller: new AbortController(),
        nextStepIndex: 3,
      });
      expect(closedRun).toEqual({ nextStepIndex: 3, stopped: true });
      expect(closedCtx.recordOutcome).not.toHaveBeenCalled();

      const stoppedCtx = makeToolCallDeps(handle.db, { stopped: true });
      const stoppedRun = await executeToolCall(stoppedCtx.deps, {
        runId: "run-1",
        threadId: "main",
        callId: "c-stop",
        toolName: "http_request",
        toolStep: step,
        params: {},
        controller: new AbortController(),
        nextStepIndex: 4,
      });
      expect(stoppedRun).toEqual({ nextStepIndex: 4, stopped: true });
    } finally {
      handle.close();
    }
  });
});
