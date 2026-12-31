import {
  FORGET_DOMAINS,
  MAIN_THREAD_ID,
  MAX_BACKGROUND_SUBAGENT_LABEL_CHARS,
  MAX_BACKGROUND_SUBAGENT_TASK_CHARS,
  MAX_BACKGROUND_SUBAGENT_TIMEOUT_MS,
  type RealtimeServerEvent,
} from "@muse/shared";
import { eq } from "drizzle-orm";
import { describe, expect, it } from "vitest";
import {
  BACKGROUND_SUBAGENT_DENIED_TOOLS,
  TERMINAL_BACKGROUND_SUBAGENT_STATUSES,
  clampBackgroundSummary,
  deriveBackgroundLabel,
  validateSpawnFields,
} from "../src/chat/background-subagent-contract.js";
import { toBackgroundSubagentDto } from "../src/chat/background-subagent-dto.js";
import { BackgroundSubagentStore } from "../src/chat/background-subagent-store.js";
import {
  DEFAULT_FORGET_PLAN_TTL_MS,
  ForgetService,
} from "../src/data-controls/forget-service.js";
import { isCoreSystemFilePath } from "../src/data-controls/forget-paths.js";
import { openDatabase } from "../src/db/client.js";
import {
  systemFiles,
  threadContextState,
  threads,
} from "../src/db/schema.js";
import {
  BASE_EVENT_HOOK_BACKOFF_MS,
  MAX_EVENT_HOOK_EXP_BACKOFF_MS,
  MAX_EVENT_HOOK_RETRY_AFTER_MS,
  computeFailureBackoffUntil,
  computeRetryAfterBackoffUntil,
  toApprovedHookAction,
} from "../src/event-hooks/runner.js";
import {
  resolveValidatedEventHookTarget,
  validateEventHookRegex,
} from "../src/event-hooks/service-normalize.js";

