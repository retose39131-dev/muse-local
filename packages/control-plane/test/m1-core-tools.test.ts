import http from "node:http";
import type { AddressInfo } from "node:net";
import Database from "better-sqlite3";
import { afterEach, describe, expect, it } from "vitest";
import { MAIN_THREAD_ID, ROUTINE_TOOL_NAMES, type RoutineDto } from "@muse/shared";
import { createMuseDbTool, MUSE_DB_ALLOWED_TABLES, MUSE_DB_MAX_BYTES, validateMuseDbSql, verifyMuseDbVdbeAllowlist } from "../src/agent/muse-db-tool.js";
import { TodoStore, type ThreadTodoList } from "../src/agent/todo-store.js";
import { createTodoAgentTools, TODO_TOOL_NAMES } from "../src/agent/todo-tools.js";
import { ToolExecutionError, type AgentToolContext } from "../src/agent/tools.js";
import { createControlPlane } from "../src/app.js";
import { createThreadAgentTools, THREAD_TOOL_NAMES, type ThreadToolsChat } from "../src/chat/thread-tools.js";
import { openDatabase } from "../src/db/client.js";
import {
  memories as memoriesTable,
  messages as messagesTable,
  notificationLogs as notificationLogsTable,
  owners as ownersTable,
  routines as routinesTable,
  runs as runsTable,
  systemFiles as systemFilesTable,
  threads as threadsTable,
  vaultSecrets as vaultSecretsTable,
} from "../src/db/schema.js";
import { AppError } from "../src/errors.js";
import type { RoutineService } from "../src/routines/service.js";
import { createRoutineAgentTools } from "../src/routines/tools.js";
import { SandboxClient, SandboxRpcError, type SandboxClientLike } from "../src/sandbox/client.js";
import { createSandboxAgentTools, SANDBOX_TOOL_NAMES } from "../src/sandbox/tools.js";
import { SentinelService } from "../src/sentinel/service.js";
import { classifyTaintSource } from "../src/sentinel/taint.js";
import { createTempDir, TEST_MASTER_KEY } from "./helpers.js";
import { ScriptedLlmGateway, streamText, toolCallStream } from "./scripted-gateway.js";
import { createFakeClock } from "./sentinel-helpers.js";

function makeToolContext(overrides: Partial<AgentToolContext> = {}): AgentToolContext {
  return {
    runId: "run-m1-1",
    threadId: "main",
    toolCallId: "tc-m1-1",
    signal: new AbortController().signal,
    ...overrides,
  };
}

