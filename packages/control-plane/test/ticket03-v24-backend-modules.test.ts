import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  MAIN_THREAD_ID,
  type AttachmentDto,
  type OwnerProfile,
  type RealtimeServerEvent,
} from "@muse/shared";
import { AgentToolRegistry } from "../src/agent/tools.js";
import { createControlPlane, type ControlPlane } from "../src/app.js";
import {
  describeMcpError as helperDescribeMcpError,
  findMcpToolRow,
  generateAgentToolName,
  normalizeDiscoveredMcpTool,
} from "../src/connectors/mcp/mcp-tool-bridge-helpers.js";
import {
  McpToolBridge,
  describeMcpError,
} from "../src/connectors/mcp/mcp-tool-bridge.js";
import { McpTransportError } from "../src/connectors/mcp/protocol.js";
import {
  buildCompactionPromptMessages,
  buildConversationMessages,
  formatCompactionTranscript,
} from "../src/chat/context-compactor-helpers.js";
import { ContextCompactor } from "../src/chat/context-compactor.js";
import type { MessageRow } from "../src/chat/run-model.js";
import {
  exportFeed,
  exportIdeas,
  exportMessages,
  exportSystemFiles,
  safeTags,
} from "../src/data-controls/export-builders.js";
import { openDatabase, type DatabaseHandle } from "../src/db/client.js";
import {
  artifacts,
  connectorMcpServers,
  connectorMcpTools,
  feedPosts,
  ideas,
  messages,
  systemFiles,
  threads,
  usageRecords,
} from "../src/db/schema.js";
import { AppError } from "../src/errors.js";
import { ModelSettingsService } from "../src/llm/settings.js";
import { SentinelService } from "../src/sentinel/service.js";
import { UsageService } from "../src/usage/service.js";
import { Vault } from "../src/vault/vault.js";
import {
  CronExpressionError as ParserCronExpressionError,
  parseCron,
  parseField,
  parseValue,
} from "../src/routines/cron-parser.js";
import {
  CronExpressionError,
  describeCronExpression,
  nextCronOccurrence,
  validateCronExpression,
} from "../src/routines/cron.js";
import { createTempDir, TEST_MASTER_KEY, type TempDir } from "./helpers.js";
import { ScriptedLlmGateway, streamText } from "./scripted-gateway.js";
import { createFakeClock } from "./sentinel-helpers.js";

