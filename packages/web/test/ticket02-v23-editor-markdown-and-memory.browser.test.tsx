import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { MemoryDto, MemorySettingsResponse } from "@muse/shared";
import { DocumentEditor } from "../src/components/common/document-editor";
import { MemoryView } from "../src/components/views/memory-view";
import { LocaleProvider, setCurrentLocale } from "../src/lib/i18n";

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
    content: "Prefers dark roast espresso",
    category: "preference",
    pinned: true,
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

afterEach(() => {
  cleanup();
  window.localStorage.clear();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("Ticket 02 v23 browser: DocumentEditor strict Markdown URL/image sanitization", () => {
  it("renders only safe links and images while neutralizing protocol-relative, backslash, js, control-char, mailto-image, and fragment-image syntax", () => {
    window.localStorage.setItem("muse.locale", "zh-CN");
    setCurrentLocale("zh-CN");
    const markdown = [
      "[Safe](https://example.com/docs?a=1&b=2)",
      "![Rel](/assets/logo.png)",
      "[Proto](//evil.com/x)",
      "[Slash](/\\evil.com/x)",
      "[JS](javascript:alert(1))",
      "[Ctrl](\u0000https://evil.com)",
      "![Mail](mailto:evil@example.com)",
      "![Frag](#top)",
    ].join(" ");

    render(
      <LocaleProvider>
        <DocumentEditor
          documentKey="security-test"
          revision={1}
          title="Security Check"
          value={markdown}
          dirty={false}
          saving={false}
          onChange={() => undefined}
          onSave={() => undefined}
          onRevert={() => undefined}
          onDownload={() => undefined}
          onDelete={() => undefined}
          onBack={() => undefined}
        />
      </LocaleProvider>,
    );

    const surface = screen.getByTestId("document-editor-content");
    const anchors = [...surface.querySelectorAll("a")];
    expect(anchors).toHaveLength(1);
    expect(anchors[0]?.getAttribute("href")).toBe("https://example.com/docs?a=1&b=2");
    expect(anchors[0]?.textContent).toBe("Safe");

    const images = [...surface.querySelectorAll("img")];
    expect(images).toHaveLength(1);
    expect(images[0]?.getAttribute("src")).toBe("/assets/logo.png");
    expect(images[0]?.getAttribute("alt")).toBe("Rel");

    const text = surface.textContent ?? "";
    for (const token of ["Proto", "Slash", "JS", "Ctrl", "Mail", "Frag"]) {
      expect(text).toContain(token);
    }
  });
});

describe("Ticket 02 v23 browser: MemoryView Skeleton loading and busy a11y", () => {
  it("displays Skeleton placeholders while loading, marks Brain aria-hidden, and toggles aria-busy on export/refresh", async () => {
    window.localStorage.setItem("muse.locale", "zh-CN");
    setCurrentLocale("zh-CN");
    const memoriesDeferred = makeDeferred<Response>();
    const settingsDeferred = makeDeferred<Response>();
    const exportDeferred = makeDeferred<Response>();

    vi.stubGlobal(
      "fetch",
      vi.fn((input: RequestInfo | URL, init?: RequestInit) => {
        const url = String(input);
        const method = init?.method ?? "GET";
        if (url === "/api/memories" && method === "GET") {
          return memoriesDeferred.promise;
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

    const mockClick = vi
      .spyOn(HTMLAnchorElement.prototype, "click")
      .mockImplementation(() => undefined);

    const { container } = render(
      <LocaleProvider>
        <MemoryView />
      </LocaleProvider>,
    );

    const loading = screen.getByTestId("memory-loading");
    expect(loading.getAttribute("aria-busy")).toBe("true");
    expect(loading.querySelectorAll(".animate-pulse-soft").length).toBeGreaterThanOrEqual(2);
    expect(screen.queryByText("正在加载记忆…")).toBeNull();
    expect(container.querySelector("svg.lucide-brain")?.getAttribute("aria-hidden")).toBe("true");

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
    });

    await act(async () => {
      exportDeferred.resolve(new Response("# Exported", { status: 200 }));
    });
    await waitFor(() => {
      expect(exportBtn.getAttribute("aria-busy")).toBe("false");
      expect(refreshBtn.getAttribute("aria-busy")).toBe("false");
    });
    mockClick.mockRestore();
  });
});
