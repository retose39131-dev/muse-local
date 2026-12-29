import { existsSync, readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it, vi } from "vitest";
import { DEFAULT_SIDE_THREAD_TITLE, MAIN_THREAD_ID } from "@muse/shared";
import { openDatabase } from "../src/db/client.js";
import { messageReactions, messages, threads } from "../src/db/schema.js";
import type { RealtimeHub } from "../src/realtime/hub.js";
import {
  countThreadOwnerMessages,
  countUnreadAssistantMessages,
  findLatestOwnerQuery,
  findThreadMessageRow,
  getReplyPreview,
  listDisplayThreadMessageRows,
  listMessageReactions,
  listThreadMessageRows,
  matchesThreadQuery,
  requireThreadMessageRow,
  serializeThreadMessage,
} from "../src/chat/thread-message-queries.js";
import { ThreadMessageStore } from "../src/chat/thread-message-store.js";
import {
  buildModelStepDetail as reexportedBuildModelStepDetail,
  clampStoredOutput as reexportedClampStoredOutput,
  createAbortError,
  nextWithAbort,
  normalizeArguments as reexportedNormalizeArguments,
  parseModelStepDetail as reexportedParseModelStepDetail,
  parseToolCalls as reexportedParseToolCalls,
  replySnippet,
  resolveRunKind,
  serializeToolResult as reexportedSerializeToolResult,
  toMessageDto,
  toStepDto,
  toSubagentDto,
  toThreadDto,
  toolStepDetail as reexportedToolStepDetail,
  type MessageRow,
  type RunStepRow,
  type SubagentRow,
  type ThreadRow,
} from "../src/chat/run-model.js";
import {
  buildModelStepDetail,
  clampStoredOutput,
  normalizeArguments,
  parseModelStepDetail,
  parseToolCalls,
  serializeToolResult,
  toolStepDetail,
} from "../src/chat/run-step-detail.js";
import { MAX_TOOL_OUTPUT_CHARS } from "../src/sandbox/tools.js";