describe("Ticket 03 v24 DataControls export builders & reset decomposition", () => {
  let temp: TempDir;
  let handle: DatabaseHandle | null = null;
  let cp: ControlPlane | null = null;

  beforeEach(async () => {
    temp = await createTempDir("ticket03-v24-data-controls");
  });

  afterEach(async () => {
    cp?.close();
    cp = null;
    handle?.close();
    handle = null;
    await temp.cleanup();
  });

  it("normalizes tags in safeTags across valid, mixed, empty, and malformed inputs", () => {
    expect(safeTags('["news","ai"]')).toEqual(["news", "ai"]);
    expect(safeTags('["ok",123,null,true,"kept"]')).toEqual(["ok", "kept"]);
    expect(safeTags(null)).toEqual([]);
    expect(safeTags(undefined)).toEqual([]);
    expect(safeTags("")).toEqual([]);
    expect(safeTags("{bad-json")).toEqual([]);
    expect(safeTags('{"not":"array"}')).toEqual([]);
  });

  it("projects messages, system files, ideas, and sanitized feed rows from SQLite", () => {
    handle = openDatabase({ dbPath: ":memory:" });
    const baseMs = Date.parse("2026-04-01T08:00:00.000Z");

    handle.db
      .insert(threads)
      .values({
        id: MAIN_THREAD_ID,
        kind: "main",
        title: "Main Chat",
        pinned: true,
        titleManuallySet: false,
        archived: false,
        lastReadAt: baseMs,
        createdAt: baseMs,
        updatedAt: baseMs,
      })
      .run();

    handle.db
      .insert(messages)
      .values([
        {
          threadId: MAIN_THREAD_ID,
          role: "owner",
          content: "Hello",
          status: "complete",
          inputTokens: 12,
          outputTokens: 0,
          createdAt: baseMs,
          updatedAt: baseMs + 1_000,
        },
        {
          threadId: MAIN_THREAD_ID,
          role: "assistant",
          content: "Hi there",
          status: "complete",
          toolName: "search",
          inputTokens: 5,
          outputTokens: 8,
          createdAt: baseMs + 2_000,
          updatedAt: baseMs + 3_000,
        },
      ])
      .run();

    handle.db
      .insert(systemFiles)
      .values([
        {
          path: "nested/dir/SOUL.md",
          content: "Be helpful",
          createdAt: baseMs,
          updatedAt: baseMs + 500,
        },
        {
          path: "win\\folder\\HEARTBEAT.md",
          content: "- [ ] Check status",
          createdAt: baseMs + 100,
          updatedAt: baseMs + 600,
        },
      ])
      .run();

    handle.db
      .insert(ideas)
      .values([
        {
          id: "idea-1",
          category: "Work",
          title: "Dismissed idea",
          description: "desc",
          prompt: "prompt",
          status: "dismissed",
          source: "agent",
          createdAt: baseMs,
          updatedAt: baseMs,
        },
        {
          id: "idea-2",
          category: "Life",
          title: "Started idea",
          description: "desc2",
          prompt: "prompt2",
          status: "started",
          source: "default",
          createdAt: baseMs + 1,
          updatedAt: baseMs + 1,
        },
        {
          id: "idea-3",
          category: "Other",
          title: "Unknown status idea",
          description: "desc3",
          prompt: "prompt3",
          status: "unexpected",
          source: "legacy",
          createdAt: baseMs + 2,
          updatedAt: baseMs + 2,
        },
      ])
      .run();

    handle.db
      .insert(feedPosts)
      .values([
        {
          id: "feed-1",
          title: "Unsafe JS",
          content: "Body",
          url: "javascript:alert(1)",
          tags: '["sec",42]',
          liked: true,
          createdAt: baseMs,
        },
        {
          id: "feed-2",
          title: "Unsafe data",
          content: "Body",
          url: "data:text/html,<script>1</script>",
          tags: "{oops",
          liked: false,
          createdAt: baseMs + 1,
        },
        {
          id: "feed-3",
          title: "Safe HTTPS",
          content: "Body",
          url: "https://example.com/brief",
          tags: '["daily"]',
          liked: false,
          createdAt: baseMs + 2,
        },
      ])
      .run();

    const exportedMessages = exportMessages(handle.db);
    expect(exportedMessages).toHaveLength(2);
    expect(exportedMessages[0]).toMatchObject({
      threadId: MAIN_THREAD_ID,
      role: "owner",
      content: "Hello",
      inputTokens: 12,
      createdAt: "2026-04-01T08:00:00.000Z",
      updatedAt: "2026-04-01T08:00:01.000Z",
    });

    const exportedFiles = exportSystemFiles(handle.db);
    expect(exportedFiles.map((file) => file.name)).toEqual([
      "SOUL.md",
      "HEARTBEAT.md",
    ]);

    const exportedIdeas = exportIdeas(handle.db);
    expect(exportedIdeas.map((idea) => [idea.id, idea.status, idea.source])).toEqual([
      ["idea-1", "dismissed", "agent"],
      ["idea-2", "started", "default"],
      ["idea-3", "active", "default"],
    ]);

    const exportedFeed = exportFeed(handle.db);
    expect(exportedFeed).toEqual([
      {
        id: "feed-1",
        title: "Unsafe JS",
        content: "Body",
        summary: null,
        url: null,
        source: null,
        category: null,
        tags: ["sec"],
        threadId: null,
        runId: null,
        liked: true,
        createdAt: "2026-04-01T08:00:00.000Z",
      },
      {
        id: "feed-2",
        title: "Unsafe data",
        content: "Body",
        summary: null,
        url: null,
        source: null,
        category: null,
        tags: [],
        threadId: null,
        runId: null,
        liked: false,
        createdAt: "2026-04-01T08:00:00.001Z",
      },
      {
        id: "feed-3",
        title: "Safe HTTPS",
        content: "Body",
        summary: null,
        url: "https://example.com/brief",
        source: null,
        category: null,
        tags: ["daily"],
        threadId: null,
        runId: null,
        liked: false,
        createdAt: "2026-04-01T08:00:00.002Z",
      },
    ]);
  });

  it("composes export builders in buildExport() and tolerates errors across resetAll()", async () => {
    const fakeClock = createFakeClock("2026-04-02T10:00:00.000Z");
    cp = createControlPlane({
      dataDir: temp.dir,
      masterKey: TEST_MASTER_KEY,
      sandboxUrl: null,
      clock: fakeClock.clock,
      llmGateway: new ScriptedLlmGateway(),
      routineSweepIntervalMs: 0,
      heartbeatSweepIntervalMs: 0,
      approvalSweepIntervalMs: 0,
    });
    const now = fakeClock.nowMs();
    const owner: OwnerProfile = { id: 1, createdAt: "2026-04-02T09:00:00.000Z" };

    cp.db
      .insert(feedPosts)
      .values({
        id: "fp-legacy",
        title: "Legacy",
        content: "Unsafe url",
        url: "javascript:void(0)",
        tags: '["legacy"]',
        createdAt: now,
      })
      .run();
    cp.db
      .insert(artifacts)
      .values({
        id: "art-1",
        title: "Report",
        fileName: "report.md",
        sourcePath: "/workspace/report.md",
        storagePath: "art-1/report.md",
        kind: "document",
        mimeType: "text/markdown",
        size: 12,
        createdAt: now,
      })
      .run();

    const exported = await cp.dataControls.buildExport(owner);
    expect(exported.schemaVersion).toBe(1);
    expect(exported.exportedAt).toBe("2026-04-02T10:00:00.000Z");
    expect(exported.feed).toHaveLength(1);
    expect(exported.feed[0]?.url).toBeNull();
    expect(exported.feed[0]?.tags).toEqual(["legacy"]);
    expect(exported.artifacts).toHaveLength(1);

    const sideThread = cp.chat.createSideThread("Disposable side chat");
    const events: RealtimeServerEvent[] = [];
    vi.spyOn(cp.realtime, "broadcast").mockImplementation((event) => {
      events.push(event);
    });
    vi.spyOn(cp.chat, "listActiveRunSummaries").mockReturnValue([
      {
        runId: "run-active",
        threadId: sideThread.id,
        status: "running",
        statusPhrase: null,
        createdAt: "2026-04-02T10:00:00.000Z",
      },
    ]);
    const cancelSpy = vi.spyOn(cp.chat, "cancelRun").mockImplementation(() => {
      throw new Error("Already terminal");
    });
    vi.spyOn(cp.artifacts, "delete").mockRejectedValue(
      new Error("Sandbox unavailable"),
    );
    vi.spyOn(cp.sandboxClient, "isConfigured").mockReturnValue(true);
    const resetWorkspaceSpy = vi
      .spyOn(cp.sandboxClient, "resetWorkspace")
      .mockResolvedValue({
        cleared: true,
        browserProfileCleared: true,
        artifactsPreserved: true,
      });

    const routines = cp.routines;
    const origReschedule = routines.rescheduleAll.bind(routines);
    let routinesCountAtReschedule = -1;
    const rescheduleSpy = vi
      .spyOn(routines, "rescheduleAll")
      .mockImplementation(() => {
        routinesCountAtReschedule = routines.list().length;
        return origReschedule();
      });

    const result = await cp.dataControls.resetAll();
    expect(result).toEqual({
      reset: true,
      resetAt: "2026-04-02T10:00:00.000Z",
      sandboxReset: true,
      preserved: { owner: true, masterKey: true },
    });
    expect(cancelSpy).toHaveBeenCalledWith("run-active");
    expect(resetWorkspaceSpy).toHaveBeenCalledWith({
      clearBrowserProfile: true,
    });
    expect(rescheduleSpy).toHaveBeenCalledTimes(1);
    expect(routinesCountAtReschedule).toBe(0);
    expect(cp.artifacts.list()).toEqual([]);
    expect(cp.chat.listThreads({ archived: "all" }).map((t) => t.id)).toEqual([
      MAIN_THREAD_ID,
    ]);
    expect(events).toContainEqual({
      type: "thread.deleted",
      threadId: sideThread.id,
    });
    expect(events).toContainEqual({
      type: "memory.updated",
      action: "deleted",
      memory: null,
      memoryId: null,
    });

    vi.spyOn(cp.sandboxClient, "resetWorkspace").mockRejectedValue(
      new Error("Reset RPC down"),
    );
    const secondReset = await cp.dataControls.resetAll();
    expect(secondReset.sandboxReset).toBe(false);
  });
});

