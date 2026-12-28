import { act, renderHook, waitFor } from "@testing-library/react";
import { createElement, type ReactNode } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type {
  SearchSettingsResponse,
  SearchTestResponse,
} from "@muse/shared";
import { useSearchSettings } from "../src/hooks/use-search-settings";
import { LocaleProvider } from "../src/lib/i18n";
import {
  buildSearchSettingsUpdateRequest,
  isSearchSettingsDraftDirty,
} from "../src/lib/search-settings-draft";

function wrapper({ children }: { children: ReactNode }) {
  return createElement(LocaleProvider, null, children);
}

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(body === null ? null : JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" },
  });
}

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (reason?: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

function makeSettings(
  overrides: Partial<SearchSettingsResponse> = {},
): SearchSettingsResponse {
  return {
    provider: "tavily",
    searxngUrl: null,
    endpoint: null,
    configured: true,
    hasApiKey: true,
    apiKeyMasked: "••••••••1234",
    keys: {
      tavily: { configured: true, apiKeyMasked: "••••••••1234" },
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

describe("Ticket 01 v16 search-settings-draft pure helpers", () => {
  it("builds tri-state update requests for preserve, clear, replace, and keyless providers", () => {
    const preserved = buildSearchSettingsUpdateRequest({
      provider: "tavily",
      searxngUrl: "   ",
      apiKeyDraft: "   ",
      clearApiKey: false,
    });
    expect(preserved).toEqual({ provider: "tavily", searxngUrl: null });
    expect(Object.hasOwn(preserved, "tavilyApiKey")).toBe(false);
    expect(Object.hasOwn(preserved, "braveApiKey")).toBe(false);

    const clearedTavily = buildSearchSettingsUpdateRequest({
      provider: "tavily",
      searxngUrl: "",
      apiKeyDraft: "   ",
      clearApiKey: true,
    });
    expect(clearedTavily).toEqual({
      provider: "tavily",
      searxngUrl: null,
      tavilyApiKey: null,
    });

    const clearedBrave = buildSearchSettingsUpdateRequest({
      provider: "brave",
      searxngUrl: " https://search.example.com/ ",
      apiKeyDraft: "",
      clearApiKey: true,
    });
    expect(clearedBrave).toEqual({
      provider: "brave",
      searxngUrl: "https://search.example.com/",
      braveApiKey: null,
    });

    // Non-empty replacement key wins over clearApiKey.
    const replaced = buildSearchSettingsUpdateRequest({
      provider: "tavily",
      searxngUrl: "",
      apiKeyDraft: "  tvly-next-9999  ",
      clearApiKey: true,
    });
    expect(replaced).toEqual({
      provider: "tavily",
      searxngUrl: null,
      tavilyApiKey: "tvly-next-9999",
    });

    // Keyless providers never emit API key fields.
    for (const provider of ["duckduckgo", "searxng"] as const) {
      const keyless = buildSearchSettingsUpdateRequest({
        provider,
        searxngUrl: provider === "searxng" ? "https://sx.example" : "",
        apiKeyDraft: "ignored-key",
        clearApiKey: true,
      });
      expect(Object.hasOwn(keyless, "apiKey")).toBe(false);
      expect(Object.hasOwn(keyless, "tavilyApiKey")).toBe(false);
      expect(Object.hasOwn(keyless, "braveApiKey")).toBe(false);
    }
  });

  it("detects dirty drafts including clearApiKey only for API-key providers", () => {
    const saved = makeSettings();
    expect(
      isSearchSettingsDraftDirty(
        {
          provider: "tavily",
          searxngUrl: "",
          apiKeyDraft: "",
          clearApiKey: false,
        },
        saved,
      ),
    ).toBe(false);

    expect(
      isSearchSettingsDraftDirty(
        {
          provider: "tavily",
          searxngUrl: "",
          apiKeyDraft: "",
          clearApiKey: true,
        },
        saved,
      ),
    ).toBe(true);

    expect(
      isSearchSettingsDraftDirty(
        {
          provider: "tavily",
          searxngUrl: "",
          apiKeyDraft: "tvly-new",
          clearApiKey: false,
        },
        saved,
      ),
    ).toBe(true);

    expect(
      isSearchSettingsDraftDirty(
        {
          provider: "duckduckgo",
          searxngUrl: "",
          apiKeyDraft: "ignored",
          clearApiKey: true,
        },
        makeSettings({
          provider: "duckduckgo",
          hasApiKey: false,
          apiKeyMasked: null,
        }),
      ),
    ).toBe(false);
  });
});

describe("Ticket 01 v16 useSearchSettings tri-state clearing, busyRef and mountedRef", () => {
  it("preserves blank keys, resets clearApiKey on typing/provider switch, and clears via save and testConnection", async () => {
    const calls: Array<{ method: string; url: string; body?: Record<string, unknown> }> = [];
    let current = makeSettings();
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = String(input);
        const method = init?.method ?? "GET";
        const body =
          typeof init?.body === "string"
            ? (JSON.parse(init.body) as Record<string, unknown>)
            : undefined;
        calls.push({ method, url, body });
        if (url === "/api/settings/search" && method === "GET") {
          return jsonResponse(current);
        }
        if (url === "/api/settings/search" && method === "PUT") {
          if (body?.tavilyApiKey === null) {
            current = makeSettings({
              configured: false,
              hasApiKey: false,
              apiKeyMasked: null,
              keys: {
                tavily: { configured: false, apiKeyMasked: null },
                brave: current.keys.brave,
              },
            });
          } else if (typeof body?.tavilyApiKey === "string") {
            current = makeSettings({
              configured: true,
              hasApiKey: true,
              apiKeyMasked: "••••••••9999",
              keys: {
                tavily: { configured: true, apiKeyMasked: "••••••••9999" },
                brave: current.keys.brave,
              },
            });
          }
          return jsonResponse(current);
        }
        if (url === "/api/settings/search/test" && method === "POST") {
          return jsonResponse({
            provider: String(body?.provider ?? current.provider) as SearchTestResponse["provider"],
            ok: false,
            latencyMs: 9,
            detail: "Search provider has no API key in the Vault",
            resultCount: 0,
          } satisfies SearchTestResponse);
        }
        return jsonResponse({ error: { message: "not found" } }, 404);
      }),
    );

    const { result } = renderHook(() => useSearchSettings(), { wrapper });
    await waitFor(() => expect(result.current.loading).toBe(false));

    // Saving blank preserves existing Vault key (omits tavilyApiKey).
    await act(async () => {
      await result.current.save();
    });
    const preservePut = calls.filter((call) => call.method === "PUT")[0];
    expect(preservePut?.body).toEqual({ provider: "tavily", searxngUrl: null });
    expect(preservePut?.body).not.toHaveProperty("tavilyApiKey");

    // Typing a non-empty replacement key resets clearApiKey to false.
    act(() => result.current.setClearApiKey(true));
    expect(result.current.clearApiKey).toBe(true);
    act(() => result.current.setApiKeyDraft("tvly-new-9999"));
    expect(result.current.clearApiKey).toBe(false);

    // Switching provider clears draft and resets clearApiKey.
    act(() => result.current.setClearApiKey(true));
    act(() => result.current.setProvider("brave"));
    expect(result.current.apiKeyDraft).toBe("");
    expect(result.current.clearApiKey).toBe(false);

    // Clearing Tavily key via save() sends tavilyApiKey: null and resets clearApiKey.
    act(() => {
      result.current.setProvider("tavily");
      result.current.setClearApiKey(true);
    });
    await act(async () => {
      await result.current.save();
    });
    const clearPut = calls.filter((call) => call.method === "PUT")[1];
    expect(clearPut?.body).toEqual({
      provider: "tavily",
      searxngUrl: null,
      tavilyApiKey: null,
    });
    expect(result.current.clearApiKey).toBe(false);
    expect(result.current.keysStatus?.tavily.configured).toBe(false);

    // testConnection() persists clearApiKey: true before testing.
    act(() => result.current.setClearApiKey(true));
    await act(async () => {
      await result.current.testConnection();
    });
    const testPut = calls.filter((call) => call.method === "PUT")[2];
    expect(testPut?.body).toEqual({
      provider: "tavily",
      searxngUrl: null,
      tavilyApiKey: null,
    });
    expect(calls.some((call) => call.method === "POST")).toBe(true);
    expect(result.current.clearApiKey).toBe(false);
  });

  it("blocks overlapping save and testConnection calls synchronously with busyRef and unlocks after failure", async () => {
    const saveGate = deferred<Response>();
    const testGate = deferred<Response>();
    const putCalls: number[] = [];
    const postCalls: number[] = [];
    let failNextPut = false;

    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = String(input);
        const method = init?.method ?? "GET";
        if (url === "/api/settings/search" && method === "GET") {
          return jsonResponse(makeSettings());
        }
        if (url === "/api/settings/search" && method === "PUT") {
          putCalls.push(putCalls.length + 1);
          if (failNextPut) {
            failNextPut = false;
            return jsonResponse({ error: { message: "boom" } }, 500);
          }
          return saveGate.promise;
        }
        if (url === "/api/settings/search/test" && method === "POST") {
          postCalls.push(postCalls.length + 1);
          return testGate.promise;
        }
        return jsonResponse({ error: { message: "not found" } }, 404);
      }),
    );

    const { result } = renderHook(() => useSearchSettings(), { wrapper });
    await waitFor(() => expect(result.current.loading).toBe(false));

    // Concurrent save() + testConnection() while save() is in flight.
    let firstSave!: Promise<void>;
    let dupSave!: Promise<void>;
    let blockedTest!: Promise<void>;
    act(() => {
      firstSave = result.current.save();
      dupSave = result.current.save();
      blockedTest = result.current.testConnection();
    });
    expect(putCalls).toHaveLength(1);
    expect(postCalls).toHaveLength(0);

    await act(async () => {
      saveGate.resolve(jsonResponse(makeSettings()));
      await Promise.all([firstSave, dupSave, blockedTest]);
    });
    expect(result.current.saving).toBe(false);
    expect(result.current.testing).toBe(false);

    // Concurrent testConnection() + save() while testConnection() is in flight.
    let firstTest!: Promise<void>;
    let blockedSave!: Promise<void>;
    let dupTest!: Promise<void>;
    act(() => {
      firstTest = result.current.testConnection();
      blockedSave = result.current.save();
      dupTest = result.current.testConnection();
    });
    expect(postCalls).toHaveLength(1);
    expect(putCalls).toHaveLength(1);

    await act(async () => {
      testGate.resolve(
        jsonResponse({
          provider: "tavily",
          ok: true,
          latencyMs: 5,
          detail: "ok",
          resultCount: 1,
        } satisfies SearchTestResponse),
      );
      await Promise.all([firstTest, blockedSave, dupTest]);
    });

    // Lock releases cleanly after a failed request.
    failNextPut = true;
    await act(async () => {
      await result.current.save();
    });
    expect(putCalls).toHaveLength(2);
    expect(result.current.saving).toBe(false);
    expect(result.current.notice?.kind).toBe("error");
  });

  it("ignores late load, save, and testConnection resolutions after unmount", async () => {
    const loadGate = deferred<Response>();
    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});

    vi.stubGlobal(
      "fetch",
      vi.fn(async () => loadGate.promise),
    );

    const first = renderHook(() => useSearchSettings(), { wrapper });
    first.unmount();
    await act(async () => {
      loadGate.resolve(jsonResponse(makeSettings()));
      await Promise.resolve();
    });

    const saveGate = deferred<Response>();
    const testGate = deferred<Response>();
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = String(input);
        const method = init?.method ?? "GET";
        if (url === "/api/settings/search" && method === "GET") {
          return jsonResponse(makeSettings());
        }
        if (url === "/api/settings/search" && method === "PUT") {
          return saveGate.promise;
        }
        return testGate.promise;
      }),
    );

    const second = renderHook(() => useSearchSettings(), { wrapper });
    await waitFor(() => expect(second.result.current.loading).toBe(false));
    let pendingSave!: Promise<void>;
    act(() => {
      pendingSave = second.result.current.save();
    });
    second.unmount();
    await act(async () => {
      saveGate.resolve(jsonResponse(makeSettings()));
      await pendingSave;
    });

    const third = renderHook(() => useSearchSettings(), { wrapper });
    await waitFor(() => expect(third.result.current.loading).toBe(false));
    let pendingTest!: Promise<void>;
    act(() => {
      pendingTest = third.result.current.testConnection();
    });
    third.unmount();
    await act(async () => {
      testGate.reject(new Error("aborted after unmount"));
      await pendingTest;
    });

    expect(errorSpy).not.toHaveBeenCalled();
  });
});
