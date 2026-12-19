import { act, fireEvent, render, renderHook, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { ReactNode } from "react";
import type { SystemFileEntryDto } from "@muse/shared";
import { LocaleProvider } from "../src/lib/i18n";
import { useSystemFiles } from "../src/hooks/use-system-files";
import { SystemFilesWorkspace } from "../src/components/views/system-files-workspace";

function wrapper({ children }: { children: ReactNode }) {
  return <LocaleProvider>{children}</LocaleProvider>;
}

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

  emit(payload: unknown) {
    this.onmessage?.({ data: JSON.stringify(payload) });
  }
}

const CORE: SystemFileEntryDto = {
  name: "HEARTBEAT.md",
  path: "HEARTBEAT.md",
  kind: "file",
  size: 12,
  updatedAt: "2026-12-18T05:00:00.000Z",
  description: "巡检清单",
  editable: true,
  isCore: true,
};

const NOTE: SystemFileEntryDto = {
  name: "notes.md",
  path: "notes.md",
  kind: "file",
  size: 6,
  updatedAt: null,
  description: null,
  editable: true,
  isCore: false,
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

const COMPLEX_MARKDOWN = [
  "# 发布计划",
  "",
  "含 **粗体**、*斜体*、`行内代码` 与 [文档链接](https://example.com/docs)。",
  "",
  "> 第一行引用",
  "> 第二行引用",
  "",
  "```ts",
  "const answer = 42;",
  "```",
  "",
  "| 名称 | 状态 |",
  "| --- | --- |",
  "| 文档 | 完成 |",
  "",
  "- 第一项",
  "- 第二项",
  "",
  "1. 步骤一",
  "2. 步骤二",
].join("\n");

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  FakeWebSocket.instances = [];
  window.localStorage.clear();
});