describe("Ticket 03 v24 Cron parser & schedule decomposition", () => {
  it("re-exports CronExpressionError identically from cron-parser.ts and cron.ts", () => {
    expect(CronExpressionError).toBe(ParserCronExpressionError);
    const err = new CronExpressionError("boom");
    expect(err.name).toBe("CronExpressionError");
    expect(err.message).toBe("boom");
  });

  it("parses macros, named months/weekdays, Sunday 7->0, lists, and steps", () => {
    const daily = parseCron("@daily");
    expect([...daily.minutes]).toEqual([0]);
    expect([...daily.hours]).toEqual([0]);
    expect(daily.domWildcard).toBe(true);
    expect(daily.dowWildcard).toBe(true);

    expect([...parseCron("@yearly").months]).toEqual([1]);
    expect([...parseCron("@annually").months]).toEqual([1]);
    expect([...parseCron("@monthly").daysOfMonth]).toEqual([1]);
    expect([...parseCron("@weekly").daysOfWeek]).toEqual([0]);
    expect([...parseCron("@midnight").hours]).toEqual([0]);
    expect([...parseCron("@hourly").minutes]).toEqual([0]);

    const named = parseCron("*/15 10/20 1-5/2 jan-mar fri-7");
    expect([...named.minutes]).toEqual([0, 15, 30, 45]);
    expect([...named.hours]).toEqual([10]);
    expect([...named.daysOfMonth]).toEqual([1, 3, 5]);
    expect([...named.months]).toEqual([1, 2, 3]);
    expect([...named.daysOfWeek]).toEqual([5, 6, 0]);
    expect(named.domWildcard).toBe(false);
    expect(named.dowWildcard).toBe(false);

    expect(parseValue("sun", { min: 0, max: 7, names: { SUN: 0 } }, "day-of-week")).toBe(0);
    expect([...parseField("7", { min: 0, max: 7 }, "day-of-week").values]).toEqual([0]);
    expect([...parseField("1,15", { min: 1, max: 31 }, "day-of-month").values]).toEqual([1, 15]);
  });

  it("rejects malformed cron expressions and fields with CronExpressionError", () => {
    expect(() => parseCron("   ")).toThrow(CronExpressionError);
    expect(() => parseCron("0 9 * *")).toThrow(CronExpressionError);
    expect(() => parseCron("0 9 10-5 * *")).toThrow(CronExpressionError);
    expect(() => parseCron("60 9 * * *")).toThrow(CronExpressionError);
    expect(() => parseCron("*/0 9 * * *")).toThrow(CronExpressionError);
    expect(() => parseCron("*/abc 9 * * *")).toThrow(CronExpressionError);
    expect(() => parseCron("1,,2 9 * * *")).toThrow(CronExpressionError);
    expect(() => parseCron("1/2/3 9 * * *")).toThrow(CronExpressionError);
    expect(() => parseField("", { min: 0, max: 59 }, "minute")).toThrow(CronExpressionError);
    expect(() => parseField("1-2-3", { min: 0, max: 59 }, "minute")).toThrow(CronExpressionError);
    expect(() => parseValue("   ", { min: 0, max: 59 }, "minute")).toThrow(CronExpressionError);
    expect(() => parseValue("foo", { min: 0, max: 59 }, "minute")).toThrow(CronExpressionError);
  });

  it("evaluates Vixie OR semantics, timezones, DST, invalid dates, and describeCronExpression()", () => {
    // 2026-03-16 is a Monday; 2026-03-15 is Sunday the 15th.
    expect(
      nextCronOccurrence(
        "0 9 15 * 1",
        new Date("2026-03-14T12:00:00.000Z"),
        "UTC",
      )?.toISOString(),
    ).toBe("2026-03-15T09:00:00.000Z");
    expect(
      nextCronOccurrence(
        "0 9 15 * 1",
        new Date("2026-03-15T09:00:00.000Z"),
        "UTC",
      )?.toISOString(),
    ).toBe("2026-03-16T09:00:00.000Z");

    // DST spring-forward skips non-existent 02:30 local in America/New_York.
    expect(
      nextCronOccurrence(
        "30 2 * * *",
        new Date("2026-03-07T12:00:00.000Z"),
        "America/New_York",
      )?.toISOString(),
    ).toBe("2026-03-09T06:30:00.000Z");

    expect(() =>
      nextCronOccurrence("0 9 * * *", new Date("invalid"), "UTC"),
    ).toThrow(CronExpressionError);
    expect(() => validateCronExpression("0 9 * * *", "Mars/Olympus")).toThrow(
      CronExpressionError,
    );
    expect(() => validateCronExpression("0 0 30 2 *", "UTC")).toThrow(
      CronExpressionError,
    );

    expect(describeCronExpression(" 0 9 * * * ", "Asia/Shanghai")).toEqual({
      expression: "0 9 * * *",
      valid: true,
    });
    const invalid = describeCronExpression("0 0 30 2 *", "UTC");
    expect(invalid.valid).toBe(false);
    expect(invalid.expression).toBe("0 0 30 2 *");
    expect(invalid.error).toContain("never matches");
  });
});