describe("Ticket 02 v27 Event Hook backoff, validation, and SSRF boundaries", () => {
  it("computes capped exponential failure backoff and bounded retryAfter delays", () => {
    const base = 1_000_000;
    expect(BASE_EVENT_HOOK_BACKOFF_MS).toBe(60_000);
    expect(MAX_EVENT_HOOK_EXP_BACKOFF_MS).toBe(6 * 3_600_000);
    expect(MAX_EVENT_HOOK_RETRY_AFTER_MS).toBe(24 * 3_600_000);

    expect(computeFailureBackoffUntil(base, 1)).toBe(base + 60_000);
    expect(computeFailureBackoffUntil(base, 2)).toBe(base + 120_000);
    expect(computeFailureBackoffUntil(base, 3)).toBe(base + 240_000);
    expect(computeFailureBackoffUntil(base, 0)).toBe(base + 60_000);
    expect(computeFailureBackoffUntil(base, 15)).toBe(base + 6 * 3_600_000);
    expect(computeFailureBackoffUntil(base, 999)).toBe(base + 6 * 3_600_000);

    expect(computeRetryAfterBackoffUntil(base, null)).toBeNull();
    expect(computeRetryAfterBackoffUntil(base, Number.NaN)).toBeNull();
    expect(computeRetryAfterBackoffUntil(base, Number.POSITIVE_INFINITY)).toBeNull();
    expect(computeRetryAfterBackoffUntil(base, 0)).toBeNull();
    expect(computeRetryAfterBackoffUntil(base, -5)).toBeNull();
    expect(computeRetryAfterBackoffUntil(base, 0.001)).toBe(base + 1_000);
    expect(computeRetryAfterBackoffUntil(base, 2.5)).toBe(base + 2_500);
    expect(computeRetryAfterBackoffUntil(base, 24 * 3_600 + 1)).toBe(
      base + MAX_EVENT_HOOK_RETRY_AFTER_MS,
    );
  });

  it("normalizes regex patterns and rejects invalid or nested-quantifier patterns", () => {
    expect(validateEventHookRegex(null)).toBeNull();
    expect(validateEventHookRegex(undefined)).toBeNull();
    expect(validateEventHookRegex("   ")).toBeNull();
    expect(validateEventHookRegex("  price-(?<tier>gold|silver)\\d+  ")).toBe(
      "price-(?<tier>gold|silver)\\d+",
    );
    expect(validateEventHookRegex("(?:alpha|beta)+")).toBe("(?:alpha|beta)+");

    expect(() => validateEventHookRegex("(")).toThrowError(
      expect.objectContaining({ status: 400, code: "INVALID_REGEX" }),
    );
    expect(() => validateEventHookRegex("(a+)+")).toThrowError(
      expect.objectContaining({ status: 400, code: "INVALID_REGEX" }),
    );
    expect(() => validateEventHookRegex("(a{1,2})*")).toThrowError(
      expect.objectContaining({ status: 400, code: "INVALID_REGEX" }),
    );
  });

  it("normalizes HTTP and script targets and rejects SSRF or unsafe script paths", () => {
    expect(
      resolveValidatedEventHookTarget({
        kind: "http",
        url: "  https://example.com/feed.xml  ",
        scriptPath: null,
        scriptCommand: null,
      }),
    ).toEqual({
      url: "https://example.com/feed.xml",
      scriptPath: null,
      scriptCommand: null,
    });

    expect(() =>
      resolveValidatedEventHookTarget({
        kind: "http",
        url: "   ",
        scriptPath: null,
        scriptCommand: null,
      }),
    ).toThrowError(
      expect.objectContaining({ status: 400, code: "INVALID_URL" }),
    );

    for (const unsafeUrl of [
      "http://localhost/feed",
      "http://127.0.0.1/feed",
      "http://10.0.0.8/feed",
      "http://[::ffff:127.0.0.1]/feed",
      "https://owner:secret@example.com/feed",
      "file:///etc/passwd",
    ]) {
      expect(() =>
        resolveValidatedEventHookTarget({
          kind: "http",
          url: unsafeUrl,
          scriptPath: null,
          scriptCommand: null,
        }),
      ).toThrowError(
        expect.objectContaining({ status: 400, code: "SSRF_BLOCKED" }),
      );
    }

    expect(
      resolveValidatedEventHookTarget({
        kind: "script",
        url: "",
        scriptPath: "hooks/scripts/check_price.py",
        scriptCommand: null,
      }),
    ).toEqual({
      url: "",
      scriptPath: "hooks/scripts/check_price.py",
      scriptCommand: null,
    });

    expect(
      resolveValidatedEventHookTarget({
        kind: "script",
        url: " https://api.example.com/items ",
        scriptPath: "hooks/scripts/watch.mjs",
        scriptCommand: "node",
      }),
    ).toEqual({
      url: "https://api.example.com/items",
      scriptPath: "hooks/scripts/watch.mjs",
      scriptCommand: "node",
    });

    expect(() =>
      resolveValidatedEventHookTarget({
        kind: "script",
        url: "",
        scriptPath: "../escape.py",
        scriptCommand: null,
      }),
    ).toThrowError(
      expect.objectContaining({ status: 400, code: "INVALID_SCRIPT_PATH" }),
    );

    expect(() =>
      resolveValidatedEventHookTarget({
        kind: "script",
        url: "",
        scriptPath: "hooks/scripts/check.rb",
        scriptCommand: null,
      }),
    ).toThrowError(
      expect.objectContaining({
        status: 400,
        code: "UNSUPPORTED_SCRIPT_INTERPRETER",
      }),
    );
  });

  it("normalizes approved hook action snapshots for HTTP and script targets", () => {
    const httpApproved = toApprovedHookAction({
      target: "event_hook_fetch",
      method: "GET",
      path: null,
      params: {},
    });
    expect(httpApproved).toEqual({
      target: "event_hook_fetch",
      method: "GET",
      path: null,
    });
    expect("scriptCommand" in httpApproved).toBe(false);

    expect(
      toApprovedHookAction({
        target: "EVENT_HOOK_SCRIPT",
        method: "event_hook_script",
        path: "hooks/scripts/check.py",
        params: { scriptCommand: "python3" },
      }),
    ).toEqual({
      target: "EVENT_HOOK_SCRIPT",
      method: "event_hook_script",
      path: "hooks/scripts/check.py",
      scriptCommand: "python3",
    });

    expect(
      toApprovedHookAction({
        target: "event_hook_script",
        method: "event_hook_script",
        path: "hooks/scripts/check.py",
        params: { scriptCommand: 123 },
      }),
    ).toEqual({
      target: "event_hook_script",
      method: "event_hook_script",
      path: "hooks/scripts/check.py",
      scriptCommand: null,
    });
  });
});

