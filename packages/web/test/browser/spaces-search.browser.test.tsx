import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { ArtifactDto, SearchSettingsResponse } from "@muse/shared";
import { LocaleProvider } from "../../src/lib/i18n";
import { ArtifactPreviewModal } from "../../src/components/artifact-preview";
import { LibraryView } from "../../src/components/views/library-view";
import { SearchSettingsCard } from "../../src/components/settings/search-settings-card";
import { useSearchSettings } from "../../src/hooks/use-search-settings";

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(body === null ? null : JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" },
  });
}

const SPACE_ARTIFACT: ArtifactDto = {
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

const MARKDOWN_ARTIFACT: ArtifactDto = {
  id: "doc-1",
  title: "周报",
  fileName: "weekly.md",
  kind: "markdown",
  mimeType: "text/markdown",
  size: 64,
  threadId: "main",
  runId: "run-2",
  createdAt: "2026-12-18T10:00:00.000Z",
};

const SPACE_HTML =
  "<!doctype html><html><body><button id='b'>Click</button><script>document.getElementById('b').onclick=()=>{document.body.dataset.clicked='yes'}</script></body></html>";

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  window.localStorage.clear();
});

describe("Space iframe preview", () => {
  it("renders a sandboxed srcDoc iframe in ArtifactPreviewModal", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL) => {
        const url = String(input);
        if (url === "/api/artifacts/space-1/content") {
          return new Response(SPACE_HTML, {
            status: 200,
            headers: { "content-type": "text/html" },
          });
        }
        return jsonResponse({ error: { message: "not found" } }, 404);
      }),
    );
    render(
      <LocaleProvider>
        <ArtifactPreviewModal artifact={SPACE_ARTIFACT} onClose={() => undefined} />
      </LocaleProvider>,
    );
    const frame = await screen.findByTestId("artifact-preview-html");
    expect(frame.tagName).toBe("IFRAME");
    expect(frame.getAttribute("sandbox")).toBe("allow-scripts");
    expect(frame.getAttribute("srcdoc")).toContain("Click");
    expect(frame.getBoundingClientRect().height).toBeGreaterThan(200);
  });

  it("shows Space iframes and right-click menus on Library cards", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL) => {
        const url = String(input);
        if (url.startsWith("/api/artifacts?") || url === "/api/artifacts") {
          return jsonResponse({ artifacts: [SPACE_ARTIFACT, MARKDOWN_ARTIFACT] });
        }
        if (url === "/api/artifacts/space-1/content") {
          return new Response(SPACE_HTML, {
            status: 200,
            headers: { "content-type": "text/html" },
          });
        }
        if (url === "/api/artifacts/doc-1/content") {
          return new Response("# 周报\n\n本周进展顺利", {
            status: 200,
            headers: { "content-type": "text/markdown" },
          });
        }
        return jsonResponse({ error: { message: "not found" } }, 404);
      }),
    );
    render(
      <LocaleProvider>
        <LibraryView
          filter="all"
          onSendPrompt={() => undefined}
          onRenameSpace={async () => null}
          onChangeSpaceIcon={async () => null}
          onTogglePinSpace={async () => null}
        />
      </LocaleProvider>,
    );
    const frame = await screen.findByTestId("library-artifact-card-iframe");
    expect(frame.getAttribute("sandbox")).toBe("allow-scripts");
    await waitFor(() =>
      expect(frame.getAttribute("srcdoc")).toContain("Click"),
    );
    const spaceCard = frame.closest('[data-testid="library-artifact-card"]');
    expect(spaceCard).toBeTruthy();
    fireEvent.contextMenu(spaceCard!);
    const menu = await screen.findByTestId("floating-menu");
    expect(menu.textContent).toContain("移到资源库");
    expect(menu.textContent).toContain("重命名");
    expect(menu.textContent).toContain("更改图标");
    expect(menu.textContent).toContain("删除");
  });
});

function SearchSettingsHarness() {
  const controller = useSearchSettings();
  return (
    <SearchSettingsCard
      settings={controller.settings}
      keysStatus={controller.keysStatus}
      provider={controller.provider}
      searxngUrl={controller.searxngUrl}
      apiKeyDraft={controller.apiKeyDraft}
      clearApiKey={controller.clearApiKey}
      loading={controller.loading}
      saving={controller.saving}
      testing={controller.testing}
      notice={controller.notice}
      onProviderChange={controller.setProvider}
      onSearxngUrlChange={controller.setSearxngUrl}
      onApiKeyDraftChange={controller.setApiKeyDraft}
      onClearApiKeyChange={controller.setClearApiKey}
      onSave={() => void controller.save()}
      onTest={() => void controller.testConnection()}
    />
  );
}

describe("Search settings card", () => {
  it("configures a provider with a Vault key, saves and tests the connection", async () => {
    const calls: Array<{ method: string; url: string; body?: string }> = [];
    let settings: SearchSettingsResponse = {
      provider: "duckduckgo",
      searxngUrl: null,
      endpoint: null,
      configured: true,
      hasApiKey: false,
      apiKeyMasked: null,
      keys: {
        tavily: { configured: false, apiKeyMasked: null },
        brave: { configured: false, apiKeyMasked: null },
      },
    };
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = String(input);
        const method = init?.method ?? "GET";
        const body = typeof init?.body === "string" ? init.body : undefined;
        calls.push({ method, url, body });
        if (url === "/api/settings/search" && method === "GET") {
          return jsonResponse(settings);
        }
        if (url === "/api/settings/search" && method === "PUT") {
          const parsed = JSON.parse(body ?? "{}");
          settings = {
            ...settings,
            provider: parsed.provider,
            searxngUrl: parsed.searxngUrl,
            endpoint: parsed.searxngUrl,
            configured: true,
            hasApiKey: true,
            apiKeyMasked: "••••••••cret",
            keys: {
              ...settings.keys,
              tavily: { configured: true, apiKeyMasked: "••••••••cret" },
            },
          };
          return jsonResponse(settings);
        }
        if (url === "/api/settings/search/test" && method === "POST") {
          return jsonResponse({
            provider: "tavily",
            ok: true,
            latencyMs: 16,
            detail: "Search returned 2 result(s)",
            resultCount: 2,
          });
        }
        return jsonResponse({ error: { message: "not found" } }, 404);
      }),
    );

    render(
      <LocaleProvider>
        <SearchSettingsHarness />
      </LocaleProvider>,
    );
    await waitFor(() =>
      expect(screen.getByTestId("search-settings-status").textContent).toContain(
        "已配置",
      ),
    );
    expect(screen.queryByTestId("search-api-key")).toBeNull();
    fireEvent.change(screen.getByTestId("search-provider"), {
      target: { value: "tavily" },
    });
    const keyInput = await screen.findByTestId("search-api-key");
    expect(keyInput.getAttribute("type")).toBe("password");
    fireEvent.change(keyInput, { target: { value: "tvly-secret" } });
    fireEvent.click(screen.getByTestId("search-settings-save"));
    await waitFor(() =>
      expect(screen.getByTestId("search-settings-notice").textContent).toContain(
        "搜索设置已保存。",
      ),
    );
    const put = calls.find((call) => call.method === "PUT");
    expect(JSON.parse(put?.body ?? "{}")).toMatchObject({
      provider: "tavily",
      tavilyApiKey: "tvly-secret",
    });
    fireEvent.click(screen.getByTestId("search-settings-test"));
    await waitFor(() =>
      expect(screen.getByTestId("search-settings-notice").textContent).toContain(
        "2 条结果",
      ),
    );
  });
});
