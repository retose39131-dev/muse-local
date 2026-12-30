import { useState, type FormEvent } from "react";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type {
  ArtifactDto,
  ChatMessageDto,
  MainChatStateResponse,
  MemoryDto,
  MemorySettingsResponse,
  RunDto,
  ThreadDto,
} from "@muse/shared";
import { ChatMessageBubble } from "../src/components/views/main-chat/chat-message-bubble";
import { useMemory } from "../src/hooks/use-memory";
import { useThreadMessageActions } from "../src/hooks/use-thread-message-actions";
import { buildCommandPaletteResults } from "../src/lib/command-palette-results";
import { LocaleProvider, useI18n } from "../src/lib/i18n";

function jsonResponse(body: unknown, status = 200): Response {
  if (status === 204) return new Response(null, { status });
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" },
  });
}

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
    triggerMessageId: 1,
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

function makeArtifact(overrides: Partial<ArtifactDto> = {}): ArtifactDto {
  return {
    id: "art-1",
    threadId: "t-1",
    runId: null,
    title: "Alpha artifact",
    kind: "markdown",
    mimeType: "text/markdown",
    fileName: "alpha.md",
    size: 64,
    createdAt: "2026-12-28T00:00:00.000Z",
    ...overrides,
  };
}

function makeMemory(overrides: Partial<MemoryDto> = {}): MemoryDto {
  return {
    id: 1,
    content: "Browser memory",
    category: "fact",
    pinned: false,
    sourceThreadId: null,
    sourceRunId: null,
    hasEmbedding: false,
    createdAt: "2026-12-28T00:00:00.000Z",
    updatedAt: "2026-12-28T00:00:00.000Z",
    ...overrides,
  };
}

function makeMemorySettings(): MemorySettingsResponse {
  return {
    autoExtract: true,
    embedding: {
      configured: false,
      provider: null,
      model: null,
    },
  };
}

function LocaleSwitchButton({ target }: { target: "zh-CN" | "en" }) {
  const { setLocale } = useI18n();
  return (
    <button
      type="button"
      data-testid={`switch-${target}`}
      onClick={() => setLocale(target)}
    >
      {target}
    </button>
  );
}

function BubbleHarness({
  initialMessage,
  onJump,
  onDelete,
  onReply,
}: {
  initialMessage: ChatMessageDto;
  onJump: (id: number) => void;
  onDelete: (id: number) => void;
  onReply: (message: ChatMessageDto) => void;
}) {
  const [message, setMessage] = useState(initialMessage);
  const [copied, setCopied] = useState(false);

  return (
    <div>
      <LocaleSwitchButton target="en" />
      <LocaleSwitchButton target="zh-CN" />
      <ChatMessageBubble
        message={message}
        groupPosition="single"
        sending={false}
        copied={copied}
        highlighted={false}
        showUsage={true}
        artifacts={[makeArtifact()]}
        onQuickOption={() => undefined}
        onReply={onReply}
        onCopy={() => setCopied(true)}
        onToggleReaction={(_id, emoji) => {
          setMessage((current) => {
            const exists = current.reactions.some((r) => r.emoji === emoji);
            return {
              ...current,
              reactions: exists
                ? current.reactions.filter((r) => r.emoji !== emoji)
                : [
                    ...current.reactions,
                    { emoji, createdAt: "2026-12-28T00:00:00.000Z" },
                  ],
            };
          });
        }}
        onDeleteMessage={onDelete}
        onJumpToMessage={onJump}
      />
    </div>
  );
}

function MemoryHarness() {
  const memory = useMemory();
  return (
    <div>
      <LocaleSwitchButton target="en" />
      <LocaleSwitchButton target="zh-CN" />
      <p data-testid="mem-loading">{String(memory.loading)}</p>
      <p data-testid="mem-count">{memory.memories.length}</p>
      <p data-testid="mem-notice">{memory.notice?.text ?? ""}</p>
      <input
        data-testid="mem-input"
        value={memory.createContent}
        onChange={(e) => memory.setCreateContent(e.target.value)}
      />
      <button
        type="button"
        data-testid="mem-add"
        onClick={() => {
          const fakeEvent = {
            preventDefault: () => undefined,
          } as unknown as FormEvent<HTMLFormElement>;
          void memory.handleCreate(fakeEvent);
        }}
      >
        Add
      </button>
      <button
        type="button"
        data-testid="mem-export"
        onClick={() => void memory.handleExport()}
      >
        Export
      </button>
      <button
        type="button"
        data-testid="mem-import-file"
        onClick={() => {
          const f = new File(["- From file"], "m.md", { type: "text/markdown" });
          void memory.handleImportFile(f);
        }}
      >
        Import
      </button>
    </div>
  );
}

