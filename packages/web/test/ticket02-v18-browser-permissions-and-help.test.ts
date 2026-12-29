import { StrictMode, createElement, type ReactNode } from "react";
import { act, cleanup, renderHook, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { BrowserPermissionMatrix } from "@muse/shared";
import { useBrowserSettings } from "../src/hooks/use-browser-settings";
import { useHelpDiagnostics } from "../src/hooks/use-help-diagnostics";
import { usePermissionsSettings } from "../src/hooks/use-permissions-settings";
import { LocaleProvider } from "../src/lib/i18n";

function wrapper({ children }: { children: ReactNode }) {
  return createElement(LocaleProvider, null, children);
}

function strictWrapper({ children }: { children: ReactNode }) {
  return createElement(
    StrictMode,
    null,
    createElement(LocaleProvider, null, children),
  );
}

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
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

const INITIAL_PERMS: BrowserPermissionMatrix = {
  visit: "allow",
  form: "ask",
  download: "allow",
  upload: "ask",
  credentials: "ask",
};

describe("Ticket 02 v18 useBrowserSettings per-key concurrency and lifecycle hardening", () => {
  beforeEach(() => {
    window.localStorage.setItem("muse.locale", "en");
  });

  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
    window.localStorage.clear();
  });

  it("merges concurrent cross-key setPermission updates without clobbering sibling keys", async () => {
    const visitPut = deferred<Response>();
    const downloadPut = deferred<Response>();

    vi.stubGlobal(
      "fetch",
      vi.fn((input: RequestInfo | URL, init: RequestInit = {}) => {
        const url = String(input);
        const method = init.method ?? "GET";
        if (url === "/api/settings/browser-permissions" && method === "GET") {
          return Promise.resolve(jsonResponse({ permissions: INITIAL_PERMS }));
        }
        if (url === "/api/browser/state") {
          return Promise.resolve(jsonResponse({ browser: null }));
        }
        if (url === "/api/settings/browser-permissions" && method === "PUT") {
          const body = JSON.parse(String(init.body ?? "{}")) as Record<string, string>;
          if ("visit" in body) return visitPut.promise;
          if ("download" in body) return downloadPut.promise;
        }
        return Promise.resolve(jsonResponse({}));
      }),
    );

    const { result } = renderHook(() => useBrowserSettings(), { wrapper });
    await waitFor(() => expect(result.current.loading).toBe(false));

    act(() => {
      void result.current.setPermission("visit", "deny");
      void result.current.setPermission("download", "ask");
    });
    expect(result.current.values.visit).toBe("deny");
    expect(result.current.values.download).toBe("ask");

    // download finishes first with a stale visit value.
    await act(async () => {
      downloadPut.resolve(
        jsonResponse({
          permissions: { ...INITIAL_PERMS, visit: "allow", download: "ask" },
        }),
      );
    });
    expect(result.current.values.visit).toBe("deny");
    expect(result.current.values.download).toBe("ask");

    // visit finishes second with a stale download value.
    await act(async () => {
      visitPut.resolve(
        jsonResponse({
          permissions: { ...INITIAL_PERMS, visit: "deny", download: "allow" },
        }),
      );
    });
    expect(result.current.values.visit).toBe("deny");
    expect(result.current.values.download).toBe("ask");
  });

  it("rolls back only the failing key without clobbering a concurrent sibling update", async () => {
    const visitPut = deferred<Response>();
    const formPut = deferred<Response>();

    vi.stubGlobal(
      "fetch",
      vi.fn((input: RequestInfo | URL, init: RequestInit = {}) => {
        const url = String(input);
        const method = init.method ?? "GET";
        if (url === "/api/settings/browser-permissions" && method === "GET") {
          return Promise.resolve(jsonResponse({ permissions: INITIAL_PERMS }));
        }
        if (url === "/api/browser/state") {
          return Promise.resolve(jsonResponse({ browser: null }));
        }
        if (url === "/api/settings/browser-permissions" && method === "PUT") {
          const body = JSON.parse(String(init.body ?? "{}")) as Record<string, string>;
          if ("visit" in body) return visitPut.promise;
          if ("form" in body) return formPut.promise;
        }
        return Promise.resolve(jsonResponse({}));
      }),
    );

    const { result } = renderHook(() => useBrowserSettings(), { wrapper });
    await waitFor(() => expect(result.current.loading).toBe(false));

    act(() => {
      void result.current.setPermission("visit", "deny");
      void result.current.setPermission("form", "allow");
    });

    await act(async () => {
      formPut.resolve(
        jsonResponse({
          permissions: { ...INITIAL_PERMS, form: "allow" },
        }),
      );
    });
    await act(async () => {
      visitPut.resolve(
        jsonResponse(
          { error: { code: "INTERNAL", message: "Permission save failed" } },
          500,
        ),
      );
    });

    expect(result.current.values.visit).toBe("allow");
    expect(result.current.values.form).toBe("allow");
    expect(result.current.notice?.kind).toBe("error");
    expect(result.current.notice?.text).toContain("Permission save failed");
  });

  it("handles same-key rapid mutations: ignores stale settle/reject and rolls back to server-confirmed value", async () => {
    const seqPuts: Array<ReturnType<typeof deferred<Response>>> = [];

    vi.stubGlobal(
      "fetch",
      vi.fn((input: RequestInfo | URL, init: RequestInit = {}) => {
        const url = String(input);
        const method = init.method ?? "GET";
        if (url === "/api/settings/browser-permissions" && method === "GET") {
          return Promise.resolve(jsonResponse({ permissions: INITIAL_PERMS }));
        }
        if (url === "/api/browser/state") {
          return Promise.resolve(jsonResponse({ browser: null }));
        }
        if (url === "/api/settings/browser-permissions" && method === "PUT") {
          const d = deferred<Response>();
          seqPuts.push(d);
          return d.promise;
        }
        return Promise.resolve(jsonResponse({}));
      }),
    );

    const { result } = renderHook(() => useBrowserSettings(), { wrapper });
    await waitFor(() => expect(result.current.loading).toBe(false));

    // Scenario A: seq 2 resolves first, seq 1 later rejects.
    act(() => {
      void result.current.setPermission("visit", "ask");
      void result.current.setPermission("visit", "deny");
    });
    await act(async () => {
      seqPuts[1]!.resolve(
        jsonResponse({ permissions: { ...INITIAL_PERMS, visit: "deny" } }),
      );
    });
    expect(result.current.values.visit).toBe("deny");

    await act(async () => {
      seqPuts[0]!.reject(new Error("stale failure"));
    });
    expect(result.current.values.visit).toBe("deny");
    expect(result.current.notice).toBeNull();

    // Scenario B: seq 3 resolves with stale value after seq 4 already set "allow".
    act(() => {
      void result.current.setPermission("visit", "ask");
      void result.current.setPermission("visit", "allow");
    });
    await act(async () => {
      seqPuts[3]!.resolve(
        jsonResponse({ permissions: { ...INITIAL_PERMS, visit: "allow" } }),
      );
    });
    await act(async () => {
      seqPuts[2]!.resolve(
        jsonResponse({ permissions: { ...INITIAL_PERMS, visit: "ask" } }),
      );
    });
    expect(result.current.values.visit).toBe("allow");

    // Scenario C: seq 5 fails then seq 6 fails -> rolls back to last server-confirmed "allow", not optimistic "ask".
    act(() => {
      void result.current.setPermission("visit", "ask");
      void result.current.setPermission("visit", "deny");
    });
    await act(async () => {
      seqPuts[4]!.reject(new Error("first failed"));
    });
    await act(async () => {
      seqPuts[5]!.reject(new Error("second failed"));
    });
    expect(result.current.values.visit).toBe("allow");
    expect(result.current.notice?.kind).toBe("error");
    expect(result.current.notice?.text).toContain("second failed");

    // Scenario D: seq 7 ("ask") is slow and seq 8 ("deny") fails first -> when seq 7 resolves later, UI syncs to server-confirmed "ask".
    act(() => {
      void result.current.setPermission("visit", "ask");
      void result.current.setPermission("visit", "deny");
    });
    await act(async () => {
      seqPuts[7]!.reject(new Error("latest rejected"));
    });
    expect(result.current.values.visit).toBe("allow");
    await act(async () => {
      seqPuts[6]!.resolve(
        jsonResponse({ permissions: { ...INITIAL_PERMS, visit: "ask" } }),
      );
    });
    expect(result.current.values.visit).toBe("ask");
  });

  it("preserves mutated keys when a stale initial GET resolves late while applying untouched keys", async () => {
    const initialGet = deferred<Response>();

    vi.stubGlobal(
      "fetch",
      vi.fn((input: RequestInfo | URL, init: RequestInit = {}) => {
        const url = String(input);
        const method = init.method ?? "GET";
        if (url === "/api/settings/browser-permissions" && method === "GET") {
          return initialGet.promise;
        }
        if (url === "/api/browser/state") {
          return Promise.resolve(jsonResponse({ browser: null }));
        }
        if (url === "/api/settings/browser-permissions" && method === "PUT") {
          return Promise.resolve(
            jsonResponse({ permissions: { ...INITIAL_PERMS, visit: "deny" } }),
          );
        }
        return Promise.resolve(jsonResponse({}));
      }),
    );

    const { result } = renderHook(() => useBrowserSettings(), { wrapper });

    await act(async () => {
      await result.current.setPermission("visit", "deny");
    });
    expect(result.current.values.visit).toBe("deny");

    await act(async () => {
      initialGet.resolve(
        jsonResponse({
          permissions: {
            visit: "allow",
            form: "deny",
            download: "deny",
            upload: "allow",
            credentials: "deny",
          },
        }),
      );
    });

    await waitFor(() => expect(result.current.loading).toBe(false));
    expect(result.current.values).toEqual({
      visit: "deny",
      form: "deny",
      download: "deny",
      upload: "allow",
      credentials: "deny",
    });
  });

  it("works under React StrictMode, deduplicates clearCookies, and suppresses post-unmount updates", async () => {
    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    const pendingClear = deferred<Response>();
    let clearCalls = 0;

    vi.stubGlobal(
      "fetch",
      vi.fn((input: RequestInfo | URL, init: RequestInit = {}) => {
        const url = String(input);
        const method = init.method ?? "GET";
        if (url === "/api/settings/browser-permissions" && method === "GET") {
          return Promise.resolve(jsonResponse({ permissions: INITIAL_PERMS }));
        }
        if (url === "/api/browser/state") {
          return Promise.resolve(jsonResponse({ browser: null }));
        }
        if (url === "/api/browser/clear-cookies" && method === "POST") {
          clearCalls += 1;
          return pendingClear.promise;
        }
        return Promise.resolve(jsonResponse({}));
      }),
    );

    const strict = renderHook(() => useBrowserSettings(), {
      wrapper: strictWrapper,
    });
    await waitFor(() => expect(strict.result.current.loading).toBe(false));
    expect(strict.result.current.values).toEqual(INITIAL_PERMS);

    act(() => {
      void strict.result.current.clearCookies();
      void strict.result.current.clearCookies();
    });
    expect(clearCalls).toBe(1);
    expect(strict.result.current.clearing).toBe(true);
    await act(async () => {
      pendingClear.resolve(jsonResponse({ cleared: true }));
    });
    await waitFor(() => expect(strict.result.current.clearing).toBe(false));
    expect(strict.result.current.notice?.kind).toBe("ok");
    strict.unmount();

    const lateGet = deferred<Response>();
    const latePut = deferred<Response>();
    const lateClear = deferred<Response>();
    vi.stubGlobal(
      "fetch",
      vi.fn((input: RequestInfo | URL, init: RequestInit = {}) => {
        const url = String(input);
        const method = init.method ?? "GET";
        if (url === "/api/settings/browser-permissions" && method === "GET") {
          return lateGet.promise;
        }
        if (url === "/api/settings/browser-permissions" && method === "PUT") {
          return latePut.promise;
        }
        if (url === "/api/browser/state") {
          return Promise.resolve(jsonResponse({ browser: null }));
        }
        if (url === "/api/browser/clear-cookies" && method === "POST") {
          return lateClear.promise;
        }
        return Promise.resolve(jsonResponse({}));
      }),
    );

    const h = renderHook(() => useBrowserSettings(), { wrapper });
    act(() => {
      void h.result.current.setPermission("visit", "deny");
      void h.result.current.clearCookies();
    });
    h.unmount();
    await act(async () => {
      lateGet.resolve(jsonResponse({ permissions: INITIAL_PERMS }));
      latePut.reject(new Error("after unmount put"));
      lateClear.resolve(jsonResponse({ cleared: true }));
    });
    expect(errorSpy).not.toHaveBeenCalled();
  });
});

