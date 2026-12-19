import { act, renderHook, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { ReactNode } from "react";
import type {
  SearchSettingsResponse,
  SearchTestResponse,
} from "@muse/shared";
import { LocaleProvider } from "../src/lib/i18n";
import { useSearchSettings } from "../src/hooks/use-search-settings";

function wrapper({ children }: { children: ReactNode }) {
  return <LocaleProvider>{children}</LocaleProvider>;
}

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(body === null ? null : JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" },
  });
}

function defaultSettings(
  overrides: Partial<SearchSettingsResponse> = {},
): SearchSettingsResponse {
  return {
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
    ...overrides,
  };
}

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  window.localStorage.clear();
});

describe("useSearchSettings", () => {
  it("loads search settings and saves provider, endpoint and Vault API key", async () => {
    const calls: Array<{ method: string; url: string; body?: string }> = [];
    let saved = defaultSettings();
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = String(input);
        const method = init?.method ?? "GET";
        const body = typeof init?.body === "string" ? init.body : undefined;
        calls.push({ method, url, body });
        if (url === "/api/settings/search" && method === "GET") {
          return jsonResponse(saved);
        }
        if (url === "/api/settings/search" && method === "PUT") {
          const parsed = JSON.parse(body ?? "{}");
          saved = defaultSettings({
            provider: parsed.provider,
            searxngUrl: parsed.searxngUrl ?? saved.searxngUrl,
            configured: true,
            hasApiKey: Boolean(parsed.tavilyApiKey || parsed.braveApiKey),
            apiKeyMasked: parsed.tavilyApiKey ? "••••••••cret" : null,
            keys: {
              tavily: parsed.tavilyApiKey
                ? { configured: true, apiKeyMasked: "••••••••cret" }
                : saved.keys.tavily,
              brave: parsed.braveApiKey
                ? { configured: true, apiKeyMasked: "••••••••key" }
                : saved.keys.brave,
            },
          });
          return jsonResponse(saved);
        }
        if (url === "/api/settings/search/test" && method === "POST") {
          const parsed = JSON.parse(body ?? "{}");
          return jsonResponse({
            provider: parsed.provider ?? saved.provider,
            ok: true,
            latencyMs: 18,
            detail: "Search returned 1 result(s)",
            resultCount: 1,
          } satisfies SearchTestResponse);
        }
        return jsonResponse({ error: { message: "not found" } }, 404);
      }),
    );

    const { result } = renderHook(() => useSearchSettings(), { wrapper });
    await waitFor(() => expect(result.current.loading).toBe(false));
    expect(result.current.settings?.provider).toBe("duckduckgo");
    expect(result.current.provider).toBe("duckduckgo");
    expect(result.current.notice).toBeNull();

    act(() => {
      result.current.setProvider("tavily");
      result.current.setApiKeyDraft("tvly-secret");
    });
    await act(async () => {
      await result.current.save();
    });
    const putCall = calls.find(
      (call) => call.method === "PUT" && call.url === "/api/settings/search",
    );
    expect(putCall?.body).toBeTruthy();
    const putBody = JSON.parse(putCall!.body!);
    expect(putBody.provider).toBe("tavily");
    expect(putBody.tavilyApiKey).toBe("tvly-secret");
    expect(result.current.settings?.provider).toBe("tavily");
    expect(result.current.keysStatus?.tavily.configured).toBe(true);
    expect(result.current.apiKeyDraft).toBe("");
    expect(result.current.notice?.kind).toBe("ok");

    await act(async () => {
      await result.current.testConnection();
    });
    const testCall = calls.find(
      (call) =>
        call.method === "POST" && call.url === "/api/settings/search/test",
    );
    expect(JSON.parse(testCall!.body!)).toEqual({ provider: "tavily" });
    expect(result.current.notice?.kind).toBe("ok");
    expect(result.current.notice?.text).toContain("1");
  });

  it("saves a SearXNG endpoint and reports connection test failures", async () => {
    const calls: Array<{ method: string; url: string; body?: string }> = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = String(input);
        const method = init?.method ?? "GET";
        const body = typeof init?.body === "string" ? init.body : undefined;
        calls.push({ method, url, body });
        if (url === "/api/settings/search" && method === "GET") {
          return jsonResponse(defaultSettings());
        }
        if (url === "/api/settings/search" && method === "PUT") {
          const parsed = JSON.parse(body ?? "{}");
          return jsonResponse(
            defaultSettings({
              provider: parsed.provider,
              searxngUrl: parsed.searxngUrl,
              endpoint: parsed.searxngUrl,
            }),
          );
        }
        if (url === "/api/settings/search/test" && method === "POST") {
          return jsonResponse({
            provider: "searxng",
            ok: false,
            latencyMs: 5,
            detail: "SearXNG endpoint unreachable",
            resultCount: 0,
          } satisfies SearchTestResponse);
        }
        return jsonResponse({ error: { message: "not found" } }, 404);
      }),
    );

    const { result } = renderHook(() => useSearchSettings(), { wrapper });
    await waitFor(() => expect(result.current.loading).toBe(false));
    act(() => {
      result.current.setProvider("searxng");
      result.current.setSearxngUrl("https://search.example.com/");
    });
    // Test connection persists dirty drafts first so the endpoint and provider are live.
    await act(async () => {
      await result.current.testConnection();
    });
    const putBody = JSON.parse(
      calls.find((call) => call.method === "PUT")!.body!,
    );
    expect(putBody).toMatchObject({
      provider: "searxng",
      searxngUrl: "https://search.example.com/",
    });
    expect(calls.some((call) => call.method === "POST")).toBe(true);
    expect(result.current.notice?.kind).toBe("error");
    expect(result.current.notice?.text).toContain("unreachable");
  });
});