describe("Ticket 04 v17 run-step-detail and run-model decomposition", () => {
  it("re-exports every step-detail helper from run-model with identical references", () => {
    expect(reexportedNormalizeArguments).toBe(normalizeArguments);
    expect(reexportedParseToolCalls).toBe(parseToolCalls);
    expect(reexportedSerializeToolResult).toBe(serializeToolResult);
    expect(reexportedClampStoredOutput).toBe(clampStoredOutput);
    expect(reexportedToolStepDetail).toBe(toolStepDetail);
    expect(reexportedBuildModelStepDetail).toBe(buildModelStepDetail);
    expect(reexportedParseModelStepDetail).toBe(parseModelStepDetail);
  });

  it("normalizes arguments and parses tool calls defensively", () => {
    expect(normalizeArguments({ a: 1 })).toEqual({ a: 1 });
    expect(normalizeArguments(["not-object"])).toEqual({});
    expect(normalizeArguments(null)).toEqual({});
    expect(normalizeArguments("text")).toEqual({});

    expect(parseToolCalls(null)).toEqual([]);
    expect(parseToolCalls("{broken")).toEqual([]);
    expect(parseToolCalls(JSON.stringify({ id: "1", name: "x" }))).toEqual([]);
    expect(
      parseToolCalls(
        JSON.stringify([
          null,
          { id: 1, name: "bad-id" },
          { id: "c1", name: "web_search", arguments: { q: "muse" } },
          { id: "c2", name: "memory_list", arguments: ["bad"] },
        ]),
      ),
    ).toEqual([
      { id: "c1", name: "web_search", arguments: { q: "muse" } },
      { id: "c2", name: "memory_list", arguments: {} },
    ]);
  });

  it("serializes tool results with truncation and circular fallback, and clamps stored output", () => {
    expect(serializeToolResult("plain")).toBe("plain");
    expect(serializeToolResult({ ok: true })).toBe('{"ok":true}');
    expect(serializeToolResult(undefined)).toBe("null");

    const huge = "x".repeat(20_050);
    const serializedHuge = serializeToolResult(huge);
    expect(serializedHuge.length).toBe(20_000 + "…[truncated]".length);
    expect(serializedHuge.endsWith("…[truncated]")).toBe(true);

    const circular: Record<string, unknown> = {};
    circular.self = circular;
    expect(serializeToolResult(circular)).toBe("[object Object]");

    expect(clampStoredOutput("")).toBeNull();
    expect(clampStoredOutput("short")).toBe("short");
    const overOutput = "y".repeat(MAX_TOOL_OUTPUT_CHARS + 10);
    expect(clampStoredOutput(overOutput)).toBe(
      `${"y".repeat(MAX_TOOL_OUTPUT_CHARS)}\n…[output truncated for storage]`,
    );
  });

  it("formats toolStepDetail using describeStep when non-empty and falls back on blank or throw", () => {
    expect(
      toolStepDetail(
        "shell_exec",
        { command: "ls -la" },
        { describeStep: () => "List workspace files" },
      ),
    ).toBe("List workspace files");

    const blankFallback = toolStepDetail(
      "shell_exec",
      { command: "pwd" },
      { describeStep: () => "   " },
    );
    expect(blankFallback.startsWith("shell_exec ")).toBe(true);
    expect(blankFallback).toContain("pwd");

    const throwFallback = toolStepDetail(
      "shell_exec",
      { command: "whoami" },
      {
        describeStep: () => {
          throw new Error("boom");
        },
      },
    );
    expect(throwFallback.startsWith("shell_exec ")).toBe(true);
    expect(throwFallback).toContain("whoami");
  });

  it("roundtrips model step detail and sanitizes malformed payloads", () => {
    const raw = buildModelStepDetail("  Inspect state  ", "Answer ready", [
      { id: "c1", name: "memory_search", arguments: { query: "TDD" } },
    ]);
    const parsed = parseModelStepDetail(raw);
    expect(parsed).toMatchObject({
      reasoning: "Inspect state",
      textPreview: "Answer ready",
      hasVisibleContent: true,
    });
    expect(parsed?.toolCalls).toHaveLength(1);
    expect(parsed?.toolCalls[0]?.name).toBe("memory_search");
    expect(parsed?.toolCalls[0]?.argumentsSummary).toContain("TDD");

    const emptyDetail = parseModelStepDetail(
      buildModelStepDetail("   ", "   ", []),
    );
    expect(emptyDetail).toEqual({
      reasoning: null,
      textPreview: null,
      toolCalls: [],
      hasVisibleContent: false,
    });

    expect(parseModelStepDetail(null)).toBeNull();
    expect(parseModelStepDetail(undefined)).toBeNull();
    expect(parseModelStepDetail("{invalid")).toBeNull();
    expect(parseModelStepDetail("[]")).toBeNull();
    expect(
      parseModelStepDetail(
        JSON.stringify({
          reasoning: "   ",
          textPreview: "",
          toolCalls: [
            null,
            [],
            { name: 123 },
            { name: "tool_a", argumentsSummary: 99 },
            { name: "tool_b", argumentsSummary: "ok" },
          ],
          hasVisibleContent: 1,
        }),
      ),
    ).toEqual({
      reasoning: null,
      textPreview: null,
      toolCalls: [
        { name: "tool_a", argumentsSummary: "" },
        { name: "tool_b", argumentsSummary: "ok" },
      ],
      hasVisibleContent: false,
    });
  });

  it("preserves run-model DTO mappers and abortable stream helpers", async () => {
    expect(resolveRunKind("heartbeat", null)).toBe("heartbeat");
    expect(resolveRunKind("chat", "routine-1")).toBe("routine");
    expect(resolveRunKind("unknown", null)).toBe("chat");

    const t0 = Date.UTC(2026, 11, 29, 0, 0, 0);
    const threadRow = {
      id: "side-1",
      kind: "side",
      title: "Architecture",
      pinned: true,
      titleManuallySet: true,
      archived: false,
      lastReadAt: t0,
      createdAt: t0,
      updatedAt: t0 + 1_000,
    } as ThreadRow;
    expect(toThreadDto(threadRow, 3)).toEqual({
      id: "side-1",
      kind: "side",
      title: "Architecture",
      pinned: true,
      titleManuallySet: true,
      archived: false,
      lastReadAt: "2026-12-29T00:00:00.000Z",
      unreadCount: 3,
      createdAt: "2026-12-29T00:00:00.000Z",
      updatedAt: "2026-12-29T00:00:01.000Z",
    });

    const longContent = `  hello   world  ${"a".repeat(200)}`;
    const snippet = replySnippet(longContent);
    expect(snippet.length).toBe(160);
    expect(snippet.endsWith("…")).toBe(true);

    const msgRow = {
      id: 7,
      threadId: "side-1",
      role: "assistant",
      content: "Done",
      status: "streaming",
      runId: "run-1",
      inputTokens: 10,
      outputTokens: 20,
      options: null,
      selectedOption: null,
      selectedOptionAt: t0,
      replyToMessageId: null,
      createdAt: t0,
      updatedAt: t0,
    } as MessageRow;
    expect(toMessageDto(msgRow)).toMatchObject({
      id: 7,
      role: "assistant",
      status: "streaming",
      selectedOptionAt: "2026-12-29T00:00:00.000Z",
      options: [],
      reactions: [],
      attachments: [],
    });

    const stepRow = {
      id: 1,
      runId: "run-1",
      stepIndex: 2,
      kind: "tool",
      status: "completed",
      provider: null,
      model: null,
      toolName: "shell_exec",
      inputTokens: null,
      outputTokens: null,
      detail: "ls",
      output: "ok",
      error: null,
      subagentIndex: null,
      subagentLabel: null,
      iconKind: "",
      startedAt: t0,
      completedAt: t0 + 250,
    } as RunStepRow;
    expect(toStepDto(stepRow)).toMatchObject({
      kind: "tool",
      durationMs: 250,
      startedAt: "2026-12-29T00:00:00.000Z",
      completedAt: "2026-12-29T00:00:00.250Z",
    });

    const subagentRow = {
      subagentIndex: 3,
      label: "Research",
      task: "Read files",
      status: "weird",
      statusPhrase: null,
      summary: "Done",
      inputTokens: 5,
      outputTokens: 6,
      startedAt: t0,
      completedAt: null,
    } as SubagentRow;
    expect(toSubagentDto(subagentRow)).toMatchObject({
      index: 3,
      number: "03",
      status: "running",
      completedAt: null,
    });

    expect(createAbortError().name).toBe("AbortError");

    const alreadyAborted = new AbortController();
    alreadyAborted.abort();
    await expect(
      nextWithAbort({ next: vi.fn() }, alreadyAborted.signal),
    ).rejects.toMatchObject({ name: "AbortError" });

    const okResult = await nextWithAbort(
      { next: async () => ({ value: 42, done: false }) },
      new AbortController().signal,
    );
    expect(okResult).toEqual({ value: 42, done: false });

    const abortInFlight = new AbortController();
    const pendingPromise = nextWithAbort(
      { next: () => new Promise(() => {}) },
      abortInFlight.signal,
    );
    abortInFlight.abort();
    await expect(pendingPromise).rejects.toMatchObject({ name: "AbortError" });

    await expect(
      nextWithAbort(
        { next: async () => Promise.reject(new Error("stream boom")) },
        new AbortController().signal,
      ),
    ).rejects.toThrow("stream boom");
  });
});