describe("Ticket 02 v27 Background Sub-agent contract, DTO, and status transitions", () => {
  it("enforces the denylist, summary/label bounds, and spawn field validation", () => {
    expect(TERMINAL_BACKGROUND_SUBAGENT_STATUSES.has("completed")).toBe(true);
    expect(TERMINAL_BACKGROUND_SUBAGENT_STATUSES.has("failed")).toBe(true);
    expect(TERMINAL_BACKGROUND_SUBAGENT_STATUSES.has("cancelled")).toBe(true);
    expect(TERMINAL_BACKGROUND_SUBAGENT_STATUSES.has("queued")).toBe(false);
    expect(TERMINAL_BACKGROUND_SUBAGENT_STATUSES.has("running")).toBe(false);

    expect(BACKGROUND_SUBAGENT_DENIED_TOOLS.has("subagent_spawn")).toBe(true);
    expect(BACKGROUND_SUBAGENT_DENIED_TOOLS.has("spawn_subagent")).toBe(true);
    expect(BACKGROUND_SUBAGENT_DENIED_TOOLS.has("event_hook_create")).toBe(true);
    expect(BACKGROUND_SUBAGENT_DENIED_TOOLS.has("update_system_file")).toBe(true);
    expect(BACKGROUND_SUBAGENT_DENIED_TOOLS.has("web_search")).toBe(false);

    expect(clampBackgroundSummary("   ")).toBeNull();
    expect(clampBackgroundSummary("  concise summary  ")).toBe("concise summary");
    const clamped = clampBackgroundSummary("x".repeat(8_001));
    expect(clamped).not.toBeNull();
    expect(clamped?.length).toBe(8_000);
    expect(clamped?.endsWith("…")).toBe(true);

    expect(deriveBackgroundLabel("  inspect logs  ", "  Deep Dive  ")).toBe(
      "Deep Dive",
    );
    expect(deriveBackgroundLabel("   ", undefined)).toBe("后台子智能体");
    expect(() =>
      deriveBackgroundLabel("task", "x".repeat(MAX_BACKGROUND_SUBAGENT_LABEL_CHARS + 1)),
    ).toThrowError(
      expect.objectContaining({ status: 400, code: "VALIDATION_ERROR" }),
    );

    const normalized = validateSpawnFields(
      {
        task: "  inspect logs  ",
        label: "",
        kind: "deep_research",
        handoffMode: "notify",
        timeoutMs: 1_500,
      },
      30_000,
    );
    expect(normalized).toEqual({
      task: "inspect logs",
      label: "inspect logs",
      kind: "deep_research",
      handoffMode: "notify",
      timeoutMs: 1_500,
    });

    const defaults = validateSpawnFields(
      { task: "Summarize release notes" },
      30_000,
    );
    expect(defaults).toEqual({
      task: "Summarize release notes",
      label: "Summarize release notes",
      kind: "general",
      handoffMode: "followup_run",
      timeoutMs: 30_000,
    });

    expect(() =>
      validateSpawnFields({ task: "   " }, 30_000),
    ).toThrowError(
      expect.objectContaining({ status: 400, code: "VALIDATION_ERROR" }),
    );
    expect(() =>
      validateSpawnFields(
        { task: "x".repeat(MAX_BACKGROUND_SUBAGENT_TASK_CHARS + 1) },
        30_000,
      ),
    ).toThrowError(
      expect.objectContaining({ status: 400, code: "VALIDATION_ERROR" }),
    );
    expect(() =>
      validateSpawnFields(
        { task: "missing thread", timeoutMs: MAX_BACKGROUND_SUBAGENT_TIMEOUT_MS + 1 },
        30_000,
      ),
    ).toThrowError(
      expect.objectContaining({ status: 400, code: "VALIDATION_ERROR" }),
    );
  });

  it("serializes DTOs and advances persisted status transitions with broadcasts", () => {
    const handle = openDatabase({ dbPath: ":memory:" });
    try {
      const now = Date.parse("2026-06-01T10:00:00.000Z");
      handle.db
        .insert(threads)
        .values({
          id: MAIN_THREAD_ID,
          kind: "main",
          title: "Main Chat",
          pinned: false,
          titleManuallySet: false,
          archived: false,
          createdAt: now,
          updatedAt: now,
        })
        .run();
      const events: RealtimeServerEvent[] = [];
      const store = new BackgroundSubagentStore({
        db: handle.db,
        realtime: {
          broadcast: (event) => {
            events.push(event);
          },
        },
        runSteps: { list: () => [] },
      });

      expect(() => store.assertThreadExists("missing-thread")).toThrowError(
        expect.objectContaining({ status: 404, code: "THREAD_NOT_FOUND" }),
      );
      store.assertThreadExists(MAIN_THREAD_ID);

      const queued = store.insertQueued({
        id: "bg-1",
        threadId: MAIN_THREAD_ID,
        parentRunId: null,
        label: "Study",
        task: "Read documentation",
        kind: "general",
        handoffMode: "notify",
        now,
      });
      expect(queued).toMatchObject({
        id: "bg-1",
        threadId: MAIN_THREAD_ID,
        parentRunId: null,
        workerRunId: null,
        label: "Study",
        task: "Read documentation",
        kind: "general",
        status: "queued",
        statusPhrase: "排队中…",
        summary: null,
        result: null,
        error: null,
        inputTokens: 0,
        outputTokens: 0,
        handoffMode: "notify",
        handoffRunId: null,
        createdAt: "2026-06-01T10:00:00.000Z",
        startedAt: null,
        completedAt: null,
        updatedAt: "2026-06-01T10:00:00.000Z",
      });
      const queuedRow = store.getRow("bg-1");
      if (!queuedRow) throw new Error("expected queued background Sub-agent row");
      expect(toBackgroundSubagentDto(queuedRow)).toEqual(queued);

      store.startWorkerRun(queuedRow, "run-bg-1", "思考中…", now + 1_000);
      expect(store.get("bg-1")).toMatchObject({
        status: "running",
        workerRunId: "run-bg-1",
        statusPhrase: "思考中…",
        startedAt: "2026-06-01T10:00:01.000Z",
      });
      expect(store.getRunRow("run-bg-1")).toMatchObject({
        id: "run-bg-1",
        threadId: MAIN_THREAD_ID,
        status: "running",
        runKind: "subagent",
        title: "Study",
      });
      expect(store.listNonTerminal().map((row) => row.id)).toEqual(["bg-1"]);

      const beforeBlankPhrase = events.length;
      store.updateStatusPhrase("bg-1", "run-bg-1", "   ", now + 1_500);
      expect(events.length).toBe(beforeBlankPhrase);
      expect(store.get("bg-1").statusPhrase).toBe("思考中…");

      store.updateStatusPhrase("bg-1", "run-bg-1", " 正在检索… ", now + 2_000);
      expect(store.get("bg-1").statusPhrase).toBe("正在检索…");
      store.updateTokens("bg-1", "run-bg-1", 120, 45, now + 3_000);
      expect(store.get("bg-1")).toMatchObject({
        inputTokens: 120,
        outputTokens: 45,
        updatedAt: "2026-06-01T10:00:03.000Z",
      });

      const completed = store.finalizeWorkerRun({
        id: "bg-1",
        workerRunId: "run-bg-1",
        status: "completed",
        statusPhrase: "已完成",
        summary: "Read the documentation",
        resultValue: { answer: 42 },
        error: null,
        inputTokens: 120,
        outputTokens: 45,
        completedAt: now + 4_000,
      });
      expect(completed).toMatchObject({
        status: "completed",
        statusPhrase: "已完成",
        summary: "Read the documentation",
        result: { answer: 42 },
        completedAt: "2026-06-01T10:00:04.000Z",
      });
      expect(store.getRunRow("run-bg-1")).toMatchObject({
        status: "completed",
        statusPhrase: "已完成",
        summary: "Read the documentation",
        inputTokens: 120,
        outputTokens: 45,
        completedAt: now + 4_000,
      });
      expect(store.listNonTerminal()).toHaveLength(0);
      expect(store.list({ threadId: MAIN_THREAD_ID, status: "completed" })).toHaveLength(1);

      store.insertQueued({
        id: "bg-2",
        threadId: MAIN_THREAD_ID,
        parentRunId: null,
        label: "Cancel me",
        task: "Long task",
        kind: "general",
        handoffMode: "none",
        now: now + 5_000,
      });
      const row2 = store.getRow("bg-2");
      if (!row2) throw new Error("expected bg-2 row");
      store.startWorkerRun(row2, "run-bg-2", "启动中…", now + 5_100);
      store.cancelSubagentsInDb(["bg-2"], "已取消", "Owner cancelled", now + 5_500);
      store.cancelWorkerRunsInDb(["run-bg-2"], "已取消", "Owner cancelled", now + 5_500);
      const lateFinalize = store.finalizeWorkerRun({
        id: "bg-2",
        workerRunId: "run-bg-2",
        status: "failed",
        statusPhrase: "失败",
        summary: null,
        resultValue: null,
        error: "late error",
        inputTokens: 0,
        outputTokens: 0,
        completedAt: now + 6_000,
      });
      expect(lateFinalize).toBeNull();
      expect(store.get("bg-2")).toMatchObject({
        status: "cancelled",
        statusPhrase: "已取消",
        error: "Owner cancelled",
      });
      expect(store.getRunRow("run-bg-2")).toMatchObject({
        status: "cancelled",
        error: "Owner cancelled",
      });

      store.insertQueued({
        id: "bg-3",
        threadId: MAIN_THREAD_ID,
        parentRunId: null,
        label: "Handoff",
        task: "Prepare handoff",
        kind: "general",
        handoffMode: "followup_run",
        now: now + 6_100,
      });
      store.setHandoffRunId("bg-3", "run-handoff-3", now + 6_200);
      expect(store.get("bg-3").handoffRunId).toBe("run-handoff-3");

      store.insertQueued({
        id: "bg-4",
        threadId: MAIN_THREAD_ID,
        parentRunId: null,
        label: "Queued orphan",
        task: "Wait in queue",
        kind: "general",
        handoffMode: "none",
        now: now + 6_300,
      });
      store.insertQueued({
        id: "bg-5",
        threadId: MAIN_THREAD_ID,
        parentRunId: null,
        label: "Running orphan",
        task: "Run before restart",
        kind: "general",
        handoffMode: "none",
        now: now + 6_400,
      });
      const row5 = store.getRow("bg-5");
      if (!row5) throw new Error("expected bg-5 row");
      store.startWorkerRun(row5, "run-bg-5", "执行中…", now + 6_500);

      const recovered = store.recoverOrphans(now + 7_000);
      expect(recovered).toBe(3);
      expect(store.listNonTerminal()).toHaveLength(0);
      expect(store.get("bg-4")).toMatchObject({
        status: "cancelled",
        error: "Interrupted when Control Plane restarted",
        completedAt: "2026-06-01T10:00:07.000Z",
      });
      expect(store.getRunRow("run-bg-5")).toMatchObject({
        status: "cancelled",
        error: "Interrupted when Control Plane restarted",
      });
      expect(events.some((event) => event.type === "background_subagent.updated")).toBe(true);
      expect(events.some((event) => event.type === "run.updated")).toBe(true);
    } finally {
      handle.close();
    }
  });
});