function makeMessageRow(overrides: Partial<MessageRow>): MessageRow {
  return {
    id: 1,
    threadId: MAIN_THREAD_ID,
    role: "owner",
    content: "",
    status: "complete",
    runId: null,
    toolCallId: null,
    toolName: null,
    toolCalls: null,
    inputTokens: 0,
    outputTokens: 0,
    options: null,
    selectedOption: null,
    selectedOptionAt: null,
    replyToMessageId: null,
    command: null,
    createdAt: 1_767_225_600_000,
    updatedAt: 1_767_225_600_000,
    ...overrides,
  };
}

describe("Ticket 03 v24 ContextCompactor decomposition", () => {
  let handle: DatabaseHandle | null = null;

  afterEach(() => {
    handle?.close();
    handle = null;
  });

  it("formats transcripts and builds compaction prompts from snapshots", () => {
    const rows: MessageRow[] = [
      makeMessageRow({ id: 1, role: "owner", content: "  Plan trip  " }),
      makeMessageRow({ id: 2, role: "owner", content: "   " }),
      makeMessageRow({
        id: 3,
        role: "assistant",
        content: "Checking flights",
        toolCalls: JSON.stringify([
          { id: "tc-1", name: "search_flights", arguments: { to: "TYO" } },
        ]),
      }),
      makeMessageRow({
        id: 4,
        role: "tool",
        toolName: "search_flights",
        content: "2 flights found",
      }),
      makeMessageRow({
        id: 5,
        role: "tool",
        toolName: null,
        content: "anonymous output",
      }),
    ];

    expect(formatCompactionTranscript(rows)).toEqual([
      "Owner: Plan trip",
      "Assistant: Checking flights",
      'Assistant tool calls: search_flights({"to":"TYO"})',
      "Tool search_flights: 2 flights found",
      "Tool: anonymous output",
    ]);

    expect(
      buildCompactionPromptMessages({
        boundary: 0,
        summary: null,
        messages: [makeMessageRow({ id: 1, role: "owner", content: "   " })],
      }),
    ).toBeNull();

    const withoutSummary = buildCompactionPromptMessages({
      boundary: 0,
      summary: null,
      messages: [makeMessageRow({ id: 1, role: "owner", content: "Hello" })],
    });
    expect(withoutSummary).toHaveLength(2);
    expect(withoutSummary?.[0]?.role).toBe("system");
    expect(String(withoutSummary?.[1]?.content)).toContain(
      "Recent conversation:\nOwner: Hello",
    );
    expect(String(withoutSummary?.[1]?.content)).not.toContain(
      "Existing conversation summary:",
    );

    const withSummary = buildCompactionPromptMessages({
      boundary: 1,
      summary: "Prior facts",
      messages: [makeMessageRow({ id: 2, role: "owner", content: "Next" })],
    });
    expect(String(withSummary?.[1]?.content)).toContain(
      "Existing conversation summary:\nPrior facts",
    );
    expect(String(withSummary?.[1]?.content)).toContain(
      "Recent conversation:\nOwner: Next",
    );
  });

  it("builds conversation messages with summary, attachments, vision parts, and tool turns", async () => {
    const attachment: AttachmentDto = {
      id: "att-1",
      threadId: MAIN_THREAD_ID,
      messageId: 1,
      name: "photo.png",
      workspacePath: "/workspace/photo.png",
      mimeType: "image/png",
      size: 4,
      createdAt: "2026-04-01T00:00:00.000Z",
    };
    const attachmentsByMessageId = new Map<number, AttachmentDto[]>([
      [1, [attachment]],
    ]);
    const rows: MessageRow[] = [
      makeMessageRow({ id: 1, role: "owner", content: "Inspect this" }),
      makeMessageRow({ id: 2, role: "assistant", content: "" }),
      makeMessageRow({
        id: 3,
        role: "assistant",
        content: "",
        toolCalls: JSON.stringify([
          { id: "tc-9", name: "read_file", arguments: { path: "a.md" } },
        ]),
      }),
      makeMessageRow({
        id: 4,
        role: "tool",
        toolCallId: "tc-9",
        toolName: "read_file",
        content: "file contents",
      }),
    ];

    const built = await buildConversationMessages(
      { boundary: 0, summary: "Earlier context", messages: rows },
      {
        attachmentsByMessageId,
        readAttachmentBytes: async () => new Uint8Array([1, 2, 3, 4]),
      },
    );
    expect(built).toHaveLength(4);
    expect(built[0]).toEqual({
      role: "system",
      content: "Conversation summary of earlier context:\nEarlier context",
    });
    expect(built[1]?.role).toBe("user");
    expect(Array.isArray(built[1]?.content)).toBe(true);
    if (Array.isArray(built[1]?.content)) {
      expect(built[1].content[0]).toMatchObject({ type: "text" });
      expect(built[1].content[1]).toMatchObject({
        type: "image",
        mimeType: "image/png",
      });
    }
    expect(built[2]).toEqual({
      role: "assistant",
      content: "",
      toolCalls: [{ id: "tc-9", name: "read_file", arguments: { path: "a.md" } }],
    });
    expect(built[3]).toEqual({
      role: "tool",
      content: "file contents",
      toolCallId: "tc-9",
      toolName: "read_file",
    });

    const fallback = await buildConversationMessages(
      { boundary: 0, summary: null, messages: [rows[0]!] },
      {
        attachmentsByMessageId,
        readAttachmentBytes: async () => {
          throw new Error("unreadable");
        },
      },
    );
    expect(fallback).toHaveLength(1);
    expect(typeof fallback[0]?.content).toBe("string");
    expect(String(fallback[0]?.content)).toContain("Inspect this");
  });

  it("handles snapshot boundaries, clear/saveSummary, and compact guards in ContextCompactor", async () => {
    const now = 1_767_225_600_000;
    const clock = () => new Date(now);
    handle = openDatabase({ dbPath: ":memory:" });
    const vault = new Vault(handle.db, TEST_MASTER_KEY, { clock });
    const models = new ModelSettingsService(handle.db, vault, { clock });
    models.setProviderKey("anthropic", "sk-ant-ticket03");
    models.setRoute("reasoning", "anthropic", "claude-sonnet-4-5");
    const usage = new UsageService({
      db: handle.db,
      clock,
      defaultMaxSteps: 20,
    });
    const gateway = new ScriptedLlmGateway();
    let closed = false;
    let activeRun = false;

    handle.db
      .insert(threads)
      .values({
        id: MAIN_THREAD_ID,
        kind: "main",
        title: "Main Chat",
        pinned: true,
        titleManuallySet: false,
        archived: false,
        lastReadAt: now,
        createdAt: now,
        updatedAt: now,
      })
      .run();

    const insertMsg = (
      role: "owner" | "assistant",
      content: string,
      command: string | null = null,
    ) =>
      Number(
        handle!.db
          .insert(messages)
          .values({
            threadId: MAIN_THREAD_ID,
            role,
            content,
            status: "complete",
            command,
            inputTokens: 0,
            outputTokens: 0,
            createdAt: now,
            updatedAt: now,
          })
          .run().lastInsertRowid,
      );

    const m1 = insertMsg("owner", "First");
    insertMsg("assistant", "/clear", "clear");
    const m2 = insertMsg("owner", "Second");

    const compactor = new ContextCompactor({
      db: handle.db,
      clock,
      models,
      gateway,
      usage,
      isClosed: () => closed,
      hasActiveRun: () => activeRun,
    });

    expect(compactor.snapshot(MAIN_THREAD_ID).messages.map((m) => m.id)).toEqual([
      m1,
      m2,
    ]);

    compactor.clear(MAIN_THREAD_ID, m1, now);
    expect(compactor.snapshot(MAIN_THREAD_ID).messages.map((m) => m.id)).toEqual([
      m2,
    ]);

    activeRun = true;
    expect(await compactor.compact(MAIN_THREAD_ID)).toEqual({
      content: "当前有任务正在运行，无法压缩上下文，请稍后再试。",
    });
    activeRun = false;

    gateway.enqueue(
      streamText(["Summary", " ready"], {
        usage: { inputTokens: 11, outputTokens: 7 },
      }),
    );
    const compacted = await compactor.compact(MAIN_THREAD_ID);
    expect(compacted).toEqual({
      content: "对话上下文已压缩。",
      summary: "Summary ready",
    });
    expect(handle.db.select().from(usageRecords).all()).toHaveLength(1);

    compactor.saveSummary(MAIN_THREAD_ID, m2, "Summary ready", now + 10);
    expect(compactor.snapshot(MAIN_THREAD_ID)).toEqual({
      boundary: m2,
      summary: "Summary ready",
      messages: [],
    });
    expect(await compactor.compact(MAIN_THREAD_ID)).toEqual({
      content: "当前没有可压缩的对话上下文。",
    });

    const m3 = insertMsg("owner", "Third");
    gateway.enqueue(streamText(["   "]));
    expect(await compactor.compact(MAIN_THREAD_ID)).toEqual({
      content: "对话上下文压缩失败：模型未返回摘要。",
    });

    gateway.enqueue(async function* () {
      closed = true;
      yield { type: "text-delta", text: "partial" };
    });
    expect(await compactor.compact(MAIN_THREAD_ID)).toEqual({
      content: "无法压缩对话上下文：控制面正在关闭。",
    });
    closed = false;

    gateway.enqueue(
      streamText(["Done"], {
        onFinish: () => {
          activeRun = true;
        },
      }),
    );
    expect(await compactor.compact(MAIN_THREAD_ID)).toEqual({
      content: "当前有任务正在运行，无法压缩上下文，请稍后再试。",
    });
    activeRun = false;

    const conversation = await compactor.buildConversation(MAIN_THREAD_ID);
    expect(conversation).toEqual([
      {
        role: "system",
        content: "Conversation summary of earlier context:\nSummary ready",
      },
      { role: "user", content: "Third" },
    ]);
    expect(m3).toBeGreaterThan(m2);

    vi.spyOn(models, "resolveRoute").mockImplementation(() => {
      throw new Error("no reasoning route");
    });
    expect(await compactor.compact(MAIN_THREAD_ID)).toEqual({
      content: "无法压缩对话上下文：no reasoning route",
    });
  });
});