function ThreadAndPaletteHarness({ onSelectThread }: { onSelectThread: (id: string) => void }) {
  const { t, locale } = useI18n();
  const [state, setState] = useState<MainChatStateResponse | null>({
    thread: makeThread({ id: "t-1" }),
    messages: [
      makeMessage({
        id: 5,
        content: "Choose",
        options: [{ label: "Yes", sendText: "Yes" }],
        selectedOption: null,
        reactions: [],
      }),
    ],
    activeRun: null,
    latestRun: null,
    approvals: [],
    artifacts: [],
  });
  const [error, setError] = useState<string | null>(null);
  const actions = useThreadMessageActions({
    threadId: "t-1",
    state,
    setState,
    setError,
  });
  const results = buildCommandPaletteResults({
    query: "alpha",
    threads: [makeThread({ id: "th-alpha", title: "Alpha thread" })],
    artifacts: [makeArtifact()],
    goals: [],
    systemFiles: [],
    memories: [],
    routines: [],
    locale,
    t,
    actions: {
      onClose: () => undefined,
      onSelectThread,
      onOpenSystemFile: () => undefined,
      onOpenArtifact: () => undefined,
      onOpenGoal: () => undefined,
      onOpenRoutine: () => undefined,
      onOpenMemory: () => undefined,
    },
  });

  return (
    <div>
      <p data-testid="selected-opt">{state?.messages[0]?.selectedOption ?? "none"}</p>
      <p data-testid="action-error">{error ?? ""}</p>
      <p data-testid="reactions-count">{state?.messages[0]?.reactions.length ?? 0}</p>
      <button
        type="button"
        data-testid="pick-opt"
        onClick={() => void actions.answerQuickOption(5, "Yes")}
      >
        Pick
      </button>
      <button
        type="button"
        data-testid="toggle-react"
        onClick={() => void actions.toggleReaction(5, "👍")}
      >
        React
      </button>
      {results.map((item) => (
        <button
          key={item.id}
          type="button"
          data-testid={`palette-${item.id}`}
          onClick={item.action}
        >
          {item.title}
        </button>
      ))}
    </div>
  );
}

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  window.localStorage.clear();
});

