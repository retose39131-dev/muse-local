import { act, fireEvent, render, renderHook, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { CheckSquare, Clock, FileText, Brain, MessageSquare } from "lucide-react";
import type {
  ArtifactDto,
  ChatMessageDto,
  GoalDto,
  MainChatStateResponse,
  MemoryDto,
  MemoryImportResponse,
  MemorySettingsResponse,
  RoutineDto,
  RunDto,
  SystemFileEntryDto,
  ThreadDto,
} from "@muse/shared";
import { useState, type FormEvent } from "react";
import { ChatMessageBubble } from "../src/components/views/main-chat/chat-message-bubble";
import { useMemory } from "../src/hooks/use-memory";
import { useThreadMessageActions } from "../src/hooks/use-thread-message-actions";
import { LocaleProvider, setCurrentLocale, translateText } from "../src/lib/i18n";
import {
  buildCommandPaletteResults,
  groupCommandPaletteResults,
  resolveCommandPaletteThreadTitle,
  type CommandPaletteActions,
} from "../src/lib/command-palette-results";
import {
  buildThreadPaletteResult,
  matchCommandPaletteDomains,
  sortVisibleThreads,
} from "../src/lib/command-palette-builders";

function makeThread(overrides: Partial<ThreadDto> = {}): ThreadDto {
  return {
    id: "t-1",
    kind: "side",
    title: "Side chat",
    pinned: false,
    titleManuallySet: false,
    archived: false,
    lastReadAt: null,
    unreadCount: 0,
    preview: null,
    createdAt: "2026-12-28T00:00:00.000Z",
    updatedAt: "2026-12-28T00:00:00.000Z",
    ...overrides,
  };
}

function makeArtifact(overrides: Partial<ArtifactDto> = {}): ArtifactDto {
  return {
    id: "a-1",
    threadId: "t-1",
    runId: null,
    title: "Quarterly Report",
    kind: "markdown",
    mimeType: "text/markdown",
    fileName: "report.md",
    size: 120,
    createdAt: "2026-12-28T00:00:00.000Z",
    ...overrides,
  };
}

function makeGoal(overrides: Partial<GoalDto> = {}): GoalDto {
  return {
    id: "g-1",
    title: "Alpha goal",
    description: null,
    category: "productivity",
    kind: "goal",
    status: "active",
    checkInCron: null,
    routineId: null,
    progress: 0,
    lastCheckInAt: null,
    createdAt: "2026-12-28T00:00:00.000Z",
    updatedAt: "2026-12-28T00:00:00.000Z",
    ...overrides,
  };
}

function makeSystemFile(overrides: Partial<SystemFileEntryDto> = {}): SystemFileEntryDto {
  return {
    name: "SOUL.md",
    path: "SOUL.md",
    kind: "file",
    size: 64,
    updatedAt: "2026-12-28T00:00:00.000Z",
    editable: true,
    isCore: true,
    description: "Persona",
    ...overrides,
  };
}

function makeMemory(overrides: Partial<MemoryDto> = {}): MemoryDto {
  return {
    id: 1,
    content: "Alpha preference",
    category: "preference",
    pinned: false,
    sourceThreadId: null,
    sourceRunId: null,
    hasEmbedding: false,
    createdAt: "2026-12-28T00:00:00.000Z",
    updatedAt: "2026-12-28T00:00:00.000Z",
    ...overrides,
  };
}

function makeRoutine(overrides: Partial<RoutineDto> = {}): RoutineDto {
  return {
    id: "r-1",
    name: "Alpha routine",
    instruction: "Check updates",
    scheduleType: "cron",
    cronExpression: "0 9 * * *",
    runAt: null,
    timezone: "Asia/Shanghai",
    threadId: "t-1",
    enabled: true,
    consecutiveFailures: 0,
    failureThreshold: 3,
    pausedReason: null,
    lastRunId: null,
    lastRunAt: null,
    lastStatus: null,
    lastError: null,
    nextRunAt: "2026-12-29T01:00:00.000Z",
    completedAt: null,
    createdAt: "2026-12-28T00:00:00.000Z",
    updatedAt: "2026-12-28T00:00:00.000Z",
    ...overrides,
  };
}

function makeActions(): CommandPaletteActions {
  return {
    onClose: vi.fn(),
    onSelectThread: vi.fn(),
    onOpenSystemFile: vi.fn(),
    onOpenArtifact: vi.fn(),
    onOpenGoal: vi.fn(),
    onOpenRoutine: vi.fn(),
    onOpenMemory: vi.fn(),
  };
}

beforeEach(() => {
  setCurrentLocale("zh-CN");
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  window.localStorage.clear();
  setCurrentLocale("zh-CN");
});

describe("Ticket 04 v23 Slice 1: command-palette-results decomposition", () => {
  it("deduplicates thread construction across recent and query branches and exposes LucideIcon", () => {
    const tEn = (text: string, vars?: Record<string, string | number>) =>
      translateText("en", text, vars);
    const tZh = (text: string, vars?: Record<string, string | number>) =>
      translateText("zh-CN", text, vars);
    const actions = makeActions();
    const now = new Date("2026-12-29T12:00:00.000Z");

    const threads: ThreadDto[] = [
      makeThread({ id: "arch", archived: true, updatedAt: "2026-12-29T11:00:00.000Z" }),
      makeThread({ id: "main", kind: "main", title: "Main Chat", preview: "Hi", updatedAt: "2026-12-29T10:00:00.000Z" }),
      makeThread({ id: "b", title: "Beta", updatedAt: "2026-12-29T09:00:00.000Z" }),
      makeThread({ id: "a", title: "Alpha", updatedAt: "2026-12-29T09:00:00.000Z" }),
    ];

    const sorted = sortVisibleThreads(threads);
    expect(sorted.map((item) => item.id)).toEqual(["main", "a", "b"]);
    expect(resolveCommandPaletteThreadTitle(sorted[0]!, tZh)).toBe("主聊天");

    const built = buildThreadPaletteResult(sorted[0]!, tEn, actions, "2h ago");
    expect(built.icon).toBe(MessageSquare);
    const recent = buildCommandPaletteResults({
      query: "",
      threads,
      artifacts: [],
      goals: [],
      systemFiles: [],
      memories: [],
      routines: [],
      locale: "en",
      t: tEn,
      actions,
      now,
    });
    expect(recent[0]).toMatchObject({
      id: built.id,
      kind: "thread",
      title: built.title,
      subtitle: built.subtitle,
      icon: built.icon,
      timeLabel: built.timeLabel,
    });
    recent[0]!.action();
    expect(actions.onSelectThread).toHaveBeenCalledWith("main");
    expect(actions.onClose).toHaveBeenCalledTimes(1);

    const { container } = render(<built.icon />);
    expect(container.querySelector("svg")).toBeTruthy();
  });

  it("matches and scores all 6 domains consistently and enforces the 30-item cap", () => {
    const tEn = (text: string, vars?: Record<string, string | number>) =>
      translateText("en", text, vars);
    const tZh = (text: string, vars?: Record<string, string | number>) =>
      translateText("zh-CN", text, vars);
    const actions = makeActions();
    const threads = [
      makeThread({ id: "sub", title: "Notes on alpha" }),
      makeThread({ id: "exact", title: "Alpha" }),
      makeThread({ id: "pref", title: "Alpha plan" }),
    ];
    const input = {
      query: "alpha",
      threads,
      artifacts: [makeArtifact({ id: "a1", title: "Alpha Doc", fileName: "doc.md" })],
      goals: [makeGoal({ id: "g1", title: "Alpha Goal", kind: "tracking" })],
      systemFiles: [
        makeSystemFile({ name: "alpha-dir", path: "alpha-dir", kind: "directory" }),
        makeSystemFile({ name: "alpha.md", path: "notes/alpha.md", kind: "file" }),
      ],
      memories: [makeMemory({ id: 9, content: "Alpha pref" })],
      routines: [makeRoutine({ id: "r1", name: "Alpha reminder", scheduleType: "once", cronExpression: null })],
      locale: "en" as const,
      t: tEn,
      actions,
      now: new Date("2026-12-29T12:00:00.000Z"),
    };

    const viaBuilder = matchCommandPaletteDomains(input, "alpha", sortVisibleThreads(threads));
    const viaEntry = buildCommandPaletteResults(input);
    expect(viaEntry.map((item) => item.id)).toEqual(viaBuilder.map((item) => item.id));
    expect(viaEntry.map((item) => item.id)).toEqual([
      "thread-exact",
      "thread-pref",
      "thread-sub",
      "artifact-a1",
      "goal-g1",
      "system-file-notes/alpha.md",
      "memory-9",
      "routine-r1",
    ]);
    expect(viaEntry.find((item) => item.kind === "artifact")?.icon).toBe(FileText);
    expect(viaEntry.find((item) => item.kind === "goal")?.icon).toBe(CheckSquare);
    expect(viaEntry.find((item) => item.kind === "memory")?.icon).toBe(Brain);
    expect(viaEntry.find((item) => item.kind === "routine")?.icon).toBe(Clock);

    for (const item of viaEntry) item.action();
    expect(actions.onClose).toHaveBeenCalledTimes(viaEntry.length);

    expect(groupCommandPaletteResults(viaEntry, "alpha", tEn).map((g) => g.label)).toEqual([
      "Threads",
      "Artifacts",
      "Goals",
      "System Files",
      "Memory",
      "Routines",
    ]);
    expect(groupCommandPaletteResults(viaEntry, "alpha", tZh).map((g) => g.label)).toEqual([
      "对话",
      "产物",
      "目标",
      "系统文件",
      "记忆",
      "预定任务",
    ]);

    const capped = buildCommandPaletteResults({
      ...input,
      artifacts: Array.from({ length: 35 }, (_, idx) =>
        makeArtifact({ id: `art-${idx}`, title: `alpha ${idx}`, fileName: `${idx}.md` }),
      ),
    });
    expect(capped).toHaveLength(30);
  });
});

function jsonResponse(body: unknown, status = 200): Response {
  if (status === 204) return new Response(null, { status });
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" },
  });
}

function makeDeferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (reason?: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

function makeMessage(overrides: Partial<ChatMessageDto> = {}): ChatMessageDto {
  return {
    id: 1,
    threadId: "t-1",
    role: "assistant",
    content: "Hello",
    status: "complete",
    runId: null,
    replyToMessageId: null,
    replyTo: null,
    options: [],
    selectedOption: null,
    selectedOptionAt: null,
    attachments: [],
    reactions: [],
    inputTokens: 0,
    outputTokens: 0,
    createdAt: "2026-12-28T00:00:00.000Z",
    updatedAt: "2026-12-28T00:00:00.000Z",
    ...overrides,
  };
}

function makeRun(overrides: Partial<RunDto> = {}): RunDto {
  return {
    id: "run-1",
    threadId: "t-1",
    title: "Chat run",
    activitySummary: null,
    statusPhrase: null,
    summary: null,
    status: "queued",
    triggerMessageId: 10,
    routineId: null,
    runKind: "chat",
    error: null,
    inputTokens: 0,
    outputTokens: 0,
    createdAt: "2026-12-28T00:00:00.000Z",
    startedAt: null,
    completedAt: null,
    steps: [],
    ...overrides,
  };
}

function makeChatState(
  threadId: string,
  messages: ChatMessageDto[],
): MainChatStateResponse {
  return {
    thread: makeThread({ id: threadId, kind: threadId === "main" ? "main" : "side" }),
    messages,
    activeRun: null,
    latestRun: null,
    approvals: [],
    artifacts: [],
  };
}

describe("Ticket 04 v23 Slice 2: useThreadMessageActions decomposition", () => {
  it("tracks concurrent sendMessage counts and guards per-thread commandBusy", async () => {
    const send1 = makeDeferred<Response>();
    const send2 = makeDeferred<Response>();
    const cmdDeferred = makeDeferred<Response>();
    let sendCalls = 0;
    let cmdCalls = 0;

    vi.stubGlobal(
      "fetch",
      vi.fn((input: RequestInfo | URL, init?: RequestInit) => {
        const url = String(input);
        const method = init?.method ?? "GET";
        if (url === "/api/threads/t-1/messages" && method === "POST") {
          sendCalls += 1;
          return sendCalls === 1 ? send1.promise : send2.promise;
        }
        if (url === "/api/threads/t-1/commands" && method === "POST") {
          cmdCalls += 1;
          return cmdDeferred.promise;
        }
        return Promise.resolve(jsonResponse({}));
      }),
    );

    const { result } = renderHook(() => {
      const [state, setState] = useState<MainChatStateResponse | null>(
        makeChatState("t-1", []),
      );
      const [error, setError] = useState<string | null>(null);
      const actions = useThreadMessageActions({
        threadId: "t-1",
        state,
        setState,
        setError,
      });
      return { state, error, actions };
    });

    let p1!: Promise<boolean>;
    let p2!: Promise<boolean>;
    act(() => {
      p1 = result.current.actions.sendMessage("First");
      p2 = result.current.actions.sendMessage("Second");
    });
    expect(result.current.actions.sending).toBe(true);
    expect(sendCalls).toBe(2);

    await act(async () => {
      send1.resolve(
        jsonResponse({
          message: makeMessage({ id: 10, role: "owner", content: "First" }),
          run: makeRun({ id: "run-10", triggerMessageId: 10 }),
          steering: false,
        }),
      );
      expect(await p1).toBe(true);
    });
    expect(result.current.actions.sending).toBe(true);

    await act(async () => {
      send2.resolve(
        jsonResponse({
          message: makeMessage({ id: 11, role: "owner", content: "Second" }),
          run: makeRun({ id: "run-11", triggerMessageId: 11 }),
          steering: false,
        }),
      );
      expect(await p2).toBe(true);
    });
    expect(result.current.actions.sending).toBe(false);
    expect(result.current.state?.messages.map((m) => m.id)).toEqual([10, 11]);

    let cmd1!: Promise<boolean>;
    let cmd2!: Promise<boolean>;
    act(() => {
      cmd1 = result.current.actions.sendThreadCommand("/status");
      cmd2 = result.current.actions.sendThreadCommand("/compact");
    });
    expect(result.current.actions.commandBusy).toBe(true);
    expect(cmdCalls).toBe(1);
    expect(await cmd2).toBe(false);

    await act(async () => {
      cmdDeferred.resolve(
        jsonResponse({
          messages: [makeMessage({ id: 12, content: "Status ok" })],
        }),
      );
      expect(await cmd1).toBe(true);
    });
    expect(result.current.actions.commandBusy).toBe(false);
    expect(result.current.state?.messages.some((m) => m.id === 12)).toBe(true);
  });

  it("handles quick option optimistic rollback, reaction toggle locks, delete locks, and stale thread switch", async () => {
    const optDeferred = makeDeferred<Response>();
    const reactDeferred = makeDeferred<Response>();
    const deleteDeferred = makeDeferred<Response>();
    let optCalls = 0;
    let reactCalls = 0;
    let deleteCalls = 0;

    vi.stubGlobal(
      "fetch",
      vi.fn((input: RequestInfo | URL, init?: RequestInit) => {
        const url = String(input);
        const method = init?.method ?? "GET";
        if (url === "/api/threads/t-1/messages/5/selected-option" && method === "POST") {
          optCalls += 1;
          return optDeferred.promise;
        }
        if (url === "/api/threads/t-1/messages/5/reactions" && method === "POST") {
          reactCalls += 1;
          return reactDeferred.promise;
        }
        if (url === "/api/threads/t-1/messages/5" && method === "DELETE") {
          deleteCalls += 1;
          return deleteDeferred.promise;
        }
        if (url === "/api/threads/t-1/messages" && method === "POST") {
          return Promise.resolve(
            jsonResponse({
              message: makeMessage({ id: 9, role: "owner", content: "Option A" }),
              run: makeRun({ id: "run-9", triggerMessageId: 9 }),
              steering: false,
            }),
          );
        }
        return Promise.resolve(jsonResponse({}));
      }),
    );

    const initialMsg = makeMessage({
      id: 5,
      content: "Pick one",
      options: [{ label: "Option A", sendText: "Option A" }],
      selectedOption: null,
      reactions: [],
    });

    const { result, rerender } = renderHook(
      ({ threadId }: { threadId: string }) => {
        const [state, setState] = useState<MainChatStateResponse | null>(
          makeChatState(threadId, [initialMsg]),
        );
        const [error, setError] = useState<string | null>(null);
        const actions = useThreadMessageActions({
          threadId,
          state,
          setState,
          setError,
        });
        return { state, error, actions };
      },
      { initialProps: { threadId: "t-1" } },
    );

    let o1!: Promise<boolean>;
    let o2!: Promise<boolean>;
    act(() => {
      o1 = result.current.actions.answerQuickOption(5, "Option A");
      o2 = result.current.actions.answerQuickOption(5, "Option A");
    });
    expect(optCalls).toBe(1);
    expect(result.current.state?.messages[0]?.selectedOption).toBe("Option A");
    expect(await o2).toBe(false);

    await act(async () => {
      optDeferred.resolve(
        jsonResponse({ error: { message: "Option failed" } }, 500),
      );
      expect(await o1).toBe(false);
    });
    expect(result.current.state?.messages[0]?.selectedOption).toBeNull();
    expect(result.current.error).toBe("Option failed");

    let r1!: Promise<boolean>;
    let r2!: Promise<boolean>;
    act(() => {
      r1 = result.current.actions.toggleReaction(5, "👍");
      r2 = result.current.actions.toggleReaction(5, "👍");
    });
    expect(reactCalls).toBe(1);
    expect(await r2).toBe(false);

    // Switch thread before late reaction & delete settle
    let d1!: Promise<boolean>;
    let d2!: Promise<boolean>;
    act(() => {
      d1 = result.current.actions.deleteMessage(5);
      d2 = result.current.actions.deleteMessage(5);
    });
    expect(deleteCalls).toBe(1);
    expect(await d2).toBe(false);

    rerender({ threadId: "t-2" });
    await act(async () => {
      reactDeferred.resolve(
        jsonResponse({
          message: {
            ...initialMsg,
            reactions: [{ emoji: "👍", createdAt: "2026-12-28T00:00:00.000Z" }],
          },
        }),
      );
      deleteDeferred.resolve(jsonResponse(null, 204));
    });
    expect(await r1).toBe(false);
    expect(await d1).toBe(false);
    await waitFor(() => expect(result.current.state?.messages).toHaveLength(1));
  });
});

function makeMemorySettings(
  overrides: Partial<MemorySettingsResponse> = {},
): MemorySettingsResponse {
  return {
    autoExtract: true,
    embedding: {
      configured: false,
      provider: null,
      model: null,
    },
    ...overrides,
  };
}

function makeLocaleWrapper(locale: "zh-CN" | "en" = "en") {
  window.localStorage.setItem("muse.locale", locale);
  setCurrentLocale(locale);
  return function Wrapper({ children }: { children: React.ReactNode }) {
    return <LocaleProvider>{children}</LocaleProvider>;
  };
}

describe("Ticket 04 v23 Slice 3: useMemory and useMemoryImportExport decomposition", () => {
  it("handles CRUD, filtering, export download, and synchronous import file locking", async () => {
    const entry = makeMemory({ id: 1, content: "Alpha note", category: "fact", pinned: false });
    const fileTextDeferred = makeDeferred<string>();
    const fileTextSpy = vi.fn(() => fileTextDeferred.promise);
    const importDeferred = makeDeferred<Response>();
    let importCalls = 0;
    let createCalls = 0;

    vi.stubGlobal(
      "fetch",
      vi.fn((input: RequestInfo | URL, init?: RequestInit) => {
        const url = String(input);
        const method = init?.method ?? "GET";
        if (url === "/api/memories" && method === "GET") {
          return Promise.resolve(jsonResponse({ memories: [entry] }));
        }
        if (url === "/api/settings/memory" && method === "GET") {
          return Promise.resolve(jsonResponse(makeMemorySettings()));
        }
        if (url === "/api/memories" && method === "POST") {
          createCalls += 1;
          return Promise.resolve(
            jsonResponse({
              memory: makeMemory({ id: 2, content: "Created item", category: "goal", pinned: true }),
            }),
          );
        }
        if (url === "/api/memories/1" && method === "PUT") {
          const body = JSON.parse(String(init?.body ?? "{}")) as {
            content?: string;
            category?: MemoryDto["category"];
            pinned?: boolean;
          };
          return Promise.resolve(
            jsonResponse({
              memory: {
                ...entry,
                ...(body.content !== undefined ? { content: body.content } : {}),
                ...(body.category !== undefined ? { category: body.category } : {}),
                ...(body.pinned !== undefined ? { pinned: body.pinned } : {}),
              },
            }),
          );
        }
        if (url === "/api/memories/1" && method === "DELETE") {
          return Promise.resolve(jsonResponse(null, 204));
        }
        if (url === "/api/memories/export" && method === "GET") {
          return Promise.resolve(new Response("# Exported", { status: 200 }));
        }
        if (url === "/api/memories/import" && method === "POST") {
          importCalls += 1;
          return importDeferred.promise;
        }
        return Promise.resolve(jsonResponse({}));
      }),
    );

    const createObjectUrl = vi.fn(() => "blob:memory-test");
    const revokeObjectUrl = vi.fn();
    Object.defineProperty(URL, "createObjectURL", { value: createObjectUrl, configurable: true });
    Object.defineProperty(URL, "revokeObjectURL", { value: revokeObjectUrl, configurable: true });
    const clickSpy = vi
      .spyOn(HTMLAnchorElement.prototype, "click")
      .mockImplementation(() => undefined);

    const { result } = renderHook(() => useMemory(), {
      wrapper: makeLocaleWrapper("en"),
    });
    await waitFor(() => expect(result.current.loading).toBe(false));
    expect(result.current.visible).toHaveLength(1);

    const formEvent = { preventDefault: vi.fn() } as unknown as FormEvent<HTMLFormElement>;
    await act(async () => {
      await result.current.handleCreate(formEvent);
    });
    expect(result.current.notice).toEqual({
      kind: "error",
      text: "Enter memory content first.",
    });

    act(() => {
      result.current.setCreateContent("Created item");
      result.current.setCreateCategory("goal");
      result.current.setCreatePinned(true);
    });
    await act(async () => {
      await result.current.handleCreate(formEvent);
    });
    expect(createCalls).toBe(1);
    expect(result.current.memories).toHaveLength(2);
    expect(result.current.notice?.text).toBe("Memory added.");

    act(() => {
      result.current.setCategoryFilter("goal");
    });
    expect(result.current.visible.map((m) => m.id)).toEqual([2]);
    act(() => {
      result.current.setCategoryFilter("");
    });

    await act(async () => {
      await result.current.handleTogglePin(entry);
    });
    expect(result.current.notice?.text).toBe("Memory pinned to the core profile.");

    act(() => {
      result.current.beginEdit(entry);
      result.current.setEditContent("Alpha updated");
    });
    await act(async () => {
      await result.current.handleSaveEdit(entry.id);
    });
    expect(result.current.editingId).toBeNull();
    expect(result.current.notice?.text).toBe("Memory updated.");

    act(() => {
      result.current.beginEdit(entry);
    });
    await act(async () => {
      await result.current.handleDelete(entry);
    });
    expect(result.current.editingId).toBeNull();
    expect(result.current.notice?.text).toBe("Memory permanently forgotten.");

    await act(async () => {
      await result.current.handleExport();
    });
    expect(createObjectUrl).toHaveBeenCalledTimes(1);
    expect(clickSpy).toHaveBeenCalledTimes(1);
    expect(revokeObjectUrl).toHaveBeenCalledWith("blob:memory-test");
    expect(result.current.notice?.text).toBe("Memory library exported as Markdown.");

    await act(async () => {
      await result.current.importMarkdown("   ");
    });
    expect(result.current.notice).toEqual({
      kind: "error",
      text: "Paste Markdown to import.",
    });

    const file = new File(["- Item"], "mem.md", { type: "text/markdown" });
    Object.defineProperty(file, "text", { value: fileTextSpy });
    act(() => {
      void result.current.handleImportFile(file);
      void result.current.handleImportFile(file);
      void result.current.importMarkdown("- Blocked");
    });
    expect(fileTextSpy).toHaveBeenCalledTimes(1);
    expect(result.current.busy).toBe(true);

    const importResp: MemoryImportResponse = { imported: 1, skipped: 0, total: 2 };
    await act(async () => {
      fileTextDeferred.resolve("- Item");
      importDeferred.resolve(jsonResponse(importResp));
    });
    await waitFor(() => expect(result.current.busy).toBe(false));
    expect(importCalls).toBe(1);
    expect(result.current.notice?.text).toBe(
      "Imported 1 memories (0 duplicates skipped).",
    );
  });

  it("localizes load and import errors once in zh-CN", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn((input: RequestInfo | URL) => {
        const url = String(input);
        if (url === "/api/memories") {
          return Promise.resolve(jsonResponse({ memories: [] }));
        }
        return Promise.resolve(
          jsonResponse({ error: { message: "Unable to load Memory settings." } }, 500),
        );
      }),
    );

    const { result } = renderHook(() => useMemory(), {
      wrapper: makeLocaleWrapper("zh-CN"),
    });
    await waitFor(() => expect(result.current.loading).toBe(false));
    expect(result.current.notice?.text).toBe("无法加载记忆设置。");

    const badFile = new File(["x"], "bad.md", { type: "text/markdown" });
    Object.defineProperty(badFile, "text", {
      value: vi.fn(() => Promise.reject("boom")),
    });
    await act(async () => {
      await result.current.handleImportFile(badFile);
    });
    expect(result.current.notice?.text).toBe("出现了一些问题");
  });
});

