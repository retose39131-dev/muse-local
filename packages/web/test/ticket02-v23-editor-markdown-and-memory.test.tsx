import { StrictMode, type FormEvent, type ReactNode } from "react";
import { act, cleanup, fireEvent, render, renderHook, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type {
  MemoryDto,
  MemoryImportResponse,
  MemorySettingsResponse,
} from "@muse/shared";
import { MemoryView } from "../src/components/views/memory-view";
import { useMemory } from "../src/hooks/use-memory";
import { LocaleProvider, setCurrentLocale } from "../src/lib/i18n";
import {
  markdownToHtml,
  sanitizeMarkdownImageUrl,
  sanitizeMarkdownUrl,
} from "../src/lib/markdown-editor";

const CJK_RE = /[\u3400-\u9fff]/;

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(body === null ? null : JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" },
  });
}

function makeDeferred<T>() {
  let resolve!: (value: T | PromiseLike<T>) => void;
  let reject!: (reason?: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

function makeMemory(overrides: Partial<MemoryDto> = {}): MemoryDto {
  return {
    id: 1,
    content: "Likes espresso",
    category: "preference",
    pinned: false,
    sourceThreadId: null,
    sourceRunId: null,
    hasEmbedding: false,
    createdAt: "2026-12-29T00:00:00.000Z",
    updatedAt: "2026-12-29T00:00:00.000Z",
    ...overrides,
  };
}

function makeMemorySettings(
  overrides: Partial<MemorySettingsResponse> = {},
): MemorySettingsResponse {
  return {
    autoExtract: false,
    embedding: { configured: false, provider: null, model: null },
    ...overrides,
  };
}

function setTestLocale(locale: "zh-CN" | "en") {
  window.localStorage.setItem("muse.locale", locale);
  setCurrentLocale(locale);
}

function makeWrapper(strict = false) {
  return function Wrapper({ children }: { children: ReactNode }) {
    const content = <LocaleProvider>{children}</LocaleProvider>;
    return strict ? <StrictMode>{content}</StrictMode> : content;
  };
}

afterEach(() => {
  cleanup();
  window.localStorage.clear();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("Ticket 02 v23 Slice 1: markdown-editor strict URL and image sanitization", () => {
  it("accepts safe links and rejects control chars, whitespace, protocol-relative, and invalid absolute URLs", () => {
    expect(sanitizeMarkdownUrl("https://example.com/a")).toBe(
      "https://example.com/a",
    );
    expect(sanitizeMarkdownUrl("http://example.com")).toBe(
      "http://example.com",
    );
    expect(sanitizeMarkdownUrl("  https://example.com/a?x=1&y=2  ")).toBe(
      "https://example.com/a?x=1&y=2",
    );
    expect(sanitizeMarkdownUrl("mailto:owner@example.com")).toBe(
      "mailto:owner@example.com",
    );
    expect(sanitizeMarkdownUrl("mailto:owner@example.com?subject=Hi")).toBe(
      "mailto:owner@example.com?subject=Hi",
    );
    expect(sanitizeMarkdownUrl("/docs")).toBe("/docs");
    expect(sanitizeMarkdownUrl("./local.md")).toBe("./local.md");
    expect(sanitizeMarkdownUrl("../up.md")).toBe("../up.md");
    expect(sanitizeMarkdownUrl("#section")).toBe("#section");

    const rejected = [
      "",
      "   ",
      "//evil.com",
      "//evil.com/path",
      "/\\evil.com/path",
      "javascript:alert(1)",
      "JaVaScRiPt:alert(1)",
      "java\tscript:alert(1)",
      "ht\ttp://evil.com",
      "https://evil.com\nfoo",
      "\u0000https://evil.com",
      "https://evil.com\u007f/x",
      "https://evil.com/a b",
      "data:text/html,<script>1</script>",
      "file:///etc/passwd",
      "blob:https://example.com/1",
      "mailto:",
      "mailto:?subject=hi",
      "mailto://evil.com",
      "https://",
      "http:example.com",
    ];
    for (const raw of rejected) {
      expect(sanitizeMarkdownUrl(raw), JSON.stringify(raw)).toBeNull();
    }
  });

  it("restricts sanitizeMarkdownImageUrl strictly to http/https and safe relative paths", () => {
    expect(sanitizeMarkdownImageUrl("https://example.com/pic.png")).toBe(
      "https://example.com/pic.png",
    );
    expect(sanitizeMarkdownImageUrl("http://example.com/pic.jpg")).toBe(
      "http://example.com/pic.jpg",
    );
    expect(sanitizeMarkdownImageUrl("/assets/logo.png")).toBe(
      "/assets/logo.png",
    );
    expect(sanitizeMarkdownImageUrl("./logo.png")).toBe("./logo.png");
    expect(sanitizeMarkdownImageUrl("../logo.png")).toBe("../logo.png");

    const rejected = [
      "mailto:owner@example.com",
      "#section",
      "//evil.com/pic.png",
      "/\\evil.com/pic.png",
      "javascript:alert(1)",
      "data:image/svg+xml,<svg/>",
      "file:///etc/passwd",
      "blob:https://example.com/1",
      "ht\ttp://evil.com/a.png",
      "https://evil.com/a b.png",
      "https://evil.com/a\nb.png",
      "https://",
    ];
    for (const raw of rejected) {
      expect(sanitizeMarkdownImageUrl(raw), JSON.stringify(raw)).toBeNull();
    }
  });

  it("validates and escapes link and image attributes in markdownToHtml without double-escaping", () => {
    expect(
      markdownToHtml("![Safe](https://example.com/a.png?w=1&h=2)"),
    ).toBe('<p><img src="https://example.com/a.png?w=1&amp;h=2" alt="Safe"></p>');
    expect(markdownToHtml("![Rel](/assets/logo.png)")).toBe(
      '<p><img src="/assets/logo.png" alt="Rel"></p>',
    );
    expect(markdownToHtml("![Dot](./logo.png)")).toBe(
      '<p><img src="./logo.png" alt="Dot"></p>',
    );

    expect(
      markdownToHtml("[Safe](https://example.com/d?x=1&y=2)"),
    ).toBe('<p><a href="https://example.com/d?x=1&amp;y=2">Safe</a></p>');
    expect(markdownToHtml("[Mail](mailto:owner@example.com)")).toBe(
      '<p><a href="mailto:owner@example.com">Mail</a></p>',
    );
    expect(markdownToHtml("[Frag](#top)")).toBe('<p><a href="#top">Frag</a></p>');

    const quoteHtml = markdownToHtml('[Quote](https://example.com/"onclick="1)');
    expect(quoteHtml).toContain(
      '<a href="https://example.com/&quot;onclick=&quot;1">Quote</a>',
    );
    expect(quoteHtml).not.toContain('onclick="1"');

    const unsafeLinks = markdownToHtml(
      [
        "[Proto](//evil.com)",
        "[Slash](/\\evil.com)",
        "[JS](javascript:alert(1))",
        "[Tab](ht\ttp://evil.com)",
        "[Null](\u0000https://evil.com)",
      ].join(" "),
    );
    expect(unsafeLinks).not.toContain("<a");
    expect(unsafeLinks).not.toContain("href=");
    for (const label of ["Proto", "Slash", "JS", "Tab", "Null"]) {
      expect(unsafeLinks).toContain(label);
    }

    const unsafeImages = markdownToHtml(
      [
        "![Mail](mailto:evil@example.com)",
        "![Frag](#sec)",
        "![Proto](//evil.com/a.png)",
        "![Slash](/\\evil.com/a.png)",
        "![JS](javascript:alert(1))",
        "![Data](data:image/svg+xml,<svg/>)",
      ].join(" "),
    );
    expect(unsafeImages).not.toContain("<img");
    expect(unsafeImages).not.toContain("src=");
    for (const alt of ["Mail", "Frag", "Proto", "Slash", "JS", "Data"]) {
      expect(unsafeImages).toContain(alt);
    }
  });
});

describe("Ticket 02 v23 Slice 2: useMemory concurrency and localized errors", () => {
  it("guards stale initial and realtime loads with loadSeqRef and unmount safety", async () => {
    setTestLocale("zh-CN");
    const firstMemories = makeDeferred<Response>();
    const firstSettings = makeDeferred<Response>();
    const secondMemories = makeDeferred<Response>();
    const secondSettings = makeDeferred<Response>();
    let memoriesCalls = 0;
    let settingsCalls = 0;
    let wsInstance: { onmessage: ((event: MessageEvent) => void) | null } | null = null;

    class MockWebSocket {
      onopen: (() => void) | null = null;
      onmessage: ((event: MessageEvent) => void) | null = null;
      onerror: (() => void) | null = null;
      onclose: (() => void) | null = null;
      constructor() {
        wsInstance = this;
      }
      close() {}
    }

    vi.stubGlobal("WebSocket", MockWebSocket);
    vi.stubGlobal(
      "fetch",
      vi.fn((input: RequestInfo | URL) => {
        const url = String(input);
        if (url === "/api/memories") {
          memoriesCalls += 1;
          return memoriesCalls === 1
            ? firstMemories.promise
            : secondMemories.promise;
        }
        if (url === "/api/settings/memory") {
          settingsCalls += 1;
          return settingsCalls === 1
            ? firstSettings.promise
            : secondSettings.promise;
        }
        return Promise.resolve(jsonResponse({}));
      }),
    );

    const { result, unmount } = renderHook(() => useMemory(), {
      wrapper: makeWrapper(false),
    });
    expect(result.current.loading).toBe(true);
    expect(wsInstance).not.toBeNull();

    act(() => {
      wsInstance?.onmessage?.(
        new MessageEvent("message", {
          data: JSON.stringify({ type: "memory.updated" }),
        }),
      );
    });

    const fresh = makeMemory({ id: 2, content: "Fresh memory" });
    await act(async () => {
      secondMemories.resolve(jsonResponse({ memories: [fresh] }));
      secondSettings.resolve(jsonResponse(makeMemorySettings({ autoExtract: true })));
    });
    await waitFor(() => {
      expect(result.current.loading).toBe(false);
      expect(result.current.memories).toEqual([fresh]);
    });

    const stale = makeMemory({ id: 1, content: "Stale memory" });
    await act(async () => {
      firstMemories.resolve(jsonResponse({ memories: [stale] }));
      firstSettings.resolve(jsonResponse(makeMemorySettings({ autoExtract: false })));
      await Promise.resolve();
    });
    expect(result.current.memories).toEqual([fresh]);
    expect(result.current.settings?.autoExtract).toBe(true);

    const unmountDeferred = makeDeferred<Response>();
    memoriesCalls = 10;
    vi.stubGlobal(
      "fetch",
      vi.fn(() => unmountDeferred.promise),
    );
    act(() => {
      void result.current.load();
    });
    unmount();
    await act(async () => {
      unmountDeferred.reject(new Error("late failure"));
      await Promise.resolve();
    });
  });

  it("loads cleanly under React StrictMode double-mount", async () => {
    setTestLocale("en");
    const entry = makeMemory({ id: 7, content: "StrictMode entry" });
    vi.stubGlobal(
      "fetch",
      vi.fn((input: RequestInfo | URL) => {
        const url = String(input);
        if (url === "/api/memories") {
          return Promise.resolve(jsonResponse({ memories: [entry] }));
        }
        if (url === "/api/settings/memory") {
          return Promise.resolve(jsonResponse(makeMemorySettings()));
        }
        return Promise.resolve(jsonResponse({}));
      }),
    );

    const { result } = renderHook(() => useMemory(), {
      wrapper: makeWrapper(true),
    });
    await waitFor(() => {
      expect(result.current.loading).toBe(false);
      expect(result.current.memories).toEqual([entry]);
    });
  });

  it("locks handleImportFile synchronously before awaiting file.text() and guards concurrent mutations", async () => {
    setTestLocale("en");
    const entry = makeMemory({ id: 1, content: "Existing" });
    const fileTextDeferred = makeDeferred<string>();
    const fileTextSpy = vi.fn(() => fileTextDeferred.promise);
    const importDeferred = makeDeferred<Response>();
    const createDeferred = makeDeferred<Response>();
    const updateDeferred = makeDeferred<Response>();
    const deleteDeferred = makeDeferred<Response>();
    const exportDeferred = makeDeferred<Response>();

    let importCalls = 0;
    let createCalls = 0;
    let updateCalls = 0;
    let deleteCalls = 0;
    let exportCalls = 0;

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
        if (url === "/api/memories/import" && method === "POST") {
          importCalls += 1;
          return importDeferred.promise;
        }
        if (url === "/api/memories" && method === "POST") {
          createCalls += 1;
          return createDeferred.promise;
        }
        if (url === "/api/memories/1" && method === "PUT") {
          updateCalls += 1;
          return updateDeferred.promise;
        }
        if (url === "/api/memories/1" && method === "DELETE") {
          deleteCalls += 1;
          return deleteDeferred.promise;
        }
        if (url === "/api/memories/export" && method === "GET") {
          exportCalls += 1;
          return exportDeferred.promise;
        }
        return Promise.resolve(jsonResponse({}));
      }),
    );

    const mockCreateObjectURL = vi.fn(() => "blob:mock-url");
    const mockRevokeObjectURL = vi.fn();
    Object.defineProperty(URL, "createObjectURL", {
      value: mockCreateObjectURL,
      configurable: true,
    });
    Object.defineProperty(URL, "revokeObjectURL", {
      value: mockRevokeObjectURL,
      configurable: true,
    });
    const clickSpy = vi
      .spyOn(HTMLAnchorElement.prototype, "click")
      .mockImplementation(() => undefined);

    const { result } = renderHook(() => useMemory(), {
      wrapper: makeWrapper(false),
    });
    await waitFor(() => expect(result.current.loading).toBe(false));

    const fakeFile = new File(["- One"], "backup.md", { type: "text/markdown" });
    Object.defineProperty(fakeFile, "text", { value: fileTextSpy });

    act(() => {
      void result.current.handleImportFile(fakeFile);
      void result.current.handleImportFile(fakeFile);
    });
    expect(fileTextSpy).toHaveBeenCalledTimes(1);
    expect(result.current.busy).toBe(true);

    const importResp: MemoryImportResponse = { imported: 1, skipped: 0, total: 2 };
    await act(async () => {
      fileTextDeferred.resolve("- One");
      importDeferred.resolve(jsonResponse(importResp));
    });
    await waitFor(() => expect(result.current.busy).toBe(false));
    expect(importCalls).toBe(1);

    // Next import succeeds after lock release.
    const secondFile = new File(["- Two"], "backup2.md", { type: "text/markdown" });
    Object.defineProperty(secondFile, "text", {
      value: vi.fn(() => Promise.resolve("- Two")),
    });
    const secondImport = makeDeferred<Response>();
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
        if (url === "/api/memories/import" && method === "POST") {
          importCalls += 1;
          return secondImport.promise;
        }
        if (url === "/api/memories" && method === "POST") {
          createCalls += 1;
          return createDeferred.promise;
        }
        if (url === "/api/memories/1" && method === "PUT") {
          updateCalls += 1;
          return updateDeferred.promise;
        }
        if (url === "/api/memories/1" && method === "DELETE") {
          deleteCalls += 1;
          return deleteDeferred.promise;
        }
        if (url === "/api/memories/export" && method === "GET") {
          exportCalls += 1;
          return exportDeferred.promise;
        }
        return Promise.resolve(jsonResponse({}));
      }),
    );

    act(() => {
      void result.current.handleImportFile(secondFile);
      void result.current.importMarkdown("- Duplicate");
    });
    await act(async () => {
      secondImport.resolve(jsonResponse(importResp));
    });
    await waitFor(() => expect(result.current.busy).toBe(false));
    expect(importCalls).toBe(2);

    // handleCreate double submit
    act(() => {
      result.current.setCreateContent("New memory");
    });
    const formEvent = { preventDefault: vi.fn() } as unknown as FormEvent<HTMLFormElement>;
    act(() => {
      void result.current.handleCreate(formEvent);
      void result.current.handleCreate(formEvent);
    });
    expect(createCalls).toBe(1);
    await act(async () => {
      createDeferred.resolve(jsonResponse({ memory: makeMemory({ id: 2, content: "New memory" }) }));
    });
    await waitFor(() => expect(result.current.busy).toBe(false));

    // handleSaveEdit double submit
    act(() => {
      result.current.beginEdit(entry);
    });
    act(() => {
      result.current.setEditContent("Updated");
    });
    act(() => {
      void result.current.handleSaveEdit(entry.id);
      void result.current.handleSaveEdit(entry.id);
    });
    expect(updateCalls).toBe(1);
    await act(async () => {
      updateDeferred.resolve(jsonResponse({ memory: { ...entry, content: "Updated" } }));
    });
    await waitFor(() => expect(result.current.busy).toBe(false));

    // handleTogglePin double submit
    act(() => {
      void result.current.handleTogglePin(entry);
      void result.current.handleTogglePin(entry);
    });
    expect(updateCalls).toBe(2);
    await act(async () => {
      updateDeferred.resolve(jsonResponse({ memory: { ...entry, pinned: true } }));
    });
    await waitFor(() => expect(result.current.busy).toBe(false));

    // handleExport double click
    act(() => {
      void result.current.handleExport();
      void result.current.handleExport();
    });
    expect(exportCalls).toBe(1);
    await act(async () => {
      exportDeferred.resolve(new Response("# Memory", { status: 200 }));
    });
    await waitFor(() => expect(result.current.busy).toBe(false));

    // handleDelete double click
    act(() => {
      void result.current.handleDelete(entry);
      void result.current.handleDelete(entry);
    });
    expect(deleteCalls).toBe(1);
    await act(async () => {
      deleteDeferred.resolve(jsonResponse(null, 204));
    });
    await waitFor(() => expect(result.current.busy).toBe(false));
    clickSpy.mockRestore();
  });

  for (const locale of ["zh-CN", "en"] as const) {
    it(`localizes API and non-Error failures once in ${locale}`, async () => {
      setTestLocale(locale);
      vi.stubGlobal(
        "fetch",
        vi.fn((input: RequestInfo | URL) => {
          const url = String(input);
          if (url === "/api/memories") {
            return Promise.resolve(jsonResponse({ memories: [] }));
          }
          if (url === "/api/settings/memory") {
            return Promise.resolve(
              jsonResponse({ error: { message: "Unable to load Memory settings." } }, 500),
            );
          }
          return Promise.resolve(jsonResponse({}));
        }),
      );

      const { result } = renderHook(() => useMemory(), {
        wrapper: makeWrapper(false),
      });
      await waitFor(() => expect(result.current.loading).toBe(false));
      expect(result.current.notice?.text).toBe(
        locale === "zh-CN"
          ? "无法加载记忆设置。"
          : "Unable to load Memory settings.",
      );
      if (locale === "en") {
        expect(result.current.notice?.text).not.toMatch(CJK_RE);
      }

      const badFile = new File(["x"], "bad.md", { type: "text/markdown" });
      Object.defineProperty(badFile, "text", {
        value: vi.fn(() => Promise.reject("boom")),
      });
      await act(async () => {
        await result.current.handleImportFile(badFile);
      });
      expect(result.current.notice?.text).toBe(
        locale === "zh-CN" ? "出现了一些问题" : "Something went wrong",
      );
      if (locale === "en") {
        expect(result.current.notice?.text).not.toMatch(CJK_RE);
      }
    });
  }
});