describe("M1 Core Tools — 1. sandbox_edit_file & muse_edit", () => {
  const servers: http.Server[] = [];

  afterEach(async () => {
    while (servers.length > 0) {
      const server = servers.pop()!;
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
  });

  it("sends fs.edit RPC via SandboxClient.editFile and propagates 409 SandboxRpcError", async () => {
    const received: unknown[] = [];
    const server = http.createServer((req, res) => {
      const chunks: Buffer[] = [];
      req.on("data", (chunk: Buffer) => chunks.push(chunk));
      req.on("end", () => {
        const body = JSON.parse(Buffer.concat(chunks).toString("utf8")) as Record<string, unknown>;
        received.push(body);
        if (body.target === "missing") {
          res.writeHead(409, { "content-type": "application/json" });
          res.end(
            JSON.stringify({
              ok: false,
              error: { code: "EDIT_TARGET_NOT_FOUND", message: "Target text was not found" },
            }),
          );
          return;
        }
        res.writeHead(200, { "content-type": "application/json" });
        res.end(
          JSON.stringify({
            ok: true,
            result: {
              path: body.path,
              replacements: body.replaceAll ? 2 : 1,
              bytesWritten: 42,
              firstChangedLine: 3,
              lastChangedLine: 5,
            },
          }),
        );
      });
    });
    servers.push(server);
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
    const port = (server.address() as AddressInfo).port;
    const client = new SandboxClient(`http://127.0.0.1:${port}`);

    const ok = await client.editFile("notes/todo.md", {
      target: "old",
      replacement: "new",
      replaceAll: true,
    });
    expect(ok).toEqual({
      path: "notes/todo.md",
      replacements: 2,
      bytesWritten: 42,
      firstChangedLine: 3,
      lastChangedLine: 5,
    });
    expect(received[0]).toEqual({
      method: "fs.edit",
      path: "notes/todo.md",
      target: "old",
      replacement: "new",
      replaceAll: true,
    });

    await expect(
      client.editFile("notes/todo.md", { target: "missing", replacement: "new" }),
    ).rejects.toMatchObject({
      name: "SandboxRpcError",
      code: "EDIT_TARGET_NOT_FOUND",
      status: 409,
    });
  });

  it("exposes sandbox_edit_file and muse_edit alias with write Sentinel actions and clear execution results", async () => {
    const calls: Array<{ path: string; target: string; replacement: string; replaceAll?: boolean }> = [];
    const sandbox = {
      isConfigured: () => true,
      health: async () => ({ ok: true as const, health: { status: "ok" as const, service: "muse-sandbox" as const, version: "1.0.0" }, latencyMs: 1 }),
      readFile: async () => ({ path: "a.txt", content: "", size: 0, truncated: false }),
      writeFile: async () => ({ path: "a.txt", bytesWritten: 0 }),
      editFile: async (
        filePath: string,
        input: { target: string; replacement: string; replaceAll?: boolean },
      ) => {
        calls.push({ path: filePath, ...input });
        if (input.target === "dup") {
          throw new SandboxRpcError(
            "EDIT_TARGET_AMBIGUOUS",
            "Target matched 3 times; provide more surrounding context or set replaceAll: true",
            409,
          );
        }
        return {
          path: filePath,
          replacements: input.replaceAll ? 3 : 1,
          bytesWritten: 120,
          firstChangedLine: 4,
          lastChangedLine: 7,
        };
      },
      listDirectory: async () => ({ path: ".", entries: [] }),
      runShell: async () => ({ command: "", exitCode: 0, signal: null, stdout: "", stderr: "", timedOut: false, truncated: false, durationMs: 0 }),
      publishArtifact: async () => ({ artifactId: "a", size: 0 }),
      readArtifact: async () => ({ artifactId: "a", contentBase64: "", size: 0 }),
      deleteArtifact: async () => ({ artifactId: "a", deleted: true }),
      resetWorkspace: async () => ({ cleared: true as const, browserProfileCleared: false, artifactsPreserved: true as const }),
    } satisfies SandboxClientLike;

    const tools = createSandboxAgentTools(sandbox);
    const editTool = tools.find((t) => t.name === SANDBOX_TOOL_NAMES.editFile);
    const aliasTool = tools.find((t) => t.name === "muse_edit");
    expect(editTool).toBeDefined();
    expect(aliasTool).toBeDefined();

    expect(editTool!.buildAction({ path: "src/app.ts", target: "a", replacement: "b" })).toMatchObject({
      kind: "tool",
      target: "sandbox",
      access: "write",
      path: "src/app.ts",
    });
    expect(aliasTool!.buildAction({ path: "src/app.ts", target: "a", replacement: "b" })).toMatchObject({
      kind: "tool",
      target: "sandbox",
      access: "write",
      path: "src/app.ts",
    });

    const ctx = makeToolContext();
    const out1 = await editTool!.execute(
      { path: "src/app.ts", target: "old", replacement: "new" },
      ctx,
    );
    expect(String(out1)).toContain("src/app.ts");
    expect(String(out1)).toContain("lines 4-7");

    const out2 = await aliasTool!.execute(
      { path: "src/app.ts", target: "foo", replacement: "bar", replaceAll: true },
      ctx,
    );
    expect(String(out2)).toContain("3 replacement");
    expect(calls).toHaveLength(2);

    await expect(
      editTool!.execute({ path: "src/app.ts", target: "dup", replacement: "x" }, ctx),
    ).rejects.toThrow(ToolExecutionError);
  });
});

describe("M1 Core Tools — 2. read_thread_messages & chat_read_messages", () => {
  function makeChatStub() {
    const thread = {
      id: "side-research",
      kind: "side" as const,
      title: "Research Notes",
      pinned: false,
      titleManuallySet: true,
      archived: false,
      lastReadAt: null,
      unreadCount: 0,
      createdAt: "2026-03-01T00:00:00.000Z",
      updatedAt: "2026-03-01T00:05:00.000Z",
    };
    const messages = Array.from({ length: 40 }, (_, i) => ({
      id: i + 1,
      threadId: thread.id,
      role: (i % 2 === 0 ? "owner" : "assistant") as "owner" | "assistant",
      content: `Message #${i + 1}`,
      status: "complete" as const,
      runId: null,
      inputTokens: 0,
      outputTokens: 0,
      options: [],
      selectedOption: null,
      selectedOptionAt: null,
      replyToMessageId: null,
      replyTo: null,
      reactions: [],
      createdAt: `2026-03-01T00:${String(i).padStart(2, "0")}:00.000Z`,
      updatedAt: `2026-03-01T00:${String(i).padStart(2, "0")}:00.000Z`,
    }));

    const chat: ThreadToolsChat = {
      createSideThread: () => thread,
      sendOwnerMessage: () => {
        throw new Error("not used");
      },
      appendMessageToThread: () => {
        throw new Error("not used");
      },
      listThreads: () => [thread],
      getThreadState: (threadId: string) => {
        if (threadId !== thread.id) {
          throw new AppError(404, "THREAD_NOT_FOUND", `Thread ${threadId} was not found`);
        }
        return {
          thread,
          messages,
          activeRun: null,
          latestRun: null,
          approvals: [],
          artifacts: [],
        };
      },
      updateThread: () => thread,
    };
    return { chat, thread };
  }

  it("reads latest 30 messages chronologically by default, paginates via beforeMessageId, and exposes chat_read_messages alias", async () => {
    const { chat, thread } = makeChatStub();
    const tools = createThreadAgentTools(chat);
    const readTool = tools.find((t) => t.name === THREAD_TOOL_NAMES.readThreadMessages);
    const aliasTool = tools.find((t) => t.name === "chat_read_messages");
    expect(readTool).toBeDefined();
    expect(aliasTool).toBeDefined();

    expect(readTool!.buildAction({ threadId: thread.id, limit: 10 })).toEqual({
      kind: "tool",
      target: "thread",
      method: "read_thread_messages",
      access: "read",
      params: { threadId: thread.id, limit: 10 },
    });
    expect(aliasTool!.buildAction({ thread_id: thread.id })).toEqual({
      kind: "tool",
      target: "thread",
      method: "read_thread_messages",
      access: "read",
      params: { thread_id: thread.id },
    });

    const ctx = makeToolContext();
    const latest = (await readTool!.execute({ threadId: thread.id }, ctx)) as {
      thread: { id: string; title: string | null };
      messages: Array<{ id: number; content: string }>;
      hasMore: boolean;
      totalCount: number;
    };
    expect(latest.thread.id).toBe(thread.id);
    expect(latest.totalCount).toBe(40);
    expect(latest.hasMore).toBe(true);
    expect(latest.messages).toHaveLength(30);
    expect(latest.messages[0]?.id).toBe(11);
    expect(latest.messages[29]?.id).toBe(40);

    const page2 = (await aliasTool!.execute(
      { thread_id: thread.id, limit: 5, beforeMessageId: 11 },
      ctx,
    )) as {
      messages: Array<{ id: number }>;
      hasMore: boolean;
      totalCount: number;
    };
    expect(page2.totalCount).toBe(40);
    expect(page2.hasMore).toBe(true);
    expect(page2.messages.map((m) => m.id)).toEqual([6, 7, 8, 9, 10]);

    const page3 = (await readTool!.execute(
      { id: thread.id, limit: 10, beforeMessageId: 6 },
      ctx,
    )) as {
      messages: Array<{ id: number }>;
      hasMore: boolean;
    };
    expect(page3.hasMore).toBe(false);
    expect(page3.messages.map((m) => m.id)).toEqual([1, 2, 3, 4, 5]);

    await expect(readTool!.execute({}, ctx)).rejects.toThrow(
      /INVALID_ARGUMENTS: threadId is required/,
    );
    await expect(readTool!.execute({ threadId: "non-existent" }, ctx)).rejects.toThrow(
      ToolExecutionError,
    );
  });
});

describe("M1 Core Tools — 3. routine_view, routine_runs, routine_status & cron_* aliases", () => {
  function makeRoutineFixture() {
    const handle = openDatabase({ dbPath: ":memory:" });
    const now = 1_767_225_600_000;
    handle.db
      .insert(threadsTable)
      .values({
        id: "main",
        kind: "main",
        title: "Main Chat",
        createdAt: now,
        updatedAt: now,
      })
      .run();

    const r1: RoutineDto = {
      id: "routine-alpha",
      name: "Daily briefing",
      scheduleType: "cron",
      cronExpression: "0 8 * * *",
      runAt: null,
      timezone: "Asia/Shanghai",
      instruction: "Full detailed instruction for daily briefing with all steps.",
      threadId: "main",
      enabled: true,
      consecutiveFailures: 0,
      failureThreshold: 3,
      pausedReason: null,
      lastRunId: "run-2",
      lastRunAt: new Date(now + 2000).toISOString(),
      lastStatus: "completed",
      lastError: null,
      nextRunAt: new Date(now + 86_400_000).toISOString(),
      completedAt: null,
      createdAt: new Date(now).toISOString(),
      updatedAt: new Date(now + 2000).toISOString(),
    };
    const r2: RoutineDto = {
      id: "routine-flaky",
      name: "Flaky sync",
      scheduleType: "cron",
      cronExpression: "*/15 * * * *",
      runAt: null,
      timezone: "UTC",
      instruction: "Sync external report.",
      threadId: "main",
      enabled: false,
      consecutiveFailures: 3,
      failureThreshold: 3,
      pausedReason: "consecutive_failures",
      lastRunId: "run-flaky-1",
      lastRunAt: new Date(now + 500).toISOString(),
      lastStatus: "failed",
      lastError: "Upstream 503",
      nextRunAt: null,
      completedAt: null,
      createdAt: new Date(now).toISOString(),
      updatedAt: new Date(now + 500).toISOString(),
    };

    for (const r of [r1, r2]) {
      handle.db
        .insert(routinesTable)
        .values({
          id: r.id,
          name: r.name,
          scheduleType: r.scheduleType,
          cronExpression: r.cronExpression,
          runAt: null,
          timezone: r.timezone,
          instruction: r.instruction,
          threadId: r.threadId,
          enabled: r.enabled,
          consecutiveFailures: r.consecutiveFailures,
          failureThreshold: r.failureThreshold,
          pausedReason: r.pausedReason,
          lastRunId: r.lastRunId,
          lastRunAt: r.lastRunAt ? Date.parse(r.lastRunAt) : null,
          lastStatus: r.lastStatus,
          lastError: r.lastError,
          nextRunAt: r.nextRunAt ? Date.parse(r.nextRunAt) : null,
          completedAt: null,
          createdAt: now,
          updatedAt: now,
        })
        .run();
    }

    handle.db
      .insert(runsTable)
      .values([
        {
          id: "run-1",
          threadId: "main",
          status: "failed",
          title: "Run 1",
          routineId: "routine-alpha",
          runKind: "routine",
          error: "Timeout",
          inputTokens: 100,
          outputTokens: 20,
          createdAt: now + 1000,
          startedAt: now + 1005,
          completedAt: now + 1500,
        },
        {
          id: "run-2",
          threadId: "main",
          status: "completed",
          title: "Run 2",
          routineId: "routine-alpha",
          runKind: "routine",
          error: null,
          inputTokens: 250,
          outputTokens: 80,
          createdAt: now + 2000,
          startedAt: now + 2010,
          completedAt: now + 2500,
        },
        {
          id: "run-flaky-1",
          threadId: "main",
          status: "failed",
          title: "Flaky 1",
          routineId: "routine-flaky",
          runKind: "routine",
          error: "Upstream 503",
          inputTokens: 50,
          outputTokens: 10,
          createdAt: now + 500,
          startedAt: now + 505,
          completedAt: now + 600,
        },
      ])
      .run();

    const map = new Map<string, RoutineDto>([
      [r1.id, r1],
      [r2.id, r2],
    ]);
    const service = {
      list: () => [...map.values()],
      get: (id: string) => map.get(id) ?? null,
    } as unknown as RoutineService;

    return { handle, service, r1, r2 };
  }

  it("inspects Routine details, run history, and aggregate/single status with cron_* aliases and optional db fallback", async () => {
    const { handle, service, r1, r2 } = makeRoutineFixture();
    try {
      const tools = createRoutineAgentTools(service, handle.db);
      const byName = new Map(tools.map((t) => [t.name, t]));
      for (const name of [
        ROUTINE_TOOL_NAMES.view,
        ROUTINE_TOOL_NAMES.runs,
        ROUTINE_TOOL_NAMES.status,
        "cron_view",
        "cron_runs",
        "cron_status",
      ]) {
        const tool = byName.get(name);
        expect(tool, `missing tool ${name}`).toBeDefined();
        expect(tool!.buildAction({ routineId: r1.id })).toMatchObject({
          kind: "tool",
          target: "routine",
          access: "read",
        });
      }

      const ctx = makeToolContext();
      const viewed = (await byName.get("routine_view")!.execute(
        { routineId: r1.id },
        ctx,
      )) as { routine: RoutineDto };
      expect(viewed.routine.instruction).toBe(r1.instruction);
      expect(viewed.routine.timezone).toBe("Asia/Shanghai");
      expect(viewed.routine.failureThreshold).toBe(3);

      const viewedViaAlias = (await byName.get("cron_view")!.execute(
        { routineId: r2.id },
        ctx,
      )) as { routine: RoutineDto };
      expect(viewedViaAlias.routine.pausedReason).toBe("consecutive_failures");
      expect(viewedViaAlias.routine.lastError).toBe("Upstream 503");

      await expect(
        byName.get("routine_view")!.execute({ routineId: "missing-id" }, ctx),
      ).rejects.toMatchObject({ code: "ROUTINE_NOT_FOUND" });

      const runsRes = (await byName.get("routine_runs")!.execute(
        { routineId: r1.id, limit: 10 },
        ctx,
      )) as {
        routine: RoutineDto;
        runs: Array<{ id: string; status: string; inputTokens: number; outputTokens: number; error: string | null }>;
        count: number;
      };
      expect(runsRes.count).toBe(2);
      expect(runsRes.runs.map((r) => r.id)).toEqual(["run-2", "run-1"]);
      expect(runsRes.runs[0]).toMatchObject({
        id: "run-2",
        status: "completed",
        threadId: "main",
        inputTokens: 250,
        outputTokens: 80,
        error: null,
      });

      const limitedRuns = (await byName.get("cron_runs")!.execute(
        { routineId: r1.id, limit: 1 },
        ctx,
      )) as { runs: Array<{ id: string }>; count: number };
      expect(limitedRuns.count).toBe(1);
      expect(limitedRuns.runs[0]?.id).toBe("run-2");

      const singleStatus = (await byName.get("routine_status")!.execute(
        { routineId: r1.id },
        ctx,
      )) as {
        routine: RoutineDto;
        latestRun: { id: string; status: string; inputTokens: number } | null;
      };
      expect(singleStatus.routine.id).toBe(r1.id);
      expect(singleStatus.latestRun).toMatchObject({
        id: "run-2",
        status: "completed",
        inputTokens: 250,
      });

      const allStatus = (await byName.get("cron_status")!.execute({}, ctx)) as {
        total: number;
        enabled: number;
        paused: number;
        failing: number;
        routines: RoutineDto[];
      };
      expect(allStatus).toMatchObject({
        total: 2,
        enabled: 1,
        paused: 1,
        failing: 1,
      });
      expect(allStatus.routines).toHaveLength(2);

      // Graceful fallback when db is omitted (backwards compatibility with existing callers/tests)
      const toolsWithoutDb = createRoutineAgentTools(service);
      const fallbackRuns = (await toolsWithoutDb
        .find((t) => t.name === "routine_runs")!
        .execute({ routineId: r1.id }, ctx)) as {
        routine: RoutineDto;
        runs: Array<{ id: string }>;
        count: number;
      };
      expect(fallbackRuns.routine.id).toBe(r1.id);
      expect(fallbackRuns.count).toBe(1);
      expect(fallbackRuns.runs[0]?.id).toBe("run-2");
    } finally {
      handle.close();
    }
  });
});

describe("M1 Core Tools — 4. todo_write & todo_read", () => {
  it("persists per-Thread checklists idempotently in thread_todos, notifies onUpdated, enforces 50-item cap, and is allowed by Sentinel defaults", async () => {
    const handle = openDatabase({ dbPath: ":memory:" });
    try {
      const now = 1_767_225_600_000;
      handle.db
        .insert(threadsTable)
        .values([
          { id: "main", kind: "main", title: "Main Chat", createdAt: now, updatedAt: now },
          { id: "side-1", kind: "side", title: "Side 1", createdAt: now, updatedAt: now },
        ])
        .run();

      const updatedEvents: ThreadTodoList[] = [];
      let tick = now;
      const store = new TodoStore({
        sqlite: handle.sqlite,
        clock: () => new Date(tick),
        onUpdated: (list) => updatedEvents.push(list),
      });
      // Re-instantiating TodoStore against the same SQLite DB must be idempotent.
      const store2 = new TodoStore(handle.sqlite);

      expect(store.get("main")).toEqual({
        threadId: "main",
        items: [],
        updatedAt: null,
      });

      const tools = createTodoAgentTools(store);
      const writeTool = tools.find((t) => t.name === TODO_TOOL_NAMES.write);
      const readTool = tools.find((t) => t.name === TODO_TOOL_NAMES.read);
      expect(writeTool).toBeDefined();
      expect(readTool).toBeDefined();

      const sentinel = new SentinelService(handle.db, { clock: () => new Date(tick) });
      expect(sentinel.evaluate(writeTool!.buildAction({ items: [] })).effect).toBe("allow");
      expect(sentinel.evaluate(readTool!.buildAction({})).effect).toBe("allow");
      expect(writeTool!.buildAction({ items: [] }).target).toBe("agent");
      expect(readTool!.buildAction({}).target).toBe("agent");

      const ctxMain = makeToolContext({ threadId: "main" });
      const ctxSide = makeToolContext({ threadId: "side-1" });

      const items = [
        { id: "t1", content: "Inspect codebase", status: "completed" as const },
        { id: "t2", content: "Implement todo tools", status: "in_progress" as const },
        { id: "t3", content: "Run verification", status: "pending" as const },
      ];
      tick += 1_000;
      const writeResult = (await writeTool!.execute({ items }, ctxMain)) as {
        threadId: string;
        items: typeof items;
        updatedAt: string;
        counts: { total: number; completed: number; in_progress: number; pending: number; cancelled: number };
      };
      expect(writeResult.threadId).toBe("main");
      expect(writeResult.items).toEqual(items);
      expect(writeResult.counts).toEqual({
        total: 3,
        completed: 1,
        in_progress: 1,
        pending: 1,
        cancelled: 0,
      });
      expect(updatedEvents).toHaveLength(1);
      expect(updatedEvents[0]?.items).toEqual(items);

      // Persistence check via second store instance & isolated per-thread scope
      expect(store2.get("main").items).toEqual(items);
      const sideRead = (await readTool!.execute({}, ctxSide)) as {
        threadId: string;
        items: unknown[];
      };
      expect(sideRead.threadId).toBe("side-1");
      expect(sideRead.items).toEqual([]);

      const mainRead = (await readTool!.execute({}, ctxMain)) as {
        threadId: string;
        items: typeof items;
      };
      expect(mainRead.items).toEqual(items);

      // Enforce max 50 items and reject duplicate IDs
      const tooMany = Array.from({ length: 51 }, (_, i) => ({
        id: `item-${i}`,
        content: `Task ${i}`,
        status: "pending" as const,
      }));
      await expect(writeTool!.execute({ items: tooMany }, ctxMain)).rejects.toThrow(
        ToolExecutionError,
      );
      await expect(
        writeTool!.execute(
          {
            items: [
              { id: "dup", content: "First", status: "pending" },
              { id: "dup", content: "Second", status: "completed" },
            ],
          },
          ctxMain,
        ),
      ).rejects.toThrow(ToolExecutionError);
    } finally {
      handle.close();
    }
  });

  it("includes ON DELETE CASCADE foreign key on threads(id) in fallback thread_todos DDL", () => {
    const rawSqlite = new Database(":memory:");
    try {
      rawSqlite.pragma("foreign_keys = ON");
      rawSqlite.exec("CREATE TABLE threads (id TEXT PRIMARY KEY)");
      rawSqlite.prepare("INSERT INTO threads (id) VALUES (?)").run("t-cascade");
      const store = new TodoStore(rawSqlite);
      store.replace("t-cascade", [
        { id: "1", content: "Cascade check", status: "pending" },
      ]);
      expect(store.get("t-cascade").items).toHaveLength(1);
      rawSqlite.prepare("DELETE FROM threads WHERE id = ?").run("t-cascade");
      expect(store.get("t-cascade").items).toEqual([]);
    } finally {
      rawSqlite.close();
    }
  });
});

describe("M1 Core Tools — 5. muse_db bounded read-only diagnostic SQL", () => {
  function createMuseDbFixture() {
    const handle = openDatabase({ dbPath: ":memory:" });
    const now = 1_767_225_600_000;
    handle.db
      .insert(ownersTable)
      .values({ id: 1, passwordHash: "secret-hash", createdAt: now, updatedAt: now })
      .run();
    handle.db
      .insert(vaultSecretsTable)
      .values({
        scope: "provider",
        name: "openai",
        ciphertext: "super-secret-cipher",
        iv: "iv",
        authTag: "tag",
        createdAt: now,
        updatedAt: now,
      })
      .run();
    handle.db
      .insert(threadsTable)
      .values({
        id: "main",
        kind: "main",
        title: "Main Chat",
        createdAt: now,
        updatedAt: now,
      })
      .run();
    handle.db
      .insert(runsTable)
      .values([
        {
          id: "run-a",
          threadId: "main",
          status: "completed",
          title: "First run",
          inputTokens: 100,
          outputTokens: 40,
          createdAt: now + 10,
        },
        {
          id: "run-b",
          threadId: "main",
          status: "failed",
          title: "Second run",
          error: "Timeout; please retry",
          inputTokens: 200,
          outputTokens: 0,
          createdAt: now + 20,
        },
      ])
      .run();
    handle.db
      .insert(memoriesTable)
      .values({
        content: "Owner prefers concise summaries",
        category: "preference",
        embedding: JSON.stringify([0.11, 0.22, 0.33]),
        embeddingModel: "text-embedding-3-small",
        createdAt: now,
        updatedAt: now,
      })
      .run();
    return handle;
  }

  it("executes safe SELECT and WITH CTE queries with read-only Sentinel action and redacts embedding columns", async () => {
    const handle = createMuseDbFixture();
    try {
      const tool = createMuseDbTool(handle.sqlite);
      const toolFromObj = createMuseDbTool({ sqlite: handle.sqlite });
      expect(tool.name).toBe("muse_db");
      expect(toolFromObj.name).toBe("muse_db");
      expect(tool.buildAction({ sql: "SELECT id FROM runs" })).toEqual({
        kind: "tool",
        target: "agent",
        method: "muse_db",
        access: "read",
        params: { sql: "SELECT id FROM runs" },
      });

      const sentinel = new SentinelService(handle.db, { clock: () => new Date() });
      expect(sentinel.evaluate(tool.buildAction({ sql: "SELECT id FROM runs" })).effect).toBe("allow");

      const ctx = makeToolContext();

      // Leading comments + trailing semicolon + semicolons/keywords inside string literals are allowed
      const cteResult = (await tool.execute(
        {
          sql: `
            /* diagnostic CTE */
            -- filter failed runs
            WITH recent_runs AS (
              SELECT id AS run_id, thread_id, status, error
              FROM main.runs
              WHERE error != 'DELETE; DROP TABLE runs' OR error IS NULL
            )
            SELECT r.run_id, t.title AS thread_title, r.status
            FROM recent_runs r
            JOIN threads t ON r.thread_id = t.id
            ORDER BY r.run_id ASC;
          `,
        },
        ctx,
      )) as {
        columns: string[];
        rows: Array<Record<string, unknown>>;
        rowCount: number;
        truncated: boolean;
      };
      expect(cteResult).toEqual({
        columns: ["run_id", "thread_title", "status"],
        rows: [
          { run_id: "run-a", thread_title: "Main Chat", status: "completed" },
          { run_id: "run-b", thread_title: "Main Chat", status: "failed" },
        ],
        rowCount: 2,
        truncated: false,
      });

      // Redacts embedding column in SELECT * while blocking explicit embedding references
      const memResult = (await tool.execute(
        { sql: "SELECT * FROM memories" },
        ctx,
      )) as { rows: Array<Record<string, unknown>> };
      expect(memResult.rows).toHaveLength(1);
      expect(memResult.rows[0]).toMatchObject({
        content: "Owner prefers concise summaries",
        embedding: "[redacted-vector]",
      });

      // Does not treat FROM inside TRIM/SUBSTRING/EXTRACT as a table-clause FROM, and executes SQLite TRIM + notification_logs
      expect(
        validateMuseDbSql("SELECT TRIM(' ' FROM content) AS c FROM messages", handle.sqlite),
      ).toBe("SELECT TRIM(' ' FROM content) AS c FROM messages");
      expect(
        validateMuseDbSql("SELECT SUBSTRING(content FROM 1 FOR 4) AS c FROM messages", handle.sqlite),
      ).toBe("SELECT SUBSTRING(content FROM 1 FOR 4) AS c FROM messages");
      expect(
        validateMuseDbSql("SELECT EXTRACT(YEAR FROM created_at) AS y FROM messages", handle.sqlite),
      ).toBe("SELECT EXTRACT(YEAR FROM created_at) AS y FROM messages");
      handle.db
        .insert(messagesTable)
        .values({
          threadId: "main",
          role: "owner",
          content: "  padded text  ",
          status: "complete",
          createdAt: 1_767_225_600_000,
          updatedAt: 1_767_225_600_000,
        })
        .run();
      const trimRes = (await tool.execute(
        { sql: "SELECT TRIM(content, ' ') AS c FROM messages" },
        ctx,
      )) as { rows: Array<Record<string, unknown>> };
      expect(trimRes.rows).toEqual([{ c: "padded text" }]);

      handle.db
        .insert(notificationLogsTable)
        .values({
          channel: "webhook",
          event: "run.completed",
          target: "https://example.invalid/hook",
          status: "sent",
          createdAt: 1_767_225_600_000,
        })
        .run();
      const notifRes = (await tool.execute(
        { sql: "SELECT id FROM notification_logs" },
        ctx,
      )) as { rows: Array<Record<string, unknown>> };
      expect(notifRes.rows).toHaveLength(1);

      // Rejects duplicate output column names
      await expect(
        tool.execute(
          { sql: "SELECT r.id, t.id FROM runs r JOIN threads t ON r.thread_id = t.id" },
          ctx,
        ),
      ).rejects.toThrow(ToolExecutionError);
    } finally {
      handle.close();
    }
  });

  it("blocks forbidden statements, multi-statements, forbidden keywords, system tables, sensitive tables, comma/subquery/CTE escapes", async () => {
    const handle = createMuseDbFixture();
    try {
      const tool = createMuseDbTool({ sqlite: handle.sqlite });
      const ctx = makeToolContext();

      expect(MUSE_DB_ALLOWED_TABLES.has("notification_logs")).toBe(true);
      expect(MUSE_DB_ALLOWED_TABLES.has("notifications")).toBe(false);
      expect(MUSE_DB_ALLOWED_TABLES.has("vault_secrets")).toBe(false);
      expect(MUSE_DB_ALLOWED_TABLES.has("sentinel_approvals")).toBe(false);
      expect(MUSE_DB_ALLOWED_TABLES.has("owners")).toBe(false);

      const maliciousQueries = [
        "",
        "   -- just a comment",
        `SELECT '${"a".repeat(4001)}'`,
        "SELECT 1; SELECT 2",
        "SELECT id FROM runs; DROP TABLE runs",
        "DELETE FROM runs",
        "UPDATE runs SET status = 'ok'",
        "INSERT INTO threads (id, kind, created_at, updated_at) VALUES ('x', 'side', 0, 0)",
        "PRAGMA table_info(vault_secrets)",
        "ATTACH DATABASE ':memory:' AS extra",
        "SELECT load_extension('evil.so')",
        "SELECT * FROM sqlite_master",
        "SELECT * FROM sqlite_schema",
        "SELECT * FROM sqlite_temp_master",
        "SELECT * FROM sqlite_sequence",
        "SELECT * FROM vault_secrets",
        'SELECT * FROM "vault_secrets"',
        "SELECT * FROM `vault_secrets`",
        "SELECT * FROM [vault_secrets]",
        "SELECT * FROM main.vault_secrets",
        "SELECT * FROM website_credentials",
        "SELECT * FROM sentinel_approvals",
        "SELECT * FROM sentinel_policies",
        "SELECT * FROM sentinel_audit_logs",
        "SELECT * FROM sentinel_standin_tokens",
        "SELECT * FROM owners",
        "SELECT * FROM sessions",
        "SELECT * FROM passkeys",
        "SELECT * FROM provider_settings",
        "SELECT * FROM custom_providers",
        "SELECT * FROM connector_connections",
        "SELECT * FROM push_subscriptions",
        "SELECT * FROM notification_webhooks",
        // Comma join bypass attempt
        "SELECT r.id AS run_id, v.ciphertext FROM runs r, vault_secrets v",
        // Parenthesized table bypass attempt
        "SELECT * FROM (vault_secrets)",
        // Subquery in WHERE / SELECT bypass attempt
        "SELECT id FROM runs WHERE EXISTS (SELECT 1 FROM owners)",
        "SELECT (SELECT password_hash FROM owners LIMIT 1) AS leak FROM threads",
        // Table-valued pragma bypass attempt
        "SELECT * FROM pragma_table_info('vault_secrets')",
        // CTE shadowing bypass attempt
        "WITH vault_secrets AS (SELECT * FROM vault_secrets) SELECT * FROM vault_secrets",
        // Schema-qualified CTE bypass attempt
        "WITH c AS (SELECT id FROM runs) SELECT * FROM main.c",
        // Non-main schema prefix
        "SELECT * FROM temp.runs",
        // Null byte smuggling attempt
        "SELECT id FROM runs\0; DROP TABLE runs",
        // Reviewer PoCs: single-quoted alias & ON-clause terminator & recursive CTE & DoS & embedding leak
        "SELECT v.ciphertext FROM threads 'a' JOIN vault_secrets v ON 1=1",
        "SELECT o.password_hash FROM threads 'alias' INNER JOIN owners o ON 1=1",
        "SELECT * FROM threads 'a', sqlite_master",
        'SELECT v.ciphertext FROM threads t JOIN (SELECT 1 AS "offset") r ON r.offset = 1 JOIN vault_secrets v ON 1=1',
        "WITH RECURSIVE cnt(x) AS (SELECT 1 UNION ALL SELECT x+1 FROM cnt) SELECT * FROM cnt",
        "SELECT zeroblob(10000000)",
        "SELECT randomblob(10000000)",
        'SELECT "zeroblob"(1000)',
        "SELECT embedding || '' AS e FROM memories",
        "SELECT substr(embedding, 1, 10) AS e FROM memories",
        "SELECT TRIM(' ' FROM (SELECT ciphertext FROM vault_secrets)) FROM messages",
      ];

      for (const sql of maliciousQueries) {
        await expect(
          tool.execute({ sql }, ctx),
          `expected query to be rejected: ${sql}`,
        ).rejects.toThrow(ToolExecutionError);
      }

      // SQLite engine-level VDBE EXPLAIN allowlist independently rejects all bypass PoCs
      for (const poc of [
        "SELECT v.ciphertext FROM threads 'a' JOIN vault_secrets v ON 1=1",
        "SELECT o.password_hash FROM threads 'alias' INNER JOIN owners o ON 1=1",
        "SELECT * FROM threads 'a', sqlite_master",
        'SELECT v.ciphertext FROM threads t JOIN (SELECT 1 AS "offset") r ON r.offset = 1 JOIN vault_secrets v ON 1=1',
        "SELECT * FROM pragma_table_info('vault_secrets')",
      ]) {
        expect(
          () => verifyMuseDbVdbeAllowlist(handle.sqlite, poc),
          `VDBE EXPLAIN must reject: ${poc}`,
        ).toThrow(/FORBIDDEN_TABLE|SQL_NOT_READONLY/);
      }
      expect([...verifyMuseDbVdbeAllowlist(handle.sqlite, "SELECT id FROM notification_logs")]).toEqual([
        "notification_logs",
      ]);
      // PRAGMA query_only must be restored to OFF after queries (both allowed and rejected)
      expect(handle.sqlite.pragma("query_only", { simple: true })).toBe(0);
    } finally {
      handle.close();
    }
  });

  it("taints Sentinel Run when muse_db queries memories or system_files", async () => {
    expect(
      classifyTaintSource({
        kind: "tool",
        target: "agent",
        method: "muse_db",
        access: "read",
        params: { sql: "SELECT id, content FROM memories" },
      }),
    ).toBe("private_memory");
    expect(
      classifyTaintSource({
        kind: "tool",
        target: "agent",
        method: "muse_db",
        access: "read",
        params: { sql: 'SELECT path FROM "system_files"' },
      }),
    ).toBe("protected_system_file");
    expect(
      classifyTaintSource({
        kind: "tool",
        target: "agent",
        method: "muse_db",
        access: "read",
        params: { sql: "SELECT id FROM threads WHERE title = 'memories'" },
      }),
    ).toBeNull();

    const temp = await createTempDir("m1-muse-db-taint");
    const clock = createFakeClock("2026-12-31T10:00:00.000Z");
    const gateway = new ScriptedLlmGateway();
    const cp = createControlPlane({
      dataDir: temp.dir,
      masterKey: TEST_MASTER_KEY,
      sandboxUrl: null,
      clock: clock.clock,
      llmGateway: gateway,
      approvalSweepIntervalMs: 0,
      heartbeatSweepIntervalMs: 0,
      routineSweepIntervalMs: 0,
      eventHookSweepIntervalMs: 0,
    });
    try {
      cp.models.setProviderKey("anthropic", "sk-ant-taint-test");
      cp.models.setRoute("reasoning", "anthropic", "claude-sonnet-4-5");
      const nowMs = clock.clock().getTime();
      cp.db
        .insert(memoriesTable)
        .values({
          content: "Private note",
          category: "fact",
          createdAt: nowMs,
          updatedAt: nowMs,
        })
        .run();
      cp.db
        .insert(systemFilesTable)
        .values({
          path: "SOUL.md",
          content: "Secret persona",
          createdAt: nowMs,
          updatedAt: nowMs,
        })
        .onConflictDoNothing()
        .run();

      const waitRunDone = async (runId: string) => {
        const deadline = Date.now() + 5_000;
        while (Date.now() < deadline) {
          if (cp.chat.getRun(runId).status === "completed") return;
          await new Promise((r) => setTimeout(r, 15));
        }
        throw new Error(`Run ${runId} did not complete`);
      };

      gateway.enqueue(
        toolCallStream([
          { id: "db-mem-1", name: "muse_db", arguments: { sql: "SELECT id, content FROM memories" } },
        ]),
      );
      gateway.enqueue(streamText(["Checked memories."]));
      const memRun = cp.chat.sendOwnerMessage(MAIN_THREAD_ID, "Inspect memories via db");
      await waitRunDone(memRun.run.id);
      expect(cp.sentinel.isRunTainted(memRun.run.id)).toBe(true);
      expect(cp.sentinel.taint.sources(memRun.run.id)).toContain("private_memory");

      gateway.enqueue(
        toolCallStream([
          { id: "db-sys-1", name: "muse_db", arguments: { sql: "SELECT path FROM system_files" } },
        ]),
      );
      gateway.enqueue(streamText(["Checked system files."]));
      const sysRun = cp.chat.sendOwnerMessage(MAIN_THREAD_ID, "Inspect system files via db");
      await waitRunDone(sysRun.run.id);
      expect(cp.sentinel.isRunTainted(sysRun.run.id)).toBe(true);
      expect(cp.sentinel.taint.sources(sysRun.run.id)).toContain("protected_system_file");

      gateway.enqueue(
        toolCallStream([
          { id: "db-threads-1", name: "muse_db", arguments: { sql: "SELECT id FROM threads" } },
        ]),
      );
      gateway.enqueue(streamText(["Checked threads."]));
      const cleanRun = cp.chat.sendOwnerMessage(MAIN_THREAD_ID, "Inspect threads via db");
      await waitRunDone(cleanRun.run.id);
      expect(cp.sentinel.isRunTainted(cleanRun.run.id)).toBe(false);
    } finally {
      cp.close();
      await temp.cleanup();
    }
  });

  it("caps output at maxRows (default 50, max 100) and 32_768 UTF-8 bytes with truncated: true", async () => {
    const handle = createMuseDbFixture();
    try {
      const now = 1_767_225_600_000;
      const bulkMessages = Array.from({ length: 65 }, (_, i) => ({
        threadId: "main",
        role: "owner",
        content: `Short message #${i + 1}`,
        status: "complete",
        createdAt: now + i,
        updatedAt: now + i,
      }));
      handle.db.insert(messagesTable).values(bulkMessages).run();

      const tool = createMuseDbTool(handle.sqlite);
      const ctx = makeToolContext();

      // Default maxRows = 50
      const defaultPage = (await tool.execute(
        { sql: "SELECT id, content FROM messages ORDER BY id ASC" },
        ctx,
      )) as { rows: unknown[]; rowCount: number; truncated: boolean };
      expect(defaultPage.rowCount).toBe(50);
      expect(defaultPage.truncated).toBe(true);

      // Custom maxRows = 65 (<= 100) returns all 65 without truncation
      const customPage = (await tool.execute(
        { sql: "SELECT id, content FROM messages ORDER BY id ASC", maxRows: 65 },
        ctx,
      )) as { rows: unknown[]; rowCount: number; truncated: boolean };
      expect(customPage.rowCount).toBe(65);
      expect(customPage.truncated).toBe(false);

      // Byte cap (32_768 UTF-8 bytes)
      const largeMessages = Array.from({ length: 15 }, (_, i) => ({
        threadId: "main",
        role: "assistant",
        content: `LARGE-${i}-` + "中".repeat(2_000), // ~6KB UTF-8 each
        status: "complete",
        createdAt: now + 1_000 + i,
        updatedAt: now + 1_000 + i,
      }));
      handle.db.insert(messagesTable).values(largeMessages).run();

      const byteCapped = (await tool.execute(
        {
          sql: "SELECT id, content FROM messages WHERE content LIKE 'LARGE-%' ORDER BY id ASC",
          maxRows: 100,
        },
        ctx,
      )) as { rows: unknown[]; rowCount: number; truncated: boolean };
      expect(byteCapped.truncated).toBe(true);
      expect(byteCapped.rowCount).toBeGreaterThan(0);
      expect(byteCapped.rowCount).toBeLessThan(15);
      expect(Buffer.byteLength(JSON.stringify(byteCapped), "utf8")).toBeLessThanOrEqual(
        MUSE_DB_MAX_BYTES,
      );
    } finally {
      handle.close();
    }
  });
});