describe("Ticket 04 v17 thread-message-queries and ThreadMessageStore decomposition", () => {
  it("executes all read/query/projection helpers accurately against SQLite", () => {
    const handle = openDatabase({ dbPath: ":memory:" });
    try {
      const t0 = Date.UTC(2026, 11, 29, 0, 0, 0);
      handle.db
        .insert(threads)
        .values([
          {
            id: MAIN_THREAD_ID,
            kind: "main",
            title: "Main Chat",
            pinned: false,
            titleManuallySet: false,
            archived: false,
            lastReadAt: t0 + 1_000,
            createdAt: t0,
            updatedAt: t0,
          },
          {
            id: "side-other",
            kind: "side",
            title: "Other Topic",
            pinned: false,
            titleManuallySet: true,
            archived: false,
            lastReadAt: null,
            createdAt: t0,
            updatedAt: t0,
          },
        ])
        .run();

      const ownerMsg = handle.db
        .insert(messages)
        .values({
          threadId: MAIN_THREAD_ID,
          role: "owner",
          content: "  Quarterly   roadmap  summary  ",
          status: "complete",
          createdAt: t0 + 500,
          updatedAt: t0 + 500,
        })
        .returning()
        .get();
      const commandMsg = handle.db
        .insert(messages)
        .values({
          threadId: MAIN_THREAD_ID,
          role: "owner",
          command: "compact",
          content: "/compact",
          status: "complete",
          createdAt: t0 + 600,
          updatedAt: t0 + 600,
        })
        .returning()
        .get();
      const otherThreadMsg = handle.db
        .insert(messages)
        .values({
          threadId: "side-other",
          role: "owner",
          content: "Cross thread secret",
          status: "complete",
          createdAt: t0 + 700,
          updatedAt: t0 + 700,
        })
        .returning()
        .get();
      const emptyCompleteAssistant = handle.db
        .insert(messages)
        .values({
          threadId: MAIN_THREAD_ID,
          role: "assistant",
          content: "",
          options: "[]",
          status: "complete",
          createdAt: t0 + 2_000,
          updatedAt: t0 + 2_000,
        })
        .returning()
        .get();
      const streamingEmptyAssistant = handle.db
        .insert(messages)
        .values({
          threadId: MAIN_THREAD_ID,
          role: "assistant",
          content: "",
          status: "streaming",
          createdAt: t0 + 2_100,
          updatedAt: t0 + 2_100,
        })
        .returning()
        .get();
      const options = [{ label: "Ship it", sendText: "Ship it" }];
      const optionAssistant = handle.db
        .insert(messages)
        .values({
          threadId: MAIN_THREAD_ID,
          role: "assistant",
          content: "",
          options: JSON.stringify(options),
          replyToMessageId: ownerMsg.id,
          status: "complete",
          createdAt: t0 + 2_200,
          updatedAt: t0 + 2_200,
        })
        .returning()
        .get();
      const crossReplyAssistant = handle.db
        .insert(messages)
        .values({
          threadId: MAIN_THREAD_ID,
          role: "assistant",
          content: "Visible unread reply",
          replyToMessageId: otherThreadMsg.id,
          status: "complete",
          createdAt: t0 + 2_300,
          updatedAt: t0 + 2_300,
        })
        .returning()
        .get();
      const oldAssistant = handle.db
        .insert(messages)
        .values({
          threadId: MAIN_THREAD_ID,
          role: "assistant",
          content: "Already read",
          status: "complete",
          createdAt: t0 + 900,
          updatedAt: t0 + 900,
        })
        .returning()
        .get();

      handle.db
        .insert(messageReactions)
        .values([
          { messageId: optionAssistant.id, emoji: "🔥", createdAt: t0 + 2_000 },
          { messageId: optionAssistant.id, emoji: "👏", createdAt: t0 + 1_000 },
          { messageId: optionAssistant.id, emoji: "🎉", createdAt: t0 + 1_000 },
        ])
        .run();

      expect(listMessageReactions(handle.db, optionAssistant.id)).toEqual([
        { emoji: "🎉", createdAt: "2026-12-29T00:00:01.000Z" },
        { emoji: "👏", createdAt: "2026-12-29T00:00:01.000Z" },
        { emoji: "🔥", createdAt: "2026-12-29T00:00:02.000Z" },
      ]);
      expect(getReplyPreview(handle.db, ownerMsg)).toBeNull();
      expect(getReplyPreview(handle.db, crossReplyAssistant)).toBeNull();
      expect(getReplyPreview(handle.db, optionAssistant)).toEqual({
        id: ownerMsg.id,
        role: "owner",
        content: "Quarterly roadmap summary",
      });

      const serialized = serializeThreadMessage(handle.db, optionAssistant);
      expect(serialized).toMatchObject({
        id: optionAssistant.id,
        options,
        replyTo: {
          id: ownerMsg.id,
          role: "owner",
          content: "Quarterly roadmap summary",
        },
        reactions: [
          { emoji: "🎉", createdAt: "2026-12-29T00:00:01.000Z" },
          { emoji: "👏", createdAt: "2026-12-29T00:00:01.000Z" },
          { emoji: "🔥", createdAt: "2026-12-29T00:00:02.000Z" },
        ],
      });

      const mainRow = handle.db
        .select()
        .from(threads)
        .all()
        .find((row) => row.id === MAIN_THREAD_ID)!;
      // Counts optionAssistant + crossReplyAssistant (after lastReadAt and non-empty or has options); excludes streaming empty (content == '') and oldAssistant
      expect(countUnreadAssistantMessages(handle.db, mainRow)).toBe(2);

      expect(findThreadMessageRow(handle.db, MAIN_THREAD_ID, otherThreadMsg.id)).toBeUndefined();
      expect(() =>
        requireThreadMessageRow(handle.db, MAIN_THREAD_ID, otherThreadMsg.id),
      ).toThrow(/was not found in this Thread/);
      expect(requireThreadMessageRow(handle.db, MAIN_THREAD_ID, commandMsg.id).id).toBe(
        commandMsg.id,
      );

      expect(matchesThreadQuery(handle.db, mainRow, "  ")).toBe(true);
      expect(matchesThreadQuery(handle.db, mainRow, "main chat")).toBe(true);
      expect(matchesThreadQuery(handle.db, mainRow, "ROADMAP")).toBe(true);
      expect(matchesThreadQuery(handle.db, mainRow, "cross thread secret")).toBe(false);

      expect(listThreadMessageRows(handle.db, MAIN_THREAD_ID).map((r) => r.id)).toEqual([
        ownerMsg.id,
        commandMsg.id,
        emptyCompleteAssistant.id,
        streamingEmptyAssistant.id,
        optionAssistant.id,
        crossReplyAssistant.id,
        oldAssistant.id,
      ]);
      expect(
        listDisplayThreadMessageRows(handle.db, MAIN_THREAD_ID).map((r) => r.id),
      ).toEqual([
        ownerMsg.id,
        commandMsg.id,
        streamingEmptyAssistant.id,
        optionAssistant.id,
        crossReplyAssistant.id,
        oldAssistant.id,
      ]);

      expect(countThreadOwnerMessages(handle.db, MAIN_THREAD_ID)).toBe(2);
      expect(findLatestOwnerQuery(handle.db, MAIN_THREAD_ID)).toBe(
        "  Quarterly   roadmap  summary  ",
      );
      expect(findLatestOwnerQuery(handle.db, "missing")).toBe("");
    } finally {
      handle.close();
    }
  });

  it("handles ThreadMessageStore mutations, validations, broadcasts, and provisional titles", () => {
    const handle = openDatabase({ dbPath: ":memory:" });
    try {
      let current = Date.UTC(2026, 11, 29, 1, 0, 0);
      const clock = () => new Date(current);
      const events: Array<Record<string, unknown>> = [];
      const realtime = {
        broadcast: (event: Record<string, unknown>) => {
          events.push(event);
        },
      } as unknown as RealtimeHub;

      handle.db
        .insert(threads)
        .values([
          {
            id: MAIN_THREAD_ID,
            kind: "main",
            title: "Main Chat",
            pinned: false,
            titleManuallySet: false,
            archived: false,
            createdAt: current,
            updatedAt: current,
          },
          {
            id: "side-auto",
            kind: "side",
            title: DEFAULT_SIDE_THREAD_TITLE,
            pinned: false,
            titleManuallySet: false,
            archived: false,
            createdAt: current,
            updatedAt: current,
          },
        ])
        .run();

      const store = new ThreadMessageStore({
        db: handle.db,
        clock,
        realtime,
      });

      expect(() =>
        store.appendMessageToThread({
          threadId: "missing",
          content: "hi",
          role: "owner",
        }),
      ).toThrow(/was not found/);
      expect(() =>
        store.appendMessageToThread({
          threadId: MAIN_THREAD_ID,
          content: "   ",
          role: "owner",
        }),
      ).toThrow(/Message cannot be empty/);

      current += 1_000;
      const appended = store.appendMessageToThread({
        threadId: MAIN_THREAD_ID,
        content: "  Hello Muse  ",
        role: "owner",
      });
      expect(appended.message.content).toBe("Hello Muse");
      expect(events.map((e) => e.type)).toEqual([
        "thread.message.created",
        "thread.updated",
      ]);

      const streamingRow = handle.db
        .insert(messages)
        .values({
          threadId: MAIN_THREAD_ID,
          role: "assistant",
          content: "working",
          status: "streaming",
          createdAt: current,
          updatedAt: current,
        })
        .returning()
        .get();
      expect(() => store.deleteMessage(MAIN_THREAD_ID, streamingRow.id)).toThrow(
        /streaming message cannot be deleted/,
      );

      const replyChild = handle.db
        .insert(messages)
        .values({
          threadId: MAIN_THREAD_ID,
          role: "assistant",
          content: "Reply to Hello Muse",
          replyToMessageId: appended.message.id,
          options: JSON.stringify([{ label: "Yes", sendText: "Yes" }]),
          status: "complete",
          createdAt: current,
          updatedAt: current,
        })
        .returning()
        .get();

      const afterReact = store.addMessageReaction(MAIN_THREAD_ID, replyChild.id, "  👍 ");
      expect(afterReact.reactions).toHaveLength(1);
      store.addMessageReaction(MAIN_THREAD_ID, replyChild.id, "👍");
      expect(store.serializeMessage(replyChild).reactions).toHaveLength(1);

      const firstSelect = store.selectMessageOption(MAIN_THREAD_ID, replyChild.id, " Yes ");
      expect(firstSelect.selected).toBe(true);
      const secondSelect = store.selectMessageOption(MAIN_THREAD_ID, replyChild.id, "Yes");
      expect(secondSelect.selected).toBe(false);

      store.deleteMessage(MAIN_THREAD_ID, appended.message.id);
      expect(store.getMessageRow(MAIN_THREAD_ID, appended.message.id)).toBeUndefined();
      expect(store.getMessageRow(MAIN_THREAD_ID, replyChild.id)?.replyToMessageId).toBeNull();
      expect(events.some((e) => e.type === "thread.message.deleted")).toBe(true);

      const sideRow = handle.db
        .select()
        .from(threads)
        .all()
        .find((row) => row.id === "side-auto")!;
      expect(store.applyProvisionalSideTitle(sideRow, "整理季度规划")).toBe(
        "整理季度规划",
      );
      const updatedSide = handle.db
        .select()
        .from(threads)
        .all()
        .find((row) => row.id === "side-auto")!;
      expect(updatedSide.title).toBe("整理季度规划");
      expect(store.applyProvisionalSideTitle(updatedSide, "覆盖标题")).toBeNull();
    } finally {
      handle.close();
    }
  });
});