describe("Ticket 02 v18 usePermissionsSettings lifecycle and reset race hardening", () => {
  beforeEach(() => {
    window.localStorage.setItem("muse.locale", "en");
  });

  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
    window.localStorage.clear();
  });

  it("ignores stale initial Promise.all resolve and reject after setConnector or setNetwork", async () => {
    const initialPresets = deferred<Response>();
    const initialDomains = deferred<Response>();
    const initialOverview = deferred<Response>();
    const overviewAfterSave = deferred<Response>();
    let overviewCalls = 0;

    vi.stubGlobal(
      "fetch",
      vi.fn((input: RequestInfo | URL, init: RequestInit = {}) => {
        const url = String(input);
        const method = init.method ?? "GET";
        if (url === "/api/settings/permission-presets" && method === "GET") {
          return initialPresets.promise;
        }
        if (url === "/api/sentinel/passthrough" && method === "GET") {
          return initialDomains.promise;
        }
        if (url === "/api/settings/permissions-overview") {
          overviewCalls += 1;
          return overviewCalls === 1
            ? initialOverview.promise
            : overviewAfterSave.promise;
        }
        if (url === "/api/settings/permission-presets" && method === "PUT") {
          const body = JSON.parse(String(init.body ?? "{}")) as Record<string, string>;
          return Promise.resolve(
            jsonResponse({
              presets: {
                connectorDefault: body.connectorDefault ?? "partial",
                networkDefault: body.networkDefault ?? "partial",
              },
            }),
          );
        }
        return Promise.resolve(jsonResponse({ groups: [] }));
      }),
    );

    const { result } = renderHook(() => usePermissionsSettings(), { wrapper });
    await act(async () => {
      const p = result.current.setConnector("always");
      overviewAfterSave.resolve(jsonResponse({ groups: [] }));
      await p;
    });
    expect(result.current.connectorDefault).toBe("always");
    expect(result.current.loading).toBe(false);

    await act(async () => {
      initialPresets.resolve(
        jsonResponse({
          presets: { connectorDefault: "partial", networkDefault: "never" },
        }),
      );
      initialDomains.resolve(
        jsonResponse({
          passthroughDomains: [
            {
              id: "dom-1",
              domain: "docs.example.com",
              description: "Docs",
              enabled: true,
              createdAt: "2026-12-29T00:00:00.000Z",
              updatedAt: "2026-12-29T00:00:00.000Z",
            },
          ],
        }),
      );
      initialOverview.resolve(jsonResponse({ groups: [] }));
    });
    // Mutated connectorDefault stays "always", while untouched sibling networkDefault & passthroughDomains hydrate cleanly.
    expect(result.current.connectorDefault).toBe("always");
    expect(result.current.networkDefault).toBe("never");
    expect(result.current.domains.map((d) => d.domain)).toEqual([
      "docs.example.com",
    ]);
    expect(result.current.loading).toBe(false);

    // Late initial Promise.all rejection after setNetwork resolves.
    const lateRejectPresets = deferred<Response>();
    vi.stubGlobal(
      "fetch",
      vi.fn((input: RequestInfo | URL, init: RequestInit = {}) => {
        const url = String(input);
        const method = init.method ?? "GET";
        if (url === "/api/settings/permission-presets" && method === "GET") {
          return lateRejectPresets.promise;
        }
        if (url === "/api/sentinel/passthrough" && method === "GET") {
          return Promise.resolve(jsonResponse({ passthroughDomains: [] }));
        }
        if (url === "/api/settings/permissions-overview") {
          return Promise.resolve(jsonResponse({ groups: [] }));
        }
        if (url === "/api/settings/permission-presets" && method === "PUT") {
          return Promise.resolve(
            jsonResponse({
              presets: { connectorDefault: "partial", networkDefault: "never" },
            }),
          );
        }
        return Promise.resolve(jsonResponse({}));
      }),
    );
    const second = renderHook(() => usePermissionsSettings(), { wrapper });
    await act(async () => {
      await second.result.current.setNetwork("never");
    });
    await act(async () => {
      lateRejectPresets.reject(new Error("late initial failure"));
    });
    expect(second.result.current.networkDefault).toBe("never");
    expect(second.result.current.notice).toBeNull();
  });

  it("ignores stale initial Promise.all resolving after resetDefaults()", async () => {
    const initialPresets = deferred<Response>();
    const initialDomains = deferred<Response>();
    const initialOverview = deferred<Response>();
    let resetDone = false;

    vi.stubGlobal(
      "fetch",
      vi.fn((input: RequestInfo | URL, init: RequestInit = {}) => {
        const url = String(input);
        const method = init.method ?? "GET";
        if (url === "/api/settings/permission-presets" && method === "GET") {
          return initialPresets.promise;
        }
        if (url === "/api/sentinel/passthrough" && method === "GET") {
          return resetDone
            ? Promise.resolve(jsonResponse({ passthroughDomains: [] }))
            : initialDomains.promise;
        }
        if (url === "/api/settings/permissions-overview") {
          return resetDone
            ? Promise.resolve(jsonResponse({ groups: [] }))
            : initialOverview.promise;
        }
        if (url === "/api/settings/permissions/reset" && method === "POST") {
          resetDone = true;
          return Promise.resolve(
            jsonResponse({
              presets: { connectorDefault: "partial", networkDefault: "partial" },
            }),
          );
        }
        return Promise.resolve(jsonResponse({}));
      }),
    );

    const { result } = renderHook(() => usePermissionsSettings(), { wrapper });
    await act(async () => {
      await result.current.resetDefaults();
    });
    expect(result.current.connectorDefault).toBe("partial");
    expect(result.current.networkDefault).toBe("partial");
    expect(result.current.notice).toEqual({
      kind: "ok",
      text: "Approval defaults restored.",
    });

    await act(async () => {
      initialPresets.resolve(
        jsonResponse({
          presets: { connectorDefault: "always", networkDefault: "always" },
        }),
      );
      initialDomains.resolve(jsonResponse({ passthroughDomains: [] }));
      initialOverview.resolve(jsonResponse({ groups: [] }));
    });
    expect(result.current.connectorDefault).toBe("partial");
    expect(result.current.networkDefault).toBe("partial");
    expect(result.current.notice).toEqual({
      kind: "ok",
      text: "Approval defaults restored.",
    });
  });

  it("invalidates in-flight setConnector and setNetwork updates when resetDefaults() starts (both settle orders)", async () => {
    const connectorPut = deferred<Response>();
    const networkPut = deferred<Response>();
    const resetPost = deferred<Response>();

    vi.stubGlobal(
      "fetch",
      vi.fn((input: RequestInfo | URL, init: RequestInit = {}) => {
        const url = String(input);
        const method = init.method ?? "GET";
        if (url === "/api/settings/permission-presets" && method === "GET") {
          return Promise.resolve(
            jsonResponse({
              presets: { connectorDefault: "partial", networkDefault: "partial" },
            }),
          );
        }
        if (url === "/api/sentinel/passthrough" && method === "GET") {
          return Promise.resolve(jsonResponse({ passthroughDomains: [] }));
        }
        if (url === "/api/settings/permissions-overview") {
          return Promise.resolve(jsonResponse({ groups: [] }));
        }
        if (url === "/api/settings/permission-presets" && method === "PUT") {
          const body = JSON.parse(String(init.body ?? "{}")) as Record<string, string>;
          if ("connectorDefault" in body) return connectorPut.promise;
          if ("networkDefault" in body) return networkPut.promise;
        }
        if (url === "/api/settings/permissions/reset" && method === "POST") {
          return resetPost.promise;
        }
        return Promise.resolve(jsonResponse({}));
      }),
    );

    const { result } = renderHook(() => usePermissionsSettings(), { wrapper });
    await waitFor(() => expect(result.current.loading).toBe(false));

    act(() => {
      void result.current.setConnector("always");
      void result.current.setNetwork("never");
      void result.current.resetDefaults();
    });

    // Order A: reset settles before stale setConnector/setNetwork.
    await act(async () => {
      resetPost.resolve(
        jsonResponse({
          presets: { connectorDefault: "partial", networkDefault: "partial" },
        }),
      );
    });
    await waitFor(() => expect(result.current.busy).toBe(false));
    expect(result.current.connectorDefault).toBe("partial");
    expect(result.current.networkDefault).toBe("partial");
    expect(result.current.notice).toEqual({
      kind: "ok",
      text: "Approval defaults restored.",
    });

    await act(async () => {
      connectorPut.resolve(
        jsonResponse({
          presets: { connectorDefault: "always", networkDefault: "partial" },
        }),
      );
      networkPut.resolve(
        jsonResponse(
          { error: { code: "INTERNAL", message: "stale network error" } },
          500,
        ),
      );
    });
    expect(result.current.connectorDefault).toBe("partial");
    expect(result.current.networkDefault).toBe("partial");
    expect(result.current.notice).toEqual({
      kind: "ok",
      text: "Approval defaults restored.",
    });

    // Order B: in-flight setConnector resolves AFTER resetDefaults() starts but BEFORE reset settles.
    const connectorPut2 = deferred<Response>();
    const resetPost2 = deferred<Response>();
    vi.stubGlobal(
      "fetch",
      vi.fn((input: RequestInfo | URL, init: RequestInit = {}) => {
        const url = String(input);
        const method = init.method ?? "GET";
        if (url === "/api/settings/permission-presets" && method === "GET") {
          return Promise.resolve(
            jsonResponse({
              presets: { connectorDefault: "partial", networkDefault: "partial" },
            }),
          );
        }
        if (url === "/api/sentinel/passthrough" && method === "GET") {
          return Promise.resolve(jsonResponse({ passthroughDomains: [] }));
        }
        if (url === "/api/settings/permissions-overview") {
          return Promise.resolve(jsonResponse({ groups: [] }));
        }
        if (url === "/api/settings/permission-presets" && method === "PUT") {
          return connectorPut2.promise;
        }
        if (url === "/api/settings/permissions/reset" && method === "POST") {
          return resetPost2.promise;
        }
        return Promise.resolve(jsonResponse({}));
      }),
    );

    const second = renderHook(() => usePermissionsSettings(), { wrapper });
    await waitFor(() => expect(second.result.current.loading).toBe(false));
    act(() => {
      void second.result.current.setConnector("always");
      void second.result.current.resetDefaults();
    });
    await act(async () => {
      connectorPut2.resolve(
        jsonResponse({
          presets: { connectorDefault: "always", networkDefault: "partial" },
        }),
      );
    });
    await act(async () => {
      resetPost2.resolve(
        jsonResponse({
          presets: { connectorDefault: "partial", networkDefault: "partial" },
        }),
      );
    });
    await waitFor(() => expect(second.result.current.busy).toBe(false));
    expect(second.result.current.connectorDefault).toBe("partial");
  });

  it("rolls back rapid double-failing preset mutations to the last server-confirmed value", async () => {
    const puts: Array<ReturnType<typeof deferred<Response>>> = [];
    vi.stubGlobal(
      "fetch",
      vi.fn((input: RequestInfo | URL, init: RequestInit = {}) => {
        const url = String(input);
        const method = init.method ?? "GET";
        if (url === "/api/settings/permission-presets" && method === "GET") {
          return Promise.resolve(
            jsonResponse({
              presets: { connectorDefault: "partial", networkDefault: "partial" },
            }),
          );
        }
        if (url === "/api/sentinel/passthrough" && method === "GET") {
          return Promise.resolve(jsonResponse({ passthroughDomains: [] }));
        }
        if (url === "/api/settings/permissions-overview") {
          return Promise.resolve(jsonResponse({ groups: [] }));
        }
        if (url === "/api/settings/permission-presets" && method === "PUT") {
          const d = deferred<Response>();
          puts.push(d);
          return d.promise;
        }
        return Promise.resolve(jsonResponse({}));
      }),
    );

    const { result } = renderHook(() => usePermissionsSettings(), { wrapper });
    await waitFor(() => expect(result.current.loading).toBe(false));

    act(() => {
      void result.current.setConnector("always");
      void result.current.setConnector("never");
    });
    await act(async () => {
      puts[0]!.reject(new Error("first failed"));
    });
    await act(async () => {
      puts[1]!.reject(new Error("second failed"));
    });
    expect(result.current.connectorDefault).toBe("partial");
    expect(result.current.notice?.kind).toBe("error");
    expect(result.current.notice?.text).toContain("second failed");

    // Earlier seq resolves AFTER later seq rejects -> UI reconciles with server-confirmed "always".
    act(() => {
      void result.current.setConnector("always");
      void result.current.setConnector("never");
    });
    await act(async () => {
      puts[3]!.reject(new Error("newer preset failed"));
    });
    expect(result.current.connectorDefault).toBe("partial");
    await act(async () => {
      puts[2]!.resolve(
        jsonResponse({
          presets: { connectorDefault: "always", networkDefault: "partial" },
        }),
      );
    });
    expect(result.current.connectorDefault).toBe("always");
  });

  it("clears loading when resetDefaults() rejects while initial load is still in flight", async () => {
    const initialPresets = deferred<Response>();
    vi.stubGlobal(
      "fetch",
      vi.fn((input: RequestInfo | URL, init: RequestInit = {}) => {
        const url = String(input);
        const method = init.method ?? "GET";
        if (url === "/api/settings/permission-presets" && method === "GET") {
          return initialPresets.promise;
        }
        if (url === "/api/sentinel/passthrough" && method === "GET") {
          return initialPresets.promise;
        }
        if (url === "/api/settings/permissions-overview") {
          return initialPresets.promise;
        }
        if (url === "/api/settings/permissions/reset" && method === "POST") {
          return Promise.resolve(
            jsonResponse(
              { error: { code: "INTERNAL", message: "reset failed" } },
              500,
            ),
          );
        }
        return Promise.resolve(jsonResponse({}));
      }),
    );

    const { result } = renderHook(() => usePermissionsSettings(), { wrapper });
    expect(result.current.loading).toBe(true);
    await act(async () => {
      await result.current.resetDefaults();
    });
    expect(result.current.loading).toBe(false);
    expect(result.current.busy).toBe(false);
    expect(result.current.notice?.kind).toBe("error");
    expect(result.current.notice?.text).toContain("reset failed");
  });

  it("works under React StrictMode, deduplicates same-tick resetDefaults(), and suppresses post-unmount updates", async () => {
    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    const pendingReset = deferred<Response>();
    let resetCalls = 0;

    vi.stubGlobal(
      "fetch",
      vi.fn((input: RequestInfo | URL, init: RequestInit = {}) => {
        const url = String(input);
        const method = init.method ?? "GET";
        if (url === "/api/settings/permission-presets" && method === "GET") {
          return Promise.resolve(
            jsonResponse({
              presets: { connectorDefault: "always", networkDefault: "never" },
            }),
          );
        }
        if (url === "/api/sentinel/passthrough" && method === "GET") {
          return Promise.resolve(jsonResponse({ passthroughDomains: [] }));
        }
        if (url === "/api/settings/permissions-overview") {
          return Promise.resolve(jsonResponse({ groups: [] }));
        }
        if (url === "/api/settings/permissions/reset" && method === "POST") {
          resetCalls += 1;
          return pendingReset.promise;
        }
        return Promise.resolve(jsonResponse({}));
      }),
    );

    const strict = renderHook(() => usePermissionsSettings(), {
      wrapper: strictWrapper,
    });
    await waitFor(() => expect(strict.result.current.loading).toBe(false));
    expect(strict.result.current.connectorDefault).toBe("always");
    expect(strict.result.current.networkDefault).toBe("never");

    act(() => {
      void strict.result.current.resetDefaults();
      void strict.result.current.resetDefaults();
    });
    expect(resetCalls).toBe(1);
    expect(strict.result.current.busy).toBe(true);
    await act(async () => {
      pendingReset.resolve(
        jsonResponse({
          presets: { connectorDefault: "partial", networkDefault: "partial" },
        }),
      );
    });
    await waitFor(() => expect(strict.result.current.busy).toBe(false));
    expect(strict.result.current.connectorDefault).toBe("partial");
    strict.unmount();

    const lateReset = deferred<Response>();
    vi.stubGlobal(
      "fetch",
      vi.fn((input: RequestInfo | URL, init: RequestInit = {}) => {
        const url = String(input);
        const method = init.method ?? "GET";
        if (url === "/api/settings/permissions/reset" && method === "POST") {
          return lateReset.promise;
        }
        return Promise.resolve(
          jsonResponse({
            presets: { connectorDefault: "partial", networkDefault: "partial" },
            passthroughDomains: [],
            groups: [],
          }),
        );
      }),
    );
    const unmounted = renderHook(() => usePermissionsSettings(), { wrapper });
    act(() => {
      void unmounted.result.current.resetDefaults();
    });
    unmounted.unmount();
    await act(async () => {
      lateReset.reject(new Error("after unmount reset"));
    });
    expect(errorSpy).not.toHaveBeenCalled();
  });
});

