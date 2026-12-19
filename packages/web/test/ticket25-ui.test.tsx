import {
  act,
  fireEvent,
  render,
  renderHook,
  screen,
  waitFor,
} from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { ReactNode } from "react";
import type { ArtifactDto, MemoryDto } from "@muse/shared";
import { LocaleProvider } from "../src/lib/i18n";
import { ArtifactPreviewModal } from "../src/components/artifact-preview";
import { LibraryView } from "../src/components/views/library-view";
import { IdentityGradientCard } from "../src/components/common/identity-gradient-card";
import { SearchSettingsCard } from "../src/components/settings/search-settings-card";
import { useMemory } from "../src/hooks/use-memory";
import { useRealtimeEvents } from "../src/hooks/use-realtime-events";

function wrapper({ children }: { children: ReactNode }) {
  return <LocaleProvider>{children}</LocaleProvider>;
}

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(body === null ? null : JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" },
  });
}

const HTML_ARTIFACT: ArtifactDto = {
  id: "space-1",
  title: "专注计时空间",
  fileName: "focus-space.html",
  kind: "code",
  mimeType: "text/html",
  size: 128,
  threadId: "main",
  runId: "run-1",
  createdAt: "2026-12-18T10:00:00.000Z",
};

const HTML_CONTENT =
  "<!doctype html><html><body><h1>Focus Space</h1><script>document.title='ready'</script></body></html>";

beforeEach(() => {
  window.localStorage.clear();
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  window.localStorage.clear();
});

describe("Identity gradient cards", () => {
  it("renders the SOUL card with title, subtitle and date labels", () => {
    render(<IdentityGradientCard variant="soul" title="人设" subtitle="请谨慎访问" dateLabel="12.18.26" testId="identity-soul-card" />);
    const card = screen.getByTestId("identity-soul-card");
    expect(card.textContent).toContain("人设");
    expect(card.textContent).toContain("12.18.26");
  });
});

describe("Space HTML iframe previews", () => {
  it("renders a sandboxed srcDoc iframe in ArtifactPreviewModal", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL) => {
        const url = String(input);
        if (url === "/api/artifacts/space-1/content") {
          return new Response(HTML_CONTENT, {
            status: 200,
            headers: { "content-type": "text/html" },
          });
        }
        return jsonResponse({ error: { message: "not found" } }, 404);
      }),
    );
    render(
      <LocaleProvider>
        <ArtifactPreviewModal artifact={HTML_ARTIFACT} onClose={() => undefined} />
      </LocaleProvider>,
    );
    const frame = await screen.findByTestId("artifact-preview-html");
    expect(frame.tagName).toBe("IFRAME");
    expect(frame.getAttribute("sandbox")).toBe("allow-scripts");
    expect(frame.getAttribute("srcdoc")).toContain("Focus Space");
  });

  it("renders the Space iframe preview on Library cards", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL) => {
        const url = String(input);
        if (url.startsWith("/api/artifacts?") || url === "/api/artifacts") {
          return jsonResponse({ artifacts: [HTML_ARTIFACT] });
        }
        if (url === "/api/artifacts/space-1/content") {
          return new Response(HTML_CONTENT, {
            status: 200,
            headers: { "content-type": "text/html" },
          });
        }
        return jsonResponse({ error: { message: "not found" } }, 404);
      }),
    );
    render(
      <LocaleProvider>
        <LibraryView filter="web" onSendPrompt={() => undefined} />
      </LocaleProvider>,
    );
    const frame = await screen.findByTestId("library-artifact-card-iframe");
    expect(frame.getAttribute("sandbox")).toBe("allow-scripts");
    await waitFor(() =>
      expect(frame.getAttribute("srcdoc")).toContain("Focus Space"),
    );
    expect(screen.getByTestId("library-artifact-card-open")).toBeTruthy();
  });
});