describe("Ticket 03 v24 McpToolBridge decomposition", () => {
  let handle: DatabaseHandle | null = null;

  afterEach(() => {
    handle?.close();
    handle = null;
  });

  it("re-exports describeMcpError identically and shapes tool metadata and names", () => {
    expect(describeMcpError).toBe(helperDescribeMcpError);
    expect(
      describeMcpError(new McpTransportError("TIMEOUT", "Request timed out")),
    ).toBe("TIMEOUT: Request timed out");
    expect(describeMcpError(new Error("boom"))).toBe("boom");
    expect(describeMcpError(42)).toBe("42");

    expect(normalizeDiscoveredMcpTool({ name: "   " })).toBeNull();
    expect(
      normalizeDiscoveredMcpTool({
        name: " read_item ",
        description: "Reads item",
        annotations: { readOnlyHint: true },
        inputSchema: { type: "object", properties: { id: { type: "string" } } },
      }),
    ).toEqual({
      name: "read_item",
      annotations: { readOnlyHint: true },
      readOnly: true,
      defaultEffect: "allow",
      inputSchema: { type: "object", properties: { id: { type: "string" } } },
      description: "Reads item",
    });
    expect(
      normalizeDiscoveredMcpTool({
        name: "write_item",
        readOnlyHint: true,
        description: 123 as unknown as string,
      }),
    ).toEqual({
      name: "write_item",
      annotations: null,
      readOnly: true,
      defaultEffect: "allow",
      inputSchema: { type: "object", properties: {} },
      description: null,
    });
    expect(normalizeDiscoveredMcpTool({ name: "delete_item" })).toMatchObject({
      readOnly: false,
      defaultEffect: "ask",
      description: null,
    });

    const server = { id: "abcdef123456", name: "My Docs!" };
    expect(
      generateAgentToolName(
        server,
        "fetch",
        { agentToolName: "existing_name" },
        () => false,
      ),
    ).toBe("existing_name");

    const taken = new Set([
      "mcp_my_docs_fetch",
      "mcp_my_docs_fetch_abcdef",
      "mcp_my_docs_fetch_abcdef_1",
    ]);
    expect(
      generateAgentToolName(server, "fetch", undefined, (name) =>
        taken.has(name),
      ),
    ).toBe("mcp_my_docs_fetch_abcdef_2");

    const rows = [
      {
        id: "t-1",
        serverId: server.id,
        name: "fetch",
        agentToolName: "mcp_my_docs_fetch",
        description: null,
        inputSchema: "{}",
        annotations: null,
        readOnly: true,
        defaultEffect: "allow",
        policyId: null,
        discoveredAt: 0,
        updatedAt: 0,
      },
    ];
    expect(findMcpToolRow(rows, "t-1")?.id).toBe("t-1");
    expect(findMcpToolRow(rows, "fetch")?.id).toBe("t-1");
    expect(findMcpToolRow(rows, "mcp_my_docs_fetch")?.id).toBe("t-1");
    expect(findMcpToolRow(rows, "missing")).toBeNull();
  });

  it("syncs discovered tools, preserves customized policies, updates/recreates policies, and unregisters cleanly", () => {
    const now = 1_767_225_600_000;
    const clock = () => new Date(now);
    handle = openDatabase({ dbPath: ":memory:" });
    const sentinel = new SentinelService(handle.db, { clock });
    const tools = new AgentToolRegistry();
    const serverRow = {
      id: "srv-123456",
      name: "Docs",
      transport: "streamable_http",
      url: "https://mcp.example/v1",
      command: null,
      args: "[]",
      headerNames: "[]",
      envNames: "[]",
      enabled: true,
      status: "connected",
      lastError: null,
      serverName: "docs",
      serverVersion: "1.0.0",
      protocolVersion: "2025-03-26",
      restartCount: 0,
      createdAt: now,
      updatedAt: now,
    };
    handle.db.insert(connectorMcpServers).values(serverRow).run();

    const bridge = new McpToolBridge({
      db: handle.db,
      sentinel,
      tools,
      clock,
      callTool: async () => ({ content: [{ type: "text", text: "ok" }] }),
    });

    bridge.syncDiscoveredTools(
      serverRow,
      [
        { name: "   " },
        {
          name: "read_doc",
          description: "Read doc",
          annotations: { readOnlyHint: true },
        },
        { name: "read_doc", description: "Duplicate ignored" },
        { name: "write_doc", description: "Write doc" },
        { name: "temp_tool", description: "Will disappear" },
      ],
      true,
    );

    const syncedRows = handle.db.select().from(connectorMcpTools).all();
    expect(syncedRows.map((row) => row.name).sort()).toEqual([
      "read_doc",
      "temp_tool",
      "write_doc",
    ]);
    expect(tools.get("mcp_docs_read_doc")).toBeDefined();
    expect(tools.get("mcp_docs_write_doc")).toBeDefined();

    const readRow = syncedRows.find((r) => r.name === "read_doc")!;
    const writeRow = syncedRows.find((r) => r.name === "write_doc")!;
    const tempRow = syncedRows.find((r) => r.name === "temp_tool")!;
    expect(sentinel.policies.get(readRow.policyId!)?.effect).toBe("allow");
    expect(sentinel.policies.get(writeRow.policyId!)?.effect).toBe("ask");

    // Owner customizes write_doc to allow; read_doc stays at default allow.
    const updatedId = bridge.setToolPolicy(serverRow.id, "write_doc", "allow");
    expect(updatedId).toBe(writeRow.id);
    expect(sentinel.policies.get(writeRow.policyId!)?.effect).toBe("allow");

    // Delete read_doc's policy to verify setToolPolicy recreates it.
    sentinel.policies.delete(readRow.policyId!);
    bridge.setToolPolicy(serverRow.id, readRow.agentToolName, "deny");
    const refreshedRead = handle.db.select().from(connectorMcpTools).all().find((r) => r.id === readRow.id)!;
    expect(refreshedRead.policyId).not.toBe(readRow.policyId);
    expect(sentinel.policies.get(refreshedRead.policyId!)?.effect).toBe("deny");

    expect(() =>
      bridge.setToolPolicy(serverRow.id, "unknown_tool", "allow"),
    ).toThrow(AppError);

    // Re-sync with renamed server: read_doc keeps Owner-set deny; write_doc keeps Owner-set allow; temp_tool removed.
    const renamed = { ...serverRow, name: "Docs V2" };
    bridge.syncDiscoveredTools(
      renamed,
      [
        { name: "read_doc", description: "Read doc v2", annotations: { readOnlyHint: false } },
        { name: "write_doc", description: "Write doc v2", annotations: { readOnlyHint: false } },
      ],
      true,
    );
    expect(sentinel.policies.get(refreshedRead.policyId!)?.effect).toBe("deny");
    expect(sentinel.policies.get(refreshedRead.policyId!)?.name).toBe(
      "MCP Docs V2: read_doc",
    );
    expect(sentinel.policies.get(writeRow.policyId!)?.effect).toBe("allow");
    expect(sentinel.policies.get(tempRow.policyId!)).toBeNull();
    expect(tools.get(tempRow.agentToolName)).toBeUndefined();

    // A tool whose policy still matches its previous default effect updates when metadata changes.
    bridge.syncDiscoveredTools(
      renamed,
      [
        { name: "read_doc", description: "Read doc v2", annotations: { readOnlyHint: false } },
        { name: "write_doc", description: "Write doc v2", annotations: { readOnlyHint: false } },
        { name: "dynamic_tool", description: "Starts read-only", annotations: { readOnlyHint: true } },
      ],
      true,
    );
    const dynamicRow = handle.db.select().from(connectorMcpTools).all().find((r) => r.name === "dynamic_tool")!;
    expect(sentinel.policies.get(dynamicRow.policyId!)?.effect).toBe("allow");
    const renamedV3 = { ...renamed, name: "Docs V3" };
    bridge.syncDiscoveredTools(
      renamedV3,
      [
        { name: "read_doc", description: "Read doc v2", annotations: { readOnlyHint: false } },
        { name: "write_doc", description: "Write doc v2", annotations: { readOnlyHint: false } },
        { name: "dynamic_tool", description: "Now mutates", annotations: { readOnlyHint: false } },
      ],
      true,
    );
    expect(sentinel.policies.get(dynamicRow.policyId!)?.effect).toBe("ask");
    expect(sentinel.policies.get(dynamicRow.policyId!)?.name).toBe(
      "MCP Docs V3: dynamic_tool",
    );

    // Verify cold-cache unregisterServerTools falls back to DB rows.
    const coldBridge = new McpToolBridge({
      db: handle.db,
      sentinel,
      tools,
      clock,
      callTool: async () => ({ content: [{ type: "text", text: "ok" }] }),
    });
    coldBridge.unregisterServerTools(serverRow.id);
    expect(tools.get(readRow.agentToolName)).toBeUndefined();
    expect(tools.get(writeRow.agentToolName)).toBeUndefined();
  });
});