describe("Ticket 02 v18 useHelpDiagnostics concurrency, lifecycle and typed notice hardening", () => {
  let originalClipboard: PropertyDescriptor | undefined;
  let originalExecCommand: PropertyDescriptor | undefined;

  beforeEach(() => {
    window.localStorage.setItem("muse.locale", "en");
    originalClipboard = Object.getOwnPropertyDescriptor(navigator, "clipboard");
    originalExecCommand = Object.getOwnPropertyDescriptor(document, "execCommand");
  });

  afterEach(() => {
    cleanup();
    if (originalClipboard) {
      Object.defineProperty(navigator, "clipboard", originalClipboard);
    } else {
      delete (navigator as unknown as Record<string, unknown>).clipboard;
    }
    if (originalExecCommand) {
      Object.defineProperty(document, "execCommand", originalExecCommand);
    } else {
      delete (document as unknown as Record<string, unknown>).execCommand;
    }
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
    window.localStorage.clear();
  });

  it("sets typed ok/error notices in en and zh-CN for navigator.clipboard", async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, "clipboard", {
      value: { writeText },
      configurable: true,
    });
    vi.stubGlobal(
      "fetch",
      vi.fn(() => Promise.resolve(jsonResponse({ service: "muse-control", version: "1.8.0" }))),
    );

    const en = renderHook(() => useHelpDiagnostics(), { wrapper });
    await act(async () => {
      await en.result.current.copyDiagnostics();
    });
    expect(en.result.current.notice).toEqual({
      kind: "ok",
      text: "System diagnostics copied to clipboard.",
    });

    writeText.mockRejectedValueOnce(new Error("denied"));
    await act(async () => {
      await en.result.current.copyDiagnostics();
    });
    expect(en.result.current.notice).toEqual({
      kind: "error",
      text: "Unable to copy diagnostics from this browser.",
    });
    en.unmount();

    window.localStorage.setItem("muse.locale", "zh-CN");
    const zh = renderHook(() => useHelpDiagnostics(), { wrapper });
    await act(async () => {
      await zh.result.current.copyDiagnostics();
    });
    expect(zh.result.current.notice).toEqual({
      kind: "ok",
      text: "系统诊断信息已复制到剪贴板。",
    });
    writeText.mockRejectedValueOnce(new Error("denied"));
    await act(async () => {
      await zh.result.current.copyDiagnostics();
    });
    expect(zh.result.current.notice).toEqual({
      kind: "error",
      text: "当前浏览器无法复制诊断信息。",
    });
  });

  it("blocks same-tick duplicate copyDiagnostics() calls via busyRef and unlocks after settle/failure", async () => {
    const firstWrite = deferred<void>();
    const secondWrite = deferred<void>();
    let callCount = 0;
    const writeText = vi.fn(() => {
      callCount += 1;
      return callCount === 1 ? firstWrite.promise : secondWrite.promise;
    });
    Object.defineProperty(navigator, "clipboard", {
      value: { writeText },
      configurable: true,
    });
    vi.stubGlobal(
      "fetch",
      vi.fn(() => Promise.resolve(jsonResponse({ service: "muse-control", version: "1.8.0" }))),
    );

    const { result } = renderHook(() => useHelpDiagnostics(), { wrapper });
    act(() => {
      void result.current.copyDiagnostics();
      void result.current.copyDiagnostics();
    });
    expect(writeText).toHaveBeenCalledTimes(1);

    await act(async () => {
      firstWrite.reject(new Error("first failed"));
    });
    expect(result.current.notice).toEqual({
      kind: "error",
      text: "Unable to copy diagnostics from this browser.",
    });

    // Unlocked after rejection; next call runs and deduplicates again.
    act(() => {
      void result.current.copyDiagnostics();
      void result.current.copyDiagnostics();
    });
    expect(writeText).toHaveBeenCalledTimes(2);
    await act(async () => {
      secondWrite.resolve(undefined);
    });
    expect(result.current.notice).toEqual({
      kind: "ok",
      text: "System diagnostics copied to clipboard.",
    });
  });

  it("handles execCommand fallback (true, false, throw) and always removes temporary textarea", async () => {
    Object.defineProperty(navigator, "clipboard", {
      value: undefined,
      configurable: true,
    });
    const execCommand = vi.fn().mockReturnValue(true);
    Object.defineProperty(document, "execCommand", {
      value: execCommand,
      configurable: true,
    });
    vi.stubGlobal(
      "fetch",
      vi.fn(() => Promise.resolve(jsonResponse({ service: "muse-control", version: "1.8.0" }))),
    );

    const { result } = renderHook(() => useHelpDiagnostics(), { wrapper });
    await act(async () => {
      await result.current.copyDiagnostics();
    });
    expect(result.current.notice?.kind).toBe("ok");
    expect(document.querySelectorAll("textarea")).toHaveLength(0);

    execCommand.mockReturnValueOnce(false);
    await act(async () => {
      await result.current.copyDiagnostics();
    });
    expect(result.current.notice).toEqual({
      kind: "error",
      text: "Unable to copy diagnostics from this browser.",
    });
    expect(document.querySelectorAll("textarea")).toHaveLength(0);

    execCommand.mockImplementationOnce(() => {
      throw new Error("execCommand boom");
    });
    await act(async () => {
      await result.current.copyDiagnostics();
    });
    expect(result.current.notice).toEqual({
      kind: "error",
      text: "Unable to copy diagnostics from this browser.",
    });
    expect(document.querySelectorAll("textarea")).toHaveLength(0);
  });

  it("works under React StrictMode and suppresses post-unmount state updates", async () => {
    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    const pendingOverview = deferred<Response>();
    const pendingWrite = deferred<void>();
    Object.defineProperty(navigator, "clipboard", {
      value: { writeText: vi.fn(() => pendingWrite.promise) },
      configurable: true,
    });
    vi.stubGlobal(
      "fetch",
      vi.fn(() => pendingOverview.promise),
    );

    const strict = renderHook(() => useHelpDiagnostics(), {
      wrapper: strictWrapper,
    });
    act(() => {
      void strict.result.current.copyDiagnostics();
    });
    strict.unmount();

    await act(async () => {
      pendingOverview.resolve(jsonResponse({ service: "muse-control", version: "1.8.0" }));
      pendingWrite.reject(new Error("after unmount"));
    });
    expect(errorSpy).not.toHaveBeenCalled();
  });
});