describe("Ticket 04 v17 control-plane chat import graph", () => {
  it("keeps extracted chat modules wired without circular ESM imports", () => {
    const repoRoot = fileURLToPath(new URL("../../..", import.meta.url));
    const srcRoot = fileURLToPath(new URL("../src", import.meta.url));
    for (const relPath of [
      "chat/run-step-detail.ts",
      "chat/thread-message-queries.ts",
    ]) {
      expect(existsSync(path.join(srcRoot, relPath)), relPath).toBe(true);
    }

    expect(
      readFileSync(path.join(srcRoot, "chat/run-model.ts"), "utf8"),
    ).toMatch(/from\s+["']\.\/run-step-detail\.js["']/);
    expect(
      readFileSync(path.join(srcRoot, "chat/thread-message-store.ts"), "utf8"),
    ).toMatch(/from\s+["']\.\/thread-message-queries\.js["']/);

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
      const deps: string[] = [];
      for (const match of source.matchAll(importRe)) {
        const spec = match[1]!;
        if (!spec.startsWith(".")) continue;
        const resolved = path.resolve(
          path.dirname(file),
          spec.replace(/\.js$/, ".ts"),
        );
        if (fileSet.has(resolved)) deps.push(resolved);
      }
      graph.set(file, deps);
    }

    const visiting = new Set<string>();
    const visited = new Set<string>();
    const stack: string[] = [];
    const cycles: string[][] = [];
    const visit = (file: string): void => {
      if (visiting.has(file)) {
        const idx = stack.indexOf(file);
        cycles.push(
          [...stack.slice(idx), file].map((item) =>
            path.relative(repoRoot, item),
          ),
        );
        return;
      }
      if (visited.has(file)) return;
      visiting.add(file);
      stack.push(file);
      for (const dep of graph.get(file) ?? []) visit(dep);
      stack.pop();
      visiting.delete(file);
      visited.add(file);
    };
    for (const file of files) visit(file);

    expect(cycles).toEqual([]);
  });
});