function createForgetHarness(initialNow: number, planTtlMs: number) {
  let now = initialNow;
  const handle = openDatabase({ dbPath: ":memory:" });
  const forget = new ForgetService({
    db: handle.db,
    memory: { delete: () => {} },
    goals: { delete: () => {} },
    feed: { delete: () => {} },
    ideas: { delete: () => {} },
    routines: { delete: () => {} },
    artifacts: { delete: async () => {} },
    clock: () => new Date(now),
    planTtlMs,
  });
  return {
    handle,
    forget,
    advance: (ms: number) => {
      now += ms;
    },
    close: () => handle.close(),
  };
}

describe("Ticket 02 v27 ForgetService candidate protection and plan TTL", () => {
  it("protects Main Chat and core System Files while scanning cross-domain candidates", async () => {
    const base = Date.parse("2026-04-01T10:00:00.000Z");
    const harness = createForgetHarness(base, 60_000);
    try {
      harness.handle.db
        .insert(threads)
        .values([
          {
            id: MAIN_THREAD_ID,
            kind: "main",
            title: "Project Helios Main Chat",
            pinned: false,
            titleManuallySet: false,
            archived: false,
            createdAt: base,
            updatedAt: base,
          },
          {
            id: "side-helios-title",
            kind: "side",
            title: "Project Helios Roadmap",
            pinned: false,
            titleManuallySet: true,
            archived: false,
            createdAt: base,
            updatedAt: base,
          },
          {
            id: "side-helios-summary",
            kind: "side",
            title: "Q3 Sync",
            pinned: false,
            titleManuallySet: true,
            archived: false,
            createdAt: base,
            updatedAt: base,
          },
          {
            id: "side-keep",
            kind: "side",
            title: "Cooking Notes",
            pinned: false,
            titleManuallySet: true,
            archived: false,
            createdAt: base,
            updatedAt: base,
          },
        ])
        .run();
      harness.handle.db
        .insert(threadContextState)
        .values({
          threadId: "side-helios-summary",
          summary: "Reviewed project helios staffing and budget",
          updatedAt: base,
        })
        .run();
      harness.handle.db
        .update(systemFiles)
        .set({ content: "Core SOUL mentioning Project Helios" })
        .where(eq(systemFiles.path, "SOUL.md"))
        .run();
      harness.handle.db
        .insert(systemFiles)
        .values([
          {
            path: "nested/MEMORY.md",
            content: "Nested core name mentioning Project Helios",
            createdAt: base,
            updatedAt: base,
          },
          {
            path: "notes/helios-brief.md",
            content: "Custom notes for Project Helios",
            createdAt: base,
            updatedAt: base,
          },
          {
            path: "notes/recipes.md",
            content: "Sourdough hydration chart",
            createdAt: base,
            updatedAt: base,
          },
        ])
        .run();

      expect(isCoreSystemFilePath("SOUL.md")).toBe(true);
      expect(isCoreSystemFilePath("./nested/memory.md")).toBe(true);
      expect(isCoreSystemFilePath("   ")).toBe(true);
      expect(isCoreSystemFilePath("notes/helios-brief.md")).toBe(false);

      const plan = await harness.forget.createPlan({
        query: "project helios",
        domains: ["threads", "system_files"],
      });
      expect(plan.domains).toEqual(["threads", "system_files"]);
      expect(
        plan.targets
          .filter((target) => target.domain === "threads")
          .map((target) => target.id)
          .sort(),
      ).toEqual(["side-helios-summary", "side-helios-title"]);
      expect(
        plan.targets
          .filter((target) => target.domain === "system_files")
          .map((target) => target.id),
      ).toEqual(["notes/helios-brief.md"]);
      expect(plan.counts).toEqual({
        memories: 0,
        threads: 2,
        messages: 0,
        system_files: 1,
        artifacts: 0,
        goals: 0,
        feed: 0,
        ideas: 0,
        routines: 0,
        event_hooks: 0,
      });

      const confirmed = await harness.forget.confirmPlan(plan.id);
      expect(confirmed).toMatchObject({ status: "confirmed", totalDeleted: 3 });
      const after = await harness.forget.createPlan({
        query: "project helios",
        domains: ["threads", "system_files"],
      });
      expect(after.totalCount).toBe(0);
    } finally {
      harness.close();
    }
  });

  it("expires Forget plans once their TTL elapses and rejects pending actions", async () => {
    const start = Date.parse("2026-04-01T10:00:00.000Z");
    const harness = createForgetHarness(start, 60_000);
    try {
      expect(DEFAULT_FORGET_PLAN_TTL_MS).toBe(15 * 60_000);

      const plan = await harness.forget.createPlan({ query: "acme" });
      expect(plan.domains).toEqual([...FORGET_DOMAINS]);
      expect(plan.status).toBe("pending");
      expect(plan.expiresAt).toBe(new Date(start + 60_000).toISOString());

      harness.advance(59_999);
      expect(harness.forget.getPlan(plan.id).status).toBe("pending");
      harness.advance(1);
      expect(harness.forget.getPlan(plan.id).status).toBe("expired");

      await expect(harness.forget.confirmPlan(plan.id)).rejects.toThrowError(
        expect.objectContaining({ status: 409, code: "FORGET_PLAN_EXPIRED" }),
      );
      expect(() => harness.forget.cancelPlan(plan.id)).toThrowError(
        expect.objectContaining({ status: 409, code: "FORGET_PLAN_EXPIRED" }),
      );
      expect(harness.forget.listPlans(10).map((entry) => entry.status)).toEqual([
        "expired",
      ]);

      await expect(
        harness.forget.createPlan({ query: "   " }),
      ).rejects.toThrowError(
        expect.objectContaining({ status: 400, code: "VALIDATION_ERROR" }),
      );
    } finally {
      harness.close();
    }
  });
});