describe("Ticket 28 System Files workspace", () => {
  it("creates workspace files, confirms deletes and protects core System Files", async () => {
    let files: SystemFileEntryDto[] = [CORE, NOTE];
    const contents = new Map<string, string>([
      ["HEARTBEAT.md", "# HEARTBEAT\n\nNotes"],
      ["notes.md", "# notes"],
    ]);
    const calls: Array<{ method: string; url: string; body?: string }> = [];
    vi.stubGlobal("WebSocket", FakeWebSocket as unknown as typeof WebSocket);
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = String(input);
        const method = init?.method ?? "GET";
        const body = typeof init?.body === "string" ? init.body : undefined;
        calls.push({ method, url, body });
        if (url === "/api/system-files") {
          return jsonResponse({ files });
        }
        if (url.startsWith("/api/system-files/content") && method === "GET") {
          const path = new URL(url, "http://localhost").searchParams.get("path") ?? "";
          const entry = files.find((item) => item.path === path);
          if (!entry) return jsonResponse({ error: { message: "not found" } }, 404);
          return jsonResponse(contentResponse(entry, contents.get(path) ?? ""));
        }
        if (url === "/api/system-files/content" && method === "PUT") {
          const parsed = JSON.parse(body ?? "{}") as { path: string; content: string };
          const entry: SystemFileEntryDto = {
            name: parsed.path.split("/").pop() ?? parsed.path,
            path: parsed.path,
            kind: "file",
            size: parsed.content.length,
            updatedAt: "2026-12-19T00:00:00.000Z",
            description: null,
            editable: true,
            isCore: false,
          };
          files = [...files.filter((item) => item.path !== parsed.path), entry];
          contents.set(parsed.path, parsed.content);
          return jsonResponse(contentResponse(entry, parsed.content));
        }
        if (url.startsWith("/api/sandbox/files?") && method === "DELETE") {
          const path = new URL(url, "http://localhost").searchParams.get("path") ?? "";
          if (contents.get(path) === undefined) {
            return jsonResponse({ error: { message: "not found" } }, 404);
          }
          files = files.filter((item) => item.path !== path);
          contents.delete(path);
          return new Response(null, { status: 204 });
        }
        return jsonResponse({ error: { message: "not found" } }, 404);
      }),
    );

    const onDocumentChange = vi.fn();
    const { unmount } = render(
      <LocaleProvider>
        <SystemFilesWorkspace onDocumentChange={onDocumentChange} />
      </LocaleProvider>,
    );
    await screen.findByTestId("system-files-browser");

    fireEvent.click(screen.getByTestId("system-files-create"));
    fireEvent.change(screen.getByTestId("system-file-create-name"), {
      target: { value: "created.md" },
    });
    fireEvent.click(screen.getByTestId("system-file-create-submit"));
    await screen.findByTestId("document-editor");
    expect(screen.getByTestId("document-title").textContent).toBe("created.md");
    expect(
      calls.some(
        (call) =>
          call.method === "PUT" &&
          call.url === "/api/system-files/content" &&
          JSON.parse(call.body ?? "{}").path === "created.md",
      ),
    ).toBe(true);
    expect(onDocumentChange).toHaveBeenCalledWith("created.md");

    const openDeleteDialog = () => {
      fireEvent.click(screen.getByTestId("document-more-menu"));
      fireEvent.click(screen.getByTestId("document-menu-delete"));
    };
    openDeleteDialog();
    expect(screen.getByTestId("system-file-delete-dialog")).toBeTruthy();
    fireEvent.click(screen.getByTestId("system-file-delete-cancel"));
    expect(screen.queryByTestId("system-file-delete-dialog")).toBeNull();
    expect(calls.some((call) => call.method === "DELETE")).toBe(false);

    openDeleteDialog();
    fireEvent.click(screen.getByTestId("system-file-delete-confirm"));
    await waitFor(() =>
      expect(screen.queryByTestId("document-editor")).toBeNull(),
    );
    expect(
      calls.some(
        (call) =>
          call.method === "DELETE" &&
          call.url.includes("path=created.md"),
      ),
    ).toBe(true);
    expect(onDocumentChange).toHaveBeenCalledWith(null);
    unmount();

    const coreView = render(
      <LocaleProvider>
        <SystemFilesWorkspace openFilePath="HEARTBEAT.md" />
      </LocaleProvider>,
    );
    await screen.findByTestId("document-editor");
    expect(screen.getByTestId("document-title").textContent).toBe("HEARTBEAT.md");
    fireEvent.click(screen.getByTestId("document-more-menu"));
    expect(
      (screen.getByTestId("document-menu-delete") as HTMLButtonElement).disabled,
    ).toBe(true);
    coreView.unmount();
  });

  it("saves rich Markdown edited through the visual surface without losing blocks", async () => {
    let savedBody: { path?: string; content?: string } = {};
    vi.stubGlobal("WebSocket", FakeWebSocket as unknown as typeof WebSocket);
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = String(input);
        const method = init?.method ?? "GET";
        if (url === "/api/system-files") return jsonResponse({ files: [NOTE] });
        if (url.startsWith("/api/system-files/content") && method === "GET") {
          return jsonResponse(contentResponse(NOTE, COMPLEX_MARKDOWN));
        }
        if (url === "/api/system-files/content" && method === "PUT") {
          savedBody = JSON.parse(String(init?.body ?? "{}")) as {
            path?: string;
            content?: string;
          };
          return jsonResponse(contentResponse(NOTE, savedBody.content ?? ""));
        }
        return jsonResponse({ error: { message: "not found" } }, 404);
      }),
    );

    render(
      <LocaleProvider>
        <SystemFilesWorkspace openFilePath="notes.md" />
      </LocaleProvider>,
    );
    await screen.findByTestId("document-editor");
    const surface = screen.getByTestId("document-editor-content");
    expect(surface.querySelector("pre code")?.textContent).toContain(
      "const answer = 42;",
    );
    expect(surface.querySelector("blockquote")?.textContent).toContain(
      "第一行引用",
    );
    expect(surface.querySelector("table")?.textContent).toContain("文档");
    surface.innerHTML += "<p>新增段落</p>";
    fireEvent.input(surface);
    fireEvent.keyDown(window, { key: "s", ctrlKey: true });

    await waitFor(() => expect(savedBody.content).toBeTruthy());
    const saved = savedBody.content ?? "";
    expect(saved).toContain("```ts\nconst answer = 42;\n```");
    expect(saved).toContain("> 第一行引用\n> 第二行引用");
    expect(saved).toContain("| 名称 | 状态 |");
    expect(saved).toContain("[文档链接](https://example.com/docs)");
    expect(saved).toContain("- 第一项\n- 第二项");
    expect(saved).toContain("1. 步骤一\n2. 步骤二");
    expect(saved).toContain("**粗体**");
    expect(saved).toContain("新增段落");
  });

  it("opens deep-linked files and refreshes saved docs on system_file.updated", async () => {
    vi.stubGlobal("WebSocket", FakeWebSocket as unknown as typeof WebSocket);
    let content = "# HEARTBEAT\n\nInitial";
    const calls: Array<{ method: string; url: string }> = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = String(input);
        const method = init?.method ?? "GET";
        calls.push({ method, url });
        if (url === "/api/system-files") {
          return jsonResponse({ files: [CORE] });
        }
        if (url.startsWith("/api/system-files/content") && method === "GET") {
          return jsonResponse(contentResponse(CORE, content));
        }
        return jsonResponse({ error: { message: "not found" } }, 404);
      }),
    );

    const onDocumentChange = vi.fn();
    const onOpenFileHandled = vi.fn();
    render(
      <LocaleProvider>
        <SystemFilesWorkspace
          openFilePath="HEARTBEAT.md"
          onDocumentChange={onDocumentChange}
          onOpenFileHandled={onOpenFileHandled}
        />
      </LocaleProvider>,
    );
    await screen.findByTestId("document-editor");
    await waitFor(() => expect(onOpenFileHandled).toHaveBeenCalledTimes(1));
    await waitFor(() =>
      expect(onDocumentChange).toHaveBeenCalledWith("HEARTBEAT.md"),
    );

    content = "# HEARTBEAT\n\nUpdated remotely";
    act(() => {
      FakeWebSocket.instances.at(-1)?.emit({
        type: "system_file.updated",
        path: "HEARTBEAT.md",
        name: "HEARTBEAT.md",
        updatedAt: "2026-12-19T00:00:00.000Z",
        isCore: true,
      });
    });
    await waitFor(() =>
      expect(screen.getByTestId("document-editor-content").innerHTML).toContain(
        "Updated remotely",
      ),
    );
    expect(
      calls.filter((call) => call.method === "GET" && call.url === "/api/system-files")
        .length,
    ).toBeGreaterThanOrEqual(2);
  });

  it("rejects deleting core System Files at the hook boundary", async () => {
    const deleteCalls: string[] = [];
    vi.stubGlobal("WebSocket", FakeWebSocket as unknown as typeof WebSocket);
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = String(input);
        const method = init?.method ?? "GET";
        if (url === "/api/system-files") return jsonResponse({ files: [CORE] });
        if (method === "DELETE") {
          deleteCalls.push(url);
          return new Response(null, { status: 204 });
        }
        return jsonResponse({ error: { message: "not found" } }, 404);
      }),
    );
    const { result } = renderHook(() => useSystemFiles(), { wrapper });
    await waitFor(() => expect(result.current.loading).toBe(false));
    await act(async () => {
      expect(await result.current.removeEntry(CORE)).toBe(false);
    });
    expect(deleteCalls).toEqual([]);
  });
});
