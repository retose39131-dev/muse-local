import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { SystemFileEntryDto } from "@muse/shared";
import { LocaleProvider } from "../lib/i18n";
import { LibraryView } from "../components/views/library-view";
import { SystemFilesWorkspace } from "../components/views/system-files-workspace";

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(body === null ? null : JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" },
  });
}

class FakeWebSocket {
  static instances: FakeWebSocket[] = [];
  url: string;
  readyState = 1;
  onopen: (() => void) | null = null;
  onmessage: ((event: { data: string }) => void) | null = null;
  onerror: (() => void) | null = null;
  onclose: (() => void) | null = null;

  constructor(url: string) {
    this.url = url;
    FakeWebSocket.instances.push(this);
  }

  close() {
    this.readyState = 3;
  }
}

const NOW = "2026-12-27T09:00:00.000Z";

const COMPLEX_MARKDOWN = [
  "# 年度计划",
  "",
  "包含 **粗体**、*斜体*、`行内代码` 与 [文档链接](https://example.com/docs)。",
  "",
  "## 重点事项",
  "",
  "> 第一行引用",
  "> 第二行引用",
  "",
  "```ts",
  "const answer = 42;",
  "",
  "console.log(answer);",
  "```",
  "",
  "| 名称 | 状态 | 备注 |",
  "| --- | --- | --- |",
  "| 文档 | 完成 | 已审核 |",
  "| 发布 | 进行中 | 等待确认 |",
  "",
  "- 第一项",
  "- 第二项",
  "",
  "1. 步骤一",
  "2. 步骤二",
  "",
  "### 收尾",
  "",
  "结束段落。",
].join("\n");

const NOTE_ENTRY: SystemFileEntryDto = {
  name: "notes.md",
  path: "notes.md",
  kind: "file",
  size: 128,
  updatedAt: NOW,
  description: "周末发布计划摘要",
  editable: true,
  isCore: false,
};

const SOUL_ENTRY: SystemFileEntryDto = {
  name: "SOUL.md",
  path: "SOUL.md",
  kind: "file",
  size: 128,
  updatedAt: NOW,
  description: "人格与行为边界",
  editable: true,
  isCore: true,
};

function contentResponse(
  entry: SystemFileEntryDto,
  content: string,
) {
  return {
    name: entry.name,
    path: entry.path,
    kind: "file",
    content,
    isBinary: false,
    mimeType: "text/markdown",
    size: content.length,
    truncated: false,
    updatedAt: entry.updatedAt,
    description: entry.description,
    editable: entry.editable,
    isCore: entry.isCore,
  };
}

function threadResponse(overrides: Record<string, unknown> = {}) {
  return {
    id: "side-doc-1",
    kind: "side",
    title: "讨论：notes.md",
    pinned: false,
    titleManuallySet: true,
    archived: false,
    lastReadAt: null,
    unreadCount: 0,
    createdAt: NOW,
    updatedAt: NOW,
    ...overrides,
  };
}

function stubWorkspaceApi(options: {
  entry: SystemFileEntryDto;
  content: string;
  savedBodies: Array<{ path: string; content: string }>;
  putGate?: Promise<void>;
  onCreateThread?: () => void;
  onMessage?: (body: { content: string }) => void;
}) {
  const { entry, savedBodies, putGate } = options;
  const thread = threadResponse({ title: `讨论：${entry.name}` });
  vi.stubGlobal("WebSocket", FakeWebSocket as unknown as typeof WebSocket);
  vi.stubGlobal(
    "fetch",
    vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      const method = init?.method ?? "GET";
      const body = typeof init?.body === "string" ? init.body : undefined;
      if (url === "/api/system-files") {
        return jsonResponse({ files: [entry] });
      }
      if (url.startsWith("/api/system-files/content") && method === "GET") {
        return jsonResponse(contentResponse(entry, options.content));
      }
      if (url === "/api/system-files/content" && method === "PUT") {
        const parsed = JSON.parse(body ?? "{}") as {
          path: string;
          content: string;
        };
        savedBodies.push({ path: parsed.path, content: parsed.content });
        if (putGate) await putGate;
        return jsonResponse(contentResponse(entry, parsed.content));
      }
      if (url === "/api/threads" && method === "POST") {
        options.onCreateThread?.();
        return jsonResponse({ thread }, 201);
      }
      if (url === `/api/threads/${thread.id}` && method === "GET") {
        return jsonResponse({
          thread,
          messages: [],
          activeRun: null,
          latestRun: null,
          approvals: [],
          artifacts: [],
        });
      }
      if (url === `/api/threads/${thread.id}/messages` && method === "POST") {
        const parsed = JSON.parse(body ?? "{}") as { content: string };
        options.onMessage?.(parsed);
        return jsonResponse(
          {
            message: {
              id: 1,
              threadId: thread.id,
              role: "owner",
              content: parsed.content,
              status: "complete",
              runId: "run-doc-1",
              inputTokens: 0,
              outputTokens: 0,
              options: [],
              selectedOption: null,
              selectedOptionAt: null,
              replyToMessageId: null,
              replyTo: null,
              reactions: [],
              createdAt: NOW,
              updatedAt: NOW,
            },
            run: {
              id: "run-doc-1",
              threadId: thread.id,
              title: "讨论",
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
              createdAt: NOW,
              startedAt: null,
              completedAt: null,
            },
            steering: false,
          },
          201,
        );
      }
      return jsonResponse({ error: { message: "not found" } }, 404);
    }),
  );
}

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  FakeWebSocket.instances = [];
  window.localStorage.clear();
  window.history.replaceState({}, "", "/");
});