describe("Ticket 04 v23 Slice 4: ChatMessageBubble and ChatMessageActions decomposition", () => {
  it("hides empty failed assistant messages and renders interrupted notice when content exists", () => {
    const callbacks = {
      onQuickOption: vi.fn(),
      onReply: vi.fn(),
      onCopy: vi.fn(),
      onToggleReaction: vi.fn(),
      onDeleteMessage: vi.fn(),
      onJumpToMessage: vi.fn(),
    };
    const Wrapper = makeLocaleWrapper("en");
    const emptyFail = render(
      <Wrapper>
        <ChatMessageBubble
          message={makeMessage({ role: "assistant", status: "failed", content: "" })}
          groupPosition="single"
          sending={false}
          copied={false}
          highlighted={false}
          showUsage={false}
          {...callbacks}
        />
      </Wrapper>,
    );
    expect(emptyFail.queryByTestId("chat-message")).toBeNull();
    emptyFail.unmount();

    render(
      <Wrapper>
        <ChatMessageBubble
          message={makeMessage({
            role: "assistant",
            status: "failed",
            content: "Partial output",
          })}
          groupPosition="single"
          sending={false}
          copied={false}
          highlighted={true}
          showUsage={false}
          {...callbacks}
        />
      </Wrapper>,
    );
    expect(screen.getByTestId("chat-message").getAttribute("data-highlighted")).toBe("true");
    expect(screen.getByText("Response interrupted")).toBeTruthy();
  });

  it("supports reactions, reply quote jump, artifacts, token stats, copied Badge, and more-menu actions", () => {
    const callbacks = {
      onQuickOption: vi.fn(),
      onReply: vi.fn(),
      onCopy: vi.fn(),
      onToggleReaction: vi.fn(),
      onDeleteMessage: vi.fn(),
      onJumpToMessage: vi.fn(),
      onOpenArtifact: vi.fn(),
      onDeleteArtifact: vi.fn(),
    };
    const artifact = makeArtifact({ id: "art-9", title: "Spec Doc", fileName: "spec.md" });
    const message = makeMessage({
      id: 42,
      role: "assistant",
      status: "complete",
      content: "Here is the summary",
      replyToMessageId: 7,
      replyTo: { id: 7, role: "owner", content: "Summarize it" },
      reactions: [{ emoji: "👍", createdAt: "2026-12-28T00:00:00.000Z" }],
      options: [{ label: "Continue", sendText: "Continue please" }],
      inputTokens: 1200,
      outputTokens: 350,
    });
    const Wrapper = makeLocaleWrapper("en");

    const { rerender } = render(
      <Wrapper>
        <ChatMessageBubble
          message={message}
          groupPosition="single"
          sending={false}
          copied={true}
          highlighted={false}
          showUsage={true}
          artifacts={[artifact]}
          {...callbacks}
        />
      </Wrapper>,
    );

    expect(screen.getByTestId("copy-feedback").textContent).toContain("Copied");
    expect(screen.getByTestId("message-token-stats").textContent).toContain("in /");
    expect(screen.getByTestId("chat-artifact-card")).toBeTruthy();

    fireEvent.click(screen.getByTestId("message-reply-quote"));
    expect(callbacks.onJumpToMessage).toHaveBeenCalledWith(7);

    fireEvent.click(screen.getByTestId("message-reaction-pill"));
    expect(callbacks.onToggleReaction).toHaveBeenCalledWith(42, "👍");

    // Assistant exposes reaction trigger
    expect(screen.getByRole("button", { name: "Leave a reaction" })).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: "More options" }));
    expect(screen.getByTestId("message-more-menu")).toBeTruthy();
    fireEvent.click(screen.getByTestId("message-menu-delete"));
    expect(callbacks.onDeleteMessage).toHaveBeenCalledWith(42);

    // Owner hides reaction trigger and streaming disables delete
    rerender(
      <Wrapper>
        <ChatMessageBubble
          message={{ ...message, role: "owner", status: "streaming" }}
          groupPosition="single"
          sending={false}
          copied={false}
          highlighted={false}
          showUsage={false}
          {...callbacks}
        />
      </Wrapper>,
    );
    expect(screen.queryByRole("button", { name: "Leave a reaction" })).toBeNull();
    expect(screen.queryByTestId("copy-feedback")).toBeNull();
    expect(screen.queryByTestId("message-token-stats")).toBeNull();
  });
});