describe("SearchSettingsCard", () => {
  const baseProps = {
    settings: {
      provider: "duckduckgo" as const,
      searxngUrl: null,
      endpoint: null,
      configured: true,
      hasApiKey: false,
      apiKeyMasked: null,
      keys: {
        tavily: { configured: false, apiKeyMasked: null },
        brave: { configured: false, apiKeyMasked: null },
      },
    },
    keysStatus: {
      tavily: { configured: false, apiKeyMasked: null },
      brave: { configured: false, apiKeyMasked: null },
    },
    searxngUrl: "",
    apiKeyDraft: "",
    loading: false,
    saving: false,
    testing: false,
    notice: null,
    onProviderChange: vi.fn(),
    onSearxngUrlChange: vi.fn(),
    onApiKeyDraftChange: vi.fn(),
    onSave: vi.fn(),
    onTest: vi.fn(),
  };

  it("shows keyless DuckDuckGo by default and saves/tests", () => {
    const props = { ...baseProps, provider: "duckduckgo" as const };
    render(
      <LocaleProvider>
        <SearchSettingsCard {...props} />
      </LocaleProvider>,
    );
    expect(screen.getByTestId("search-settings-card")).toBeTruthy();
    expect(screen.queryByTestId("search-api-key")).toBeNull();
    fireEvent.click(screen.getByTestId("search-settings-save"));
    fireEvent.click(screen.getByTestId("search-settings-test"));
    expect(props.onSave).toHaveBeenCalledTimes(1);
    expect(props.onTest).toHaveBeenCalledTimes(1);
  });

  it("shows Vault key input for Tavily and endpoint input for SearXNG", () => {
    const props = { ...baseProps, provider: "tavily" as const };
    const { rerender } = render(
      <LocaleProvider>
        <SearchSettingsCard {...props} />
      </LocaleProvider>,
    );
    fireEvent.change(screen.getByTestId("search-provider"), {
      target: { value: "searxng" },
    });
    expect(props.onProviderChange).toHaveBeenCalledWith("searxng");
    const apiKeyInput = screen.getByTestId("search-api-key");
    fireEvent.change(apiKeyInput, { target: { value: "tvly-123" } });
    expect(props.onApiKeyDraftChange).toHaveBeenCalledWith("tvly-123");

    rerender(
      <LocaleProvider>
        <SearchSettingsCard {...props} provider="searxng" />
      </LocaleProvider>,
    );
    const urlInput = screen.getByTestId("search-searxng-url");
    fireEvent.change(urlInput, {
      target: { value: "https://search.example.com" },
    });
    expect(props.onSearxngUrlChange).toHaveBeenCalledWith(
      "https://search.example.com",
    );
  });
});

class FakeWebSocket {
  static instances: FakeWebSocket[] = [];
  url: string;
  readyState = 0;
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

describe("Realtime event hook", () => {
  it("delivers only subscribed event types", () => {
    FakeWebSocket.instances = [];
    vi.stubGlobal("WebSocket", FakeWebSocket as unknown as typeof WebSocket);
    const received: string[] = [];
    renderHook(
      () =>
        useRealtimeEvents(["goal.created"], (event) => {
          received.push(event.type);
        }),
      { wrapper },
    );
    const socket = FakeWebSocket.instances[0]!;
    act(() => {
      socket.emit({ type: "memory.updated" });
      socket.emit({ type: "goal.created", goal: { id: "g1" } });
    });
    expect(received).toEqual(["goal.created"]);
  });

  it("refreshes the Memory list when memory.updated arrives", async () => {
    FakeWebSocket.instances = [];
    vi.stubGlobal("WebSocket", FakeWebSocket as unknown as typeof WebSocket);
    let memories: MemoryDto[] = [];
    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.startsWith("/api/memories") && !url.includes("settings")) {
        return jsonResponse({ memories });
      }
      if (url === "/api/settings/memory") {
        return jsonResponse({
          autoExtract: false,
          embedding: { configured: false, provider: null, model: null },
        });
      }
      return jsonResponse({ error: { message: "not found" } }, 404);
    });
    vi.stubGlobal("fetch", fetchMock);
    const { result } = renderHook(() => useMemory(), { wrapper });
    await waitFor(() => expect(result.current.loading).toBe(false));
    const created: MemoryDto = {
      id: 7,
      content: "实时保存的记忆",
      category: "fact",
      pinned: false,
      sourceThreadId: "main",
      sourceRunId: "run-1",
      hasEmbedding: false,
      createdAt: "2026-12-18T10:00:00.000Z",
      updatedAt: "2026-12-18T10:00:00.000Z",
    };
    memories = [created];
    const socket = FakeWebSocket.instances[0]!;
    act(() => {
      socket.emit({ type: "memory.updated", action: "created", memory: created });
    });
    await waitFor(() =>
      expect(result.current.memories.some((item) => item.id === 7)).toBe(true),
    );
  });
});