describe("Ticket 02 v23 Slice 3: MemoryView Skeleton loading and busy a11y", () => {
  it("renders accessible Skeleton placeholders while loading, marks decorative Brain icon aria-hidden, exposes aria-busy on export/refresh, and renders single-translated notices", async () => {
    setTestLocale("zh-CN");
    const memoriesDeferred = makeDeferred<Response>();
    const settingsDeferred = makeDeferred<Response>();
    const exportDeferred = makeDeferred<Response>();
    let memoriesCalls = 0;

    vi.stubGlobal(
      "fetch",
      vi.fn((input: RequestInfo | URL, init?: RequestInit) => {
        const url = String(input);
        const method = init?.method ?? "GET";
        if (url === "/api/memories" && method === "GET") {
          memoriesCalls += 1;
          return memoriesCalls === 1
            ? memoriesDeferred.promise
            : Promise.resolve(jsonResponse({ memories: [makeMemory()] }));
        }
        if (url === "/api/settings/memory" && method === "GET") {
          return settingsDeferred.promise;
        }
        if (url === "/api/memories/export" && method === "GET") {
          return exportDeferred.promise;
        }
        return Promise.resolve(jsonResponse({}));
      }),
    );

    const mockCreateObjectURL = vi.fn(() => "blob:mock-url");
    const mockRevokeObjectURL = vi.fn();
    Object.defineProperty(URL, "createObjectURL", {
      value: mockCreateObjectURL,
      configurable: true,
    });
    Object.defineProperty(URL, "revokeObjectURL", {
      value: mockRevokeObjectURL,
      configurable: true,
    });
    const clickSpy = vi
      .spyOn(HTMLAnchorElement.prototype, "click")
      .mockImplementation(() => undefined);

    const { container } = render(
      <LocaleProvider>
        <MemoryView />
      </LocaleProvider>,
    );

    const loadingContainer = screen.getByTestId("memory-loading");
    expect(loadingContainer.getAttribute("aria-busy")).toBe("true");
    expect(loadingContainer.querySelectorAll(".animate-pulse-soft").length).toBeGreaterThanOrEqual(2);
    expect(screen.queryByText("正在加载记忆…")).toBeNull();

    const brainIcon = container.querySelector("svg.lucide-brain");
    expect(brainIcon?.getAttribute("aria-hidden")).toBe("true");

    await act(async () => {
      memoriesDeferred.resolve(jsonResponse({ memories: [makeMemory()] }));
      settingsDeferred.resolve(jsonResponse(makeMemorySettings()));
    });

    await waitFor(() => {
      expect(screen.queryByTestId("memory-loading")).toBeNull();
      expect(screen.getAllByTestId("memory-card")).toHaveLength(1);
    });

    const exportBtn = screen.getByTestId("memory-export");
    const refreshBtn = screen.getByRole("button", { name: "刷新记忆" });
    expect(exportBtn.getAttribute("aria-busy")).toBe("false");
    expect(refreshBtn.getAttribute("aria-busy")).toBe("false");

    fireEvent.click(exportBtn);
    await waitFor(() => {
      expect(exportBtn.getAttribute("aria-busy")).toBe("true");
      expect(refreshBtn.getAttribute("aria-busy")).toBe("true");
      expect(exportBtn.hasAttribute("disabled")).toBe(true);
      expect(refreshBtn.hasAttribute("disabled")).toBe(true);
    });

    await act(async () => {
      exportDeferred.resolve(new Response("# Memory", { status: 200 }));
    });
    await waitFor(() => {
      expect(exportBtn.getAttribute("aria-busy")).toBe("false");
      expect(refreshBtn.getAttribute("aria-busy")).toBe("false");
    });

    // Trigger localized error notice via refresh once loaded.
    vi.stubGlobal(
      "fetch",
      vi.fn((input: RequestInfo | URL) => {
        const url = String(input);
        if (url === "/api/memories") {
          return Promise.resolve(jsonResponse({ memories: [makeMemory()] }));
        }
        return Promise.resolve(
          jsonResponse({ error: { message: "Unable to load Memory settings." } }, 500),
        );
      }),
    );
    fireEvent.click(refreshBtn);
    await waitFor(() => {
      expect(screen.getByTestId("memory-notice").textContent).toBe(
        "无法加载记忆设置。",
      );
    });
    clickSpy.mockRestore();
  });

  it("blocks cross-regex img/link DOM attribute injection, preserves underscore URLs, and keeps fresh mutations over stale in-flight loads", async () => {
    const breakoutHtml = markdownToHtml(
      "![[x](https://invalid.muse.test/x.png)](/onerror=window.__flag=1;//)",
    );
    const host = document.createElement("div");
    host.innerHTML = breakoutHtml;
    expect(host.querySelector("[onerror]")).toBeNull();
    for (const img of host.querySelectorAll("img")) {
      expect(img.hasAttribute("onerror")).toBe(false);
    }

    const underscoreHtml = markdownToHtml(
      "[docs](https://example.com/_test_/*star*) [![pic](https://example.com/a.png)](https://example.com/b)",
    );
    host.innerHTML = underscoreHtml;
    const anchors = host.querySelectorAll("a");
    expect(anchors).toHaveLength(2);
    expect(anchors[0]?.getAttribute("href")).toBe(
      "https://example.com/_test_/*star*",
    );
    expect(anchors[1]?.getAttribute("href")).toBe("https://example.com/b");
    expect(anchors[1]?.querySelector("img")?.getAttribute("src")).toBe(
      "https://example.com/a.png",
    );
    expect(sanitizeMarkdownUrl("https://example.com/\uE000HTML0\uE001")).toBeNull();
    expect(sanitizeMarkdownImageUrl("https://example.com/\uE000HTML0\uE001")).toBeNull();

    const staleLoadDeferred = makeDeferred<Response>();
    const createdMemory = makeMemory({ id: 99, content: "Freshly created memory" });
    vi.stubGlobal(
      "fetch",
      vi.fn((input: RequestInfo | URL, init?: RequestInit) => {
        const url = String(input);
        const method = init?.method ?? "GET";
        if (url === "/api/memories" && method === "GET") {
          return staleLoadDeferred.promise;
        }
        if (url === "/api/settings/memory") {
          return Promise.resolve(jsonResponse(makeMemorySettings()));
        }
        if (url === "/api/memories" && method === "POST") {
          return Promise.resolve(jsonResponse({ memory: createdMemory }, 201));
        }
        return Promise.reject(new Error(`Unexpected fetch ${method} ${url}`));
      }),
    );

    const { result } = renderHook(() => useMemory(), {
      wrapper: ({ children }: { children: ReactNode }) => (
        <LocaleProvider>{children}</LocaleProvider>
      ),
    });
    act(() => {
      result.current.setCreateContent("Freshly created memory");
    });
    await act(async () => {
      await result.current.handleCreate({
        preventDefault: vi.fn(),
      } as unknown as React.FormEvent<HTMLFormElement>);
    });
    expect(result.current.memories.map((m) => m.id)).toEqual([99]);

    await act(async () => {
      staleLoadDeferred.resolve(
        jsonResponse({ memories: [makeMemory({ id: 1, content: "Stale list" })] }),
      );
    });
    await waitFor(() => {
      expect(result.current.loading).toBe(false);
    });
    expect(result.current.memories.map((m) => m.id)).toEqual([99]);
  });
});