describe("Ticket 05 fullscreen DocumentEditor docked discussion parity", () => {
  it("toggles a 378px side chat pane from LibraryView system files without closing the editor or losing unsaved drafts", async () => {
    const savedBodies: Array<{ path: string; content: string }> = [];
    let createdThreads = 0;
    stubWorkspaceApi({
      entry: NOTE_ENTRY,
      content: COMPLEX_MARKDOWN,
      savedBodies,
      onCreateThread: () => {
        createdThreads += 1;
      },
    });
    render(
      <LocaleProvider>
        <LibraryView
          filter="system"
          systemFiles={{ openFilePath: "notes.md" }}
        />
      </LocaleProvider>,
    );

    const editor = await screen.findByTestId("document-editor");
    const header = screen.getByTestId("document-editor-header");
    expect(Math.round(header.getBoundingClientRect().height)).toBe(60);
    expect(screen.getByTestId("document-title").textContent).toBe("notes.md");

    const toggle = screen.getByTestId("document-toggle-side-chat");
    expect(toggle.getAttribute("aria-label")).toBe("打开并排聊天");
    expect(toggle.getAttribute("aria-pressed")).toBe("false");
    expect(header.contains(toggle)).toBe(true);

    const surface = screen.getByTestId("document-editor-content");
    surface.innerHTML += "<p>未保存草稿段落</p>";
    fireEvent.input(surface);
    await waitFor(() =>
      expect(screen.getByTestId("document-save-status").textContent).toBe(
        "未保存",
      ),
    );

    fireEvent.click(toggle);
    const pane = await screen.findByTestId("chat-dock-pane");
    await waitFor(() => expect(createdThreads).toBe(1));
    expect(toggle.getAttribute("aria-pressed")).toBe("true");
    expect(screen.getByTestId("document-editor")).toBe(editor);
    expect(surface.isConnected).toBe(true);
    expect(surface.innerHTML).toContain("未保存草稿段落");
    expect(screen.getByTestId("document-save-status").textContent).toBe(
      "未保存",
    );

    await waitFor(() =>
      expect(Math.round(pane.getBoundingClientRect().width)).toBe(378),
    );
    const paneRect = pane.getBoundingClientRect();
    const editorRect = editor.getBoundingClientRect();
    expect(getComputedStyle(pane).position).toBe("static");
    expect(paneRect.right).toBeLessThanOrEqual(editorRect.left + 1);
    expect(within(pane).getByTestId("dock-quote-title").textContent).toBe(
      "notes.md",
    );
    expect(within(pane).getByTestId("dock-quote-snippet").textContent).toContain(
      "周末发布计划摘要",
    );

    fireEvent.click(within(pane).getByTestId("dock-ignore-quote"));
    await waitFor(() =>
      expect(screen.queryByTestId("dock-reply-context")).toBeNull(),
    );
    expect(screen.getByTestId("chat-dock-pane")).toBe(pane);
    await waitFor(() =>
      expect(Math.round(pane.getBoundingClientRect().width)).toBe(378),
    );
    const composer = pane.querySelector("textarea");
    expect(composer).toBeTruthy();
    expect((composer as HTMLTextAreaElement).disabled).toBe(false);

    fireEvent.click(toggle);
    await waitFor(() =>
      expect(screen.queryByTestId("chat-dock-pane")).toBeNull(),
    );
    expect(toggle.getAttribute("aria-pressed")).toBe("false");
    expect(screen.getByTestId("document-editor")).toBe(editor);
    expect(screen.getByTestId("document-editor-content")).toBe(surface);
    expect(surface.innerHTML).toContain("未保存草稿段落");
  });

  it("autosaves with a safe debounce, clearly reports save status and keeps lossless Markdown roundtrips", async () => {
    const savedBodies: Array<{ path: string; content: string }> = [];
    let releasePut!: () => void;
    const putGate = new Promise<void>((resolve) => {
      releasePut = resolve;
    });
    stubWorkspaceApi({
      entry: NOTE_ENTRY,
      content: COMPLEX_MARKDOWN,
      savedBodies,
      putGate,
    });

    render(
      <LocaleProvider>
        <SystemFilesWorkspace openFilePath="notes.md" />
      </LocaleProvider>,
    );

    const surface = await screen.findByTestId("document-editor-content");
    expect(surface.querySelector("pre code")?.textContent).toContain(
      "const answer = 42;",
    );
    expect(surface.querySelector("table")?.textContent).toContain("文档");
    expect(surface.querySelector("blockquote")?.textContent).toContain(
      "第一行引用",
    );
    expect(surface.querySelector("a")?.getAttribute("href")).toBe(
      "https://example.com/docs",
    );

    surface.innerHTML += "<p>自动保存段落</p>";
    fireEvent.input(surface);
    const status = screen.getByTestId("document-save-status");
    expect(status.textContent).toBe("未保存");

    await waitFor(() => expect(savedBodies).toHaveLength(1), {
      timeout: 3_500,
    });
    await waitFor(() =>
      expect(status.textContent).toBe("正在保存…"),
    );
    expect(savedBodies[0]?.path).toBe("notes.md");
    const autosaved = savedBodies[0]?.content ?? "";
    expect(autosaved).toContain("```ts\nconst answer = 42;\n\nconsole.log(answer);\n```");
    expect(autosaved).toContain("> 第一行引用\n> 第二行引用");
    expect(autosaved).toContain("| 名称 | 状态 | 备注 |");
    expect(autosaved).toContain("[文档链接](https://example.com/docs)");
    expect(autosaved).toContain("- 第一项\n- 第二项");
    expect(autosaved).toContain("1. 步骤一\n2. 步骤二");
    expect(autosaved).toContain("**粗体**");
    expect(autosaved).toContain("自动保存段落");

    releasePut();
    await waitFor(() => expect(status.textContent).toBe("已保存"));

    surface.innerHTML += "<p>手动保存段落</p>";
    fireEvent.input(surface);
    expect(status.textContent).toBe("未保存");
    fireEvent.keyDown(window, { key: "s", ctrlKey: true });
    await waitFor(() => expect(savedBodies).toHaveLength(2), {
      timeout: 1_000,
    });
    const manual = savedBodies[1]?.content ?? "";
    expect(manual).toContain("自动保存段落");
    expect(manual).toContain("手动保存段落");
    expect(manual).toContain("```ts\nconst answer = 42;");
    expect(manual).toContain("| 发布 | 进行中 | 等待确认 |");
    await waitFor(() => expect(status.textContent).toBe("已保存"));
  });

  it("exposes the side chat toggle and more-actions menu in direct SystemFilesWorkspace core file editing", async () => {
    stubWorkspaceApi({
      entry: SOUL_ENTRY,
      content: "# SOUL\n\n保持准确与克制。",
      savedBodies: [],
    });
    render(
      <LocaleProvider>
        <SystemFilesWorkspace openFilePath="SOUL.md" />
      </LocaleProvider>,
    );
    await screen.findByTestId("document-editor");
    const toggle = screen.getByTestId("document-toggle-side-chat");
    expect(toggle.getAttribute("aria-label")).toBe("打开并排聊天");
    fireEvent.click(screen.getByTestId("document-more-menu"));
    expect(screen.getByTestId("document-menu-source")).toBeTruthy();
    expect(screen.getByTestId("document-menu-save")).toBeTruthy();
    expect(screen.getByTestId("document-menu-download")).toBeTruthy();
  });
});