describe("Ticket 04 v23 Web four-module decomposition (browser)", () => {
  it("opens EmojiPicker and Radix FloatingMenu on ChatMessageBubble and handles copy/reply/delete/jump", async () => {
    const onJump = vi.fn();
    const onDelete = vi.fn();
    const onReply = vi.fn();
    window.localStorage.setItem("muse.locale", "en");

    render(
      <LocaleProvider>
        <BubbleHarness
          initialMessage={makeMessage({
            id: 42,
            role: "assistant",
            content: "Browser bubble body",
            replyToMessageId: 7,
            replyTo: { id: 7, role: "owner", content: "Original quote" },
            inputTokens: 500,
            outputTokens: 120,
          })}
          onJump={onJump}
          onDelete={onDelete}
          onReply={onReply}
        />
      </LocaleProvider>,
    );

    fireEvent.click(screen.getByTestId("message-reply-quote"));
    expect(onJump).toHaveBeenCalledWith(7);

    // Add and remove reaction via real EmojiPicker popover
    fireEvent.click(screen.getByRole("button", { name: "Leave a reaction" }));
    fireEvent.click(await screen.findByRole("button", { name: "👍" }));
    expect(await screen.findByTestId("message-reaction-pill")).toBeTruthy();
    fireEvent.click(screen.getByTestId("message-reaction-pill"));
    await waitFor(() =>
      expect(screen.queryByTestId("message-reaction-pill")).toBeNull(),
    );

    // Open Radix FloatingMenu for copy, reply, delete
    fireEvent.click(screen.getByRole("button", { name: "More options" }));
    fireEvent.click(await screen.findByTestId("message-menu-copy"));
    expect(await screen.findByTestId("copy-feedback")).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: "More options" }));
    fireEvent.click(await screen.findByTestId("message-menu-reply"));
    expect(onReply).toHaveBeenCalledTimes(1);

    fireEvent.click(screen.getByRole("button", { name: "More options" }));
    fireEvent.click(await screen.findByTestId("message-menu-delete"));
    expect(onDelete).toHaveBeenCalledWith(42);

    // Switch locale to zh-CN
    fireEvent.click(screen.getByTestId("switch-zh-CN"));
    expect(screen.getByTestId("copy-feedback").textContent).toContain("已复制");
  });

  it("disables delete in ChatMessageBubble menu when streaming", async () => {
    window.localStorage.setItem("muse.locale", "en");
    const onDelete = vi.fn();
    render(
      <LocaleProvider>
        <BubbleHarness
          initialMessage={makeMessage({
            id: 43,
            role: "owner",
            status: "streaming",
            content: "Streaming text",
          })}
          onJump={vi.fn()}
          onDelete={onDelete}
          onReply={vi.fn()}
        />
      </LocaleProvider>,
    );

    fireEvent.click(screen.getByRole("button", { name: "More options" }));
    const deleteItem = await screen.findByTestId("message-menu-delete");
    expect(deleteItem.getAttribute("data-disabled")).not.toBeNull();
    fireEvent.click(deleteItem);
    expect(onDelete).not.toHaveBeenCalled();
  });

  it("runs useMemory CRUD, export, and file import in real Chromium", async () => {
    window.localStorage.setItem("muse.locale", "en");
    vi.stubGlobal(
      "fetch",
      vi.fn((input: RequestInfo | URL, init?: RequestInit) => {
        const url = String(input);
        const method = init?.method ?? "GET";
        if (url === "/api/memories" && method === "GET") {
          return Promise.resolve(jsonResponse({ memories: [makeMemory()] }));
        }
        if (url === "/api/settings/memory" && method === "GET") {
          return Promise.resolve(jsonResponse(makeMemorySettings()));
        }
        if (url === "/api/memories" && method === "POST") {
          return Promise.resolve(
            jsonResponse({
              memory: makeMemory({ id: 2, content: "Created in browser" }),
            }),
          );
        }
        if (url === "/api/memories/export" && method === "GET") {
          return Promise.resolve(new Response("# Mem", { status: 200 }));
        }
        if (url === "/api/memories/import" && method === "POST") {
          return Promise.resolve(
            jsonResponse({ imported: 1, skipped: 0, total: 3 }),
          );
        }
        return Promise.resolve(jsonResponse({}));
      }),
    );

    const clickSpy = vi
      .spyOn(HTMLAnchorElement.prototype, "click")
      .mockImplementation(() => undefined);

    render(
      <LocaleProvider>
        <MemoryHarness />
      </LocaleProvider>,
    );
    await waitFor(() =>
      expect(screen.getByTestId("mem-loading").textContent).toBe("false"),
    );

    fireEvent.change(screen.getByTestId("mem-input"), {
      target: { value: "Created in browser" },
    });
    fireEvent.click(screen.getByTestId("mem-add"));
    await waitFor(() =>
      expect(screen.getByTestId("mem-count").textContent).toBe("2"),
    );
    expect(screen.getByTestId("mem-notice").textContent).toBe("Memory added.");

    fireEvent.click(screen.getByTestId("mem-export"));
    await waitFor(() =>
      expect(screen.getByTestId("mem-notice").textContent).toBe(
        "Memory library exported as Markdown.",
      ),
    );
    expect(clickSpy).toHaveBeenCalledTimes(1);

    fireEvent.click(screen.getByTestId("mem-import-file"));
    await waitFor(() =>
      expect(screen.getByTestId("mem-notice").textContent).toBe(
        "Imported 1 memories (0 duplicates skipped).",
      ),
    );
  });

  it("handles useThreadMessageActions rollback/reaction and Command Palette actions in browser", async () => {
    window.localStorage.setItem("muse.locale", "en");
    const onSelectThread = vi.fn();
    vi.stubGlobal(
      "fetch",
      vi.fn((input: RequestInfo | URL, init?: RequestInit) => {
        const url = String(input);
        const method = init?.method ?? "GET";
        if (url === "/api/threads/t-1/messages/5/selected-option" && method === "POST") {
          return Promise.resolve(
            jsonResponse({ error: { message: "Denied option" } }, 500),
          );
        }
        if (url === "/api/threads/t-1/messages/5/reactions" && method === "POST") {
          return Promise.resolve(
            jsonResponse({
              message: makeMessage({
                id: 5,
                content: "Choose",
                options: [{ label: "Yes", sendText: "Yes" }],
                reactions: [{ emoji: "👍", createdAt: "2026-12-28T00:00:00.000Z" }],
              }),
            }),
          );
        }
        if (url === "/api/threads/t-1/messages" && method === "POST") {
          return Promise.resolve(
            jsonResponse({
              message: makeMessage({ id: 9, role: "owner", content: "Yes" }),
              run: makeRun({ id: "run-9", triggerMessageId: 9 }),
              steering: false,
            }),
          );
        }
        return Promise.resolve(jsonResponse({}));
      }),
    );

    render(
      <LocaleProvider>
        <ThreadAndPaletteHarness onSelectThread={onSelectThread} />
      </LocaleProvider>,
    );

    fireEvent.click(screen.getByTestId("pick-opt"));
    await waitFor(() =>
      expect(screen.getByTestId("action-error").textContent).toBe("Denied option"),
    );
    expect(screen.getByTestId("selected-opt").textContent).toBe("none");

    fireEvent.click(screen.getByTestId("toggle-react"));
    await waitFor(() =>
      expect(screen.getByTestId("reactions-count").textContent).toBe("1"),
    );

    fireEvent.click(screen.getByTestId("palette-thread-th-alpha"));
    expect(onSelectThread).toHaveBeenCalledWith("th-alpha");
  });
});
