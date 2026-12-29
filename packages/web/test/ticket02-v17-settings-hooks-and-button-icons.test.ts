import { act, renderHook } from "@testing-library/react";
import { createElement, type ReactNode } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type {
  HeartbeatSettingsDto,
  MemorySettingsResponse,
  OwnerSettingsDto,
} from "@muse/shared";
import { useHeartbeatSettings } from "../src/hooks/use-heartbeat-settings";
import { useMemorySettings } from "../src/hooks/use-memory-settings";
import { useOwnerSettings } from "../src/hooks/use-owner-settings";
import { LocaleProvider } from "../src/lib/i18n";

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

function makeHeartbeat(
  overrides: Partial<HeartbeatSettingsDto> = {},
): HeartbeatSettingsDto {
  return {
    enabled: true,
    intervalMinutes: 30,
    nextCheckAt: "2026-12-29T01:00:00.000Z",
    lastCheckedAt: null,
    updatedAt: "2026-12-29T00:00:00.000Z",
    ...overrides,
  };
}

function makeOwnerSettings(
  overrides: Partial<OwnerSettingsDto> = {},
): OwnerSettingsDto {
  return {
    timezone: "UTC",
    updatedAt: "2026-12-29T00:00:00.000Z",
    ...overrides,
  };
}

function makeMemorySettings(
  overrides: Partial<MemorySettingsResponse> = {},
): MemorySettingsResponse {
  return {
    autoExtract: true,
    embedding: { configured: false, provider: null, model: null },
    ...overrides,
  };
}

function makeModelSettings() {
  return {
    providers: [{ id: "openai", supportsEmbedding: true }],
    routes: {},
  };
}

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  window.localStorage.clear();
});

describe("Ticket 02 v17 useHeartbeatSettings lifecycle & concurrency hardening", () => {
  it("suppresses stale initial GET resolve and reject after handleSave succeeds", async () => {
    const staleResolveGate = deferred<Response>();
    const staleRejectGate = deferred<Response>();
    let getAttempt = 0;

    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = String(input);
        const method = init?.method ?? "GET";
        if (url === "/api/heartbeat/settings" && method === "GET") {
          getAttempt += 1;
          return getAttempt === 1
            ? staleResolveGate.promise
            : staleRejectGate.promise;
        }
        if (url === "/api/heartbeat/settings" && method === "PUT") {
          const body = JSON.parse(String(init?.body ?? "{}")) as {
            enabled: boolean;
            intervalMinutes: number;
          };
          return jsonResponse(
            makeHeartbeat({
              enabled: body.enabled,
              intervalMinutes: body.intervalMinutes,
              nextCheckAt: body.enabled ? "2026-12-29T02:00:00.000Z" : null,
              updatedAt: "2026-12-29T00:05:00.000Z",
            }),
          );
        }
        return jsonResponse({ error: { message: "not found" } }, 404);
      }),
    );

    // Case 1: stale initial GET resolves with old values after PUT succeeds
    const first = renderHook(() => useHeartbeatSettings(), { wrapper });
    expect(first.result.current.loading).toBe(true);
    act(() => {
      first.result.current.setEnabledDraft(false);
      first.result.current.setIntervalDraft("45");
    });
    await act(async () => {
      await first.result.current.handleSave();
    });
    expect(first.result.current.loading).toBe(false);
    expect(first.result.current.settings).toMatchObject({
      enabled: false,
      intervalMinutes: 45,
      nextCheckAt: null,
    });
    expect(first.result.current.enabledDraft).toBe(false);
    expect(first.result.current.intervalDraft).toBe("45");
    expect(first.result.current.notice?.kind).toBe("ok");

    await act(async () => {
      staleResolveGate.resolve(
        jsonResponse(makeHeartbeat({ enabled: true, intervalMinutes: 15 })),
      );
      await staleResolveGate.promise;
    });
    expect(first.result.current.loading).toBe(false);
    expect(first.result.current.settings).toMatchObject({
      enabled: false,
      intervalMinutes: 45,
    });
    expect(first.result.current.enabledDraft).toBe(false);
    expect(first.result.current.intervalDraft).toBe("45");
    expect(first.result.current.notice?.kind).toBe("ok");

    // Case 2: stale initial GET rejects 500 after PUT succeeds
    const second = renderHook(() => useHeartbeatSettings(), { wrapper });
    expect(second.result.current.loading).toBe(true);
    act(() => {
      second.result.current.setEnabledDraft(true);
      second.result.current.setIntervalDraft("60");
    });
    await act(async () => {
      await second.result.current.handleSave();
    });
    expect(second.result.current.loading).toBe(false);
    expect(second.result.current.notice?.kind).toBe("ok");

    await act(async () => {
      staleRejectGate.resolve(
        jsonResponse({ error: { message: "stale load failed" } }, 500),
      );
      await staleRejectGate.promise;
    });
    expect(second.result.current.loading).toBe(false);
    expect(second.result.current.settings?.intervalMinutes).toBe(60);
    expect(second.result.current.notice?.kind).toBe("ok");
  });

  it("blocks same-tick duplicate handleSave calls and unlocks after resolve, error, or validation failure", async () => {
    const saveGate = deferred<Response>();
    let putCalls = 0;
    let mode: "gate" | "fail" | "ok" = "gate";

    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = String(input);
        const method = init?.method ?? "GET";
        if (url === "/api/heartbeat/settings" && method === "GET") {
          return jsonResponse(makeHeartbeat());
        }
        if (url === "/api/heartbeat/settings" && method === "PUT") {
          putCalls += 1;
          if (mode === "gate") return saveGate.promise;
          if (mode === "fail") {
            return jsonResponse({ error: { message: "save failed" } }, 500);
          }
          const body = JSON.parse(String(init?.body ?? "{}")) as {
            enabled: boolean;
            intervalMinutes: number;
          };
          return jsonResponse(makeHeartbeat(body));
        }
        return jsonResponse({ error: { message: "not found" } }, 404);
      }),
    );

    const { result } = renderHook(() => useHeartbeatSettings(), { wrapper });
    await act(async () => {
      await Promise.resolve();
    });

    // Invalid draft fails validation without locking subsequent valid save
    act(() => {
      result.current.setIntervalDraft("0");
    });
    await act(async () => {
      await result.current.handleSave();
    });
    expect(putCalls).toBe(0);
    expect(result.current.saving).toBe(false);
    expect(result.current.notice?.kind).toBe("error");

    // Same-tick duplicate saves issue only one PUT
    act(() => {
      result.current.setIntervalDraft("45");
    });
    let s1!: Promise<void>;
    let s2!: Promise<void>;
    act(() => {
      s1 = result.current.handleSave();
      s2 = result.current.handleSave();
    });
    expect(putCalls).toBe(1);
    expect(result.current.saving).toBe(true);

    await act(async () => {
      saveGate.resolve(jsonResponse(makeHeartbeat({ intervalMinutes: 45 })));
      await Promise.all([s1, s2]);
    });
    expect(result.current.saving).toBe(false);
    expect(result.current.settings?.intervalMinutes).toBe(45);

    // Server error unlocks busyRef so retry succeeds
    mode = "fail";
    await act(async () => {
      await result.current.handleSave();
    });
    expect(putCalls).toBe(2);
    expect(result.current.saving).toBe(false);
    expect(result.current.notice?.kind).toBe("error");
    expect(result.current.notice?.text).toContain("save failed");

    mode = "ok";
    act(() => {
      result.current.setIntervalDraft("90");
    });
    await act(async () => {
      await result.current.handleSave();
    });
    expect(putCalls).toBe(3);
    expect(result.current.saving).toBe(false);
    expect(result.current.settings?.intervalMinutes).toBe(90);
    expect(result.current.notice?.kind).toBe("ok");
  });

  it("ignores late GET and PUT resolve/reject after unmount without console errors", async () => {
    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    const getResolveGate = deferred<Response>();
    const getRejectGate = deferred<Response>();
    const putResolveGate = deferred<Response>();
    const putRejectGate = deferred<Response>();
    let getAttempt = 0;
    let putAttempt = 0;

    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = String(input);
        const method = init?.method ?? "GET";
        if (url === "/api/heartbeat/settings" && method === "GET") {
          getAttempt += 1;
          if (getAttempt === 1) return getResolveGate.promise;
          if (getAttempt === 2) return getRejectGate.promise;
          return jsonResponse(makeHeartbeat());
        }
        if (url === "/api/heartbeat/settings" && method === "PUT") {
          putAttempt += 1;
          return putAttempt === 1
            ? putResolveGate.promise
            : putRejectGate.promise;
        }
        return jsonResponse({ error: { message: "not found" } }, 404);
      }),
    );

    const hGetResolve = renderHook(() => useHeartbeatSettings(), { wrapper });
    hGetResolve.unmount();
    await act(async () => {
      getResolveGate.resolve(jsonResponse(makeHeartbeat()));
      await getResolveGate.promise;
    });

    const hGetReject = renderHook(() => useHeartbeatSettings(), { wrapper });
    hGetReject.unmount();
    await act(async () => {
      getRejectGate.reject(new Error("get aborted"));
      await getRejectGate.promise.catch(() => {});
    });

    const hPutResolve = renderHook(() => useHeartbeatSettings(), { wrapper });
    let pendingPut1!: Promise<void>;
    act(() => {
      pendingPut1 = hPutResolve.result.current.handleSave();
    });
    hPutResolve.unmount();
    await act(async () => {
      putResolveGate.resolve(jsonResponse(makeHeartbeat({ intervalMinutes: 20 })));
      await pendingPut1;
    });

    const hPutReject = renderHook(() => useHeartbeatSettings(), { wrapper });
    let pendingPut2!: Promise<void>;
    act(() => {
      pendingPut2 = hPutReject.result.current.handleSave();
    });
    hPutReject.unmount();
    await act(async () => {
      putRejectGate.reject(new Error("put aborted"));
      await pendingPut2;
    });

    expect(errorSpy).not.toHaveBeenCalled();
  });
});

describe("Ticket 02 v17 useOwnerSettings lifecycle, concurrency & Routine wording", () => {
  it("suppresses stale initial GET resolve and reject after handleSave succeeds", async () => {
    const staleResolveGate = deferred<Response>();
    const staleRejectGate = deferred<Response>();
    let getAttempt = 0;

    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = String(input);
        const method = init?.method ?? "GET";
        if (url === "/api/settings/owner" && method === "GET") {
          getAttempt += 1;
          return getAttempt === 1
            ? staleResolveGate.promise
            : staleRejectGate.promise;
        }
        if (url === "/api/settings/owner" && method === "PUT") {
          const body = JSON.parse(String(init?.body ?? "{}")) as {
            timezone: string;
          };
          return jsonResponse(
            makeOwnerSettings({
              timezone: body.timezone,
              updatedAt: "2026-12-29T00:05:00.000Z",
            }),
          );
        }
        return jsonResponse({ error: { message: "not found" } }, 404);
      }),
    );

    const first = renderHook(() => useOwnerSettings(), { wrapper });
    expect(first.result.current.loading).toBe(true);
    act(() => {
      first.result.current.setTimezoneDraft("Asia/Tokyo");
    });
    await act(async () => {
      await first.result.current.handleSave();
    });
    expect(first.result.current.loading).toBe(false);
    expect(first.result.current.settings?.timezone).toBe("Asia/Tokyo");
    expect(first.result.current.timezoneDraft).toBe("Asia/Tokyo");
    expect(first.result.current.notice?.kind).toBe("ok");

    await act(async () => {
      staleResolveGate.resolve(
        jsonResponse(makeOwnerSettings({ timezone: "Europe/London" })),
      );
      await staleResolveGate.promise;
    });
    expect(first.result.current.loading).toBe(false);
    expect(first.result.current.settings?.timezone).toBe("Asia/Tokyo");
    expect(first.result.current.timezoneDraft).toBe("Asia/Tokyo");
    expect(first.result.current.notice?.kind).toBe("ok");

    const second = renderHook(() => useOwnerSettings(), { wrapper });
    expect(second.result.current.loading).toBe(true);
    act(() => {
      second.result.current.setTimezoneDraft("America/New_York");
    });
    await act(async () => {
      await second.result.current.handleSave();
    });
    expect(second.result.current.loading).toBe(false);
    expect(second.result.current.notice?.kind).toBe("ok");

    await act(async () => {
      staleRejectGate.resolve(
        jsonResponse({ error: { message: "stale owner load failed" } }, 500),
      );
      await staleRejectGate.promise;
    });
    expect(second.result.current.loading).toBe(false);
    expect(second.result.current.settings?.timezone).toBe("America/New_York");
    expect(second.result.current.notice?.kind).toBe("ok");
  });

  it("blocks same-tick duplicate handleSave calls and unlocks after resolve, error, or validation failure", async () => {
    const saveGate = deferred<Response>();
    let putCalls = 0;
    let mode: "gate" | "fail" | "ok" = "gate";

    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = String(input);
        const method = init?.method ?? "GET";
        if (url === "/api/settings/owner" && method === "GET") {
          return jsonResponse(makeOwnerSettings({ timezone: "UTC" }));
        }
        if (url === "/api/settings/owner" && method === "PUT") {
          putCalls += 1;
          if (mode === "gate") return saveGate.promise;
          if (mode === "fail") {
            return jsonResponse({ error: { message: "owner save failed" } }, 500);
          }
          const body = JSON.parse(String(init?.body ?? "{}")) as {
            timezone: string;
          };
          return jsonResponse(makeOwnerSettings({ timezone: body.timezone }));
        }
        return jsonResponse({ error: { message: "not found" } }, 404);
      }),
    );

    const { result } = renderHook(() => useOwnerSettings(), { wrapper });
    await act(async () => {
      await Promise.resolve();
    });

    act(() => {
      result.current.setTimezoneDraft("   ");
    });
    await act(async () => {
      await result.current.handleSave();
    });
    expect(putCalls).toBe(0);
    expect(result.current.saving).toBe(false);
    expect(result.current.notice?.kind).toBe("error");

    act(() => {
      result.current.setTimezoneDraft("Asia/Shanghai");
    });
    let s1!: Promise<void>;
    let s2!: Promise<void>;
    act(() => {
      s1 = result.current.handleSave();
      s2 = result.current.handleSave();
    });
    expect(putCalls).toBe(1);
    expect(result.current.saving).toBe(true);

    await act(async () => {
      saveGate.resolve(jsonResponse(makeOwnerSettings({ timezone: "Asia/Shanghai" })));
      await Promise.all([s1, s2]);
    });
    expect(result.current.saving).toBe(false);
    expect(result.current.settings?.timezone).toBe("Asia/Shanghai");

    mode = "fail";
    await act(async () => {
      await result.current.handleSave();
    });
    expect(putCalls).toBe(2);
    expect(result.current.saving).toBe(false);
    expect(result.current.notice?.kind).toBe("error");
    expect(result.current.notice?.text).toContain("owner save failed");

    mode = "ok";
    act(() => {
      result.current.setTimezoneDraft("Europe/Berlin");
    });
    await act(async () => {
      await result.current.handleSave();
    });
    expect(putCalls).toBe(3);
    expect(result.current.saving).toBe(false);
    expect(result.current.settings?.timezone).toBe("Europe/Berlin");
    expect(result.current.notice?.kind).toBe("ok");
  });

  it("uses GLOSSARY-compliant Routine schedules wording in en and zh-CN", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = String(input);
        const method = init?.method ?? "GET";
        if (url === "/api/settings/owner" && method === "GET") {
          return jsonResponse(makeOwnerSettings({ timezone: "UTC" }));
        }
        if (url === "/api/settings/owner" && method === "PUT") {
          const body = JSON.parse(String(init?.body ?? "{}")) as {
            timezone: string;
          };
          return jsonResponse(makeOwnerSettings({ timezone: body.timezone }));
        }
        return jsonResponse({ error: { message: "not found" } }, 404);
      }),
    );

    window.localStorage.setItem("muse.locale", "en");
    const enHook = renderHook(() => useOwnerSettings(), { wrapper });
    await act(async () => {
      await Promise.resolve();
    });
    act(() => {
      enHook.result.current.setTimezoneDraft("Asia/Tokyo");
    });
    await act(async () => {
      await enHook.result.current.handleSave();
    });
    expect(enHook.result.current.notice?.text).toBe(
      "Owner timezone saved. Routine schedules now use Asia/Tokyo.",
    );
    expect(enHook.result.current.notice?.text).not.toContain("Cron");

    window.localStorage.setItem("muse.locale", "zh-CN");
    const zhHook = renderHook(() => useOwnerSettings(), { wrapper });
    await act(async () => {
      await Promise.resolve();
    });
    act(() => {
      zhHook.result.current.setTimezoneDraft("Asia/Tokyo");
    });
    await act(async () => {
      await zhHook.result.current.handleSave();
    });
    expect(zhHook.result.current.notice?.text).toBe(
      "主人时区已保存，常规任务计划现按 Asia/Tokyo 计算。",
    );
    expect(zhHook.result.current.notice?.text).not.toContain("Cron");
  });

  it("ignores late GET and PUT resolve/reject after unmount without console errors", async () => {
    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    const getResolveGate = deferred<Response>();
    const getRejectGate = deferred<Response>();
    const putResolveGate = deferred<Response>();
    const putRejectGate = deferred<Response>();
    let getAttempt = 0;
    let putAttempt = 0;

    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = String(input);
        const method = init?.method ?? "GET";
        if (url === "/api/settings/owner" && method === "GET") {
          getAttempt += 1;
          if (getAttempt === 1) return getResolveGate.promise;
          if (getAttempt === 2) return getRejectGate.promise;
          return jsonResponse(makeOwnerSettings());
        }
        if (url === "/api/settings/owner" && method === "PUT") {
          putAttempt += 1;
          return putAttempt === 1
            ? putResolveGate.promise
            : putRejectGate.promise;
        }
        return jsonResponse({ error: { message: "not found" } }, 404);
      }),
    );

    const hGetResolve = renderHook(() => useOwnerSettings(), { wrapper });
    hGetResolve.unmount();
    await act(async () => {
      getResolveGate.resolve(jsonResponse(makeOwnerSettings()));
      await getResolveGate.promise;
    });

    const hGetReject = renderHook(() => useOwnerSettings(), { wrapper });
    hGetReject.unmount();
    await act(async () => {
      getRejectGate.reject(new Error("owner get aborted"));
      await getRejectGate.promise.catch(() => {});
    });

    const hPutResolve = renderHook(() => useOwnerSettings(), { wrapper });
    let pendingPut1!: Promise<void>;
    act(() => {
      pendingPut1 = hPutResolve.result.current.handleSave();
    });
    hPutResolve.unmount();
    await act(async () => {
      putResolveGate.resolve(jsonResponse(makeOwnerSettings({ timezone: "Asia/Tokyo" })));
      await pendingPut1;
    });

    const hPutReject = renderHook(() => useOwnerSettings(), { wrapper });
    let pendingPut2!: Promise<void>;
    act(() => {
      pendingPut2 = hPutReject.result.current.handleSave();
    });
    hPutReject.unmount();
    await act(async () => {
      putRejectGate.reject(new Error("owner put aborted"));
      await pendingPut2;
    });

    expect(errorSpy).not.toHaveBeenCalled();
  });
});

describe("Ticket 02 v17 useMemorySettings lifecycle & concurrency hardening", () => {
  it("suppresses stale initial load and stale manual reload when mutations succeed", async () => {
    const initialMemGate = deferred<Response>();
    const initialModelsGate = deferred<Response>();
    const staleRejectMemGate = deferred<Response>();
    const manualMemGate = deferred<Response>();
    const manualModelsGate = deferred<Response>();
    const manualRejectMemGate = deferred<Response>();
    let memGetAttempt = 0;
    let modelGetAttempt = 0;

    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = String(input);
        const method = init?.method ?? "GET";
        if (url === "/api/settings/memory" && method === "GET") {
          memGetAttempt += 1;
          if (memGetAttempt === 1) return initialMemGate.promise;
          if (memGetAttempt === 2) return staleRejectMemGate.promise;
          if (memGetAttempt === 3) return jsonResponse(makeMemorySettings());
          if (memGetAttempt === 4) return manualMemGate.promise;
          return manualRejectMemGate.promise;
        }
        if (url === "/api/settings/models" && method === "GET") {
          modelGetAttempt += 1;
          if (modelGetAttempt === 1) return initialModelsGate.promise;
          if (modelGetAttempt === 4) return manualModelsGate.promise;
          return jsonResponse(makeModelSettings());
        }
        if (url === "/api/settings/memory" && method === "PUT") {
          const body = JSON.parse(String(init?.body ?? "{}")) as {
            autoExtract?: boolean;
            embeddingProvider?: string | null;
            embeddingModel?: string | null;
          };
          if (typeof body.autoExtract === "boolean") {
            return jsonResponse(
              makeMemorySettings({ autoExtract: body.autoExtract }),
            );
          }
          const configured = Boolean(body.embeddingProvider);
          return jsonResponse(
            makeMemorySettings({
              embedding: {
                configured,
                provider: body.embeddingProvider ?? null,
                model: body.embeddingModel ?? null,
              },
            }),
          );
        }
        return jsonResponse({ error: { message: "not found" } }, 404);
      }),
    );

    // Case 1: initial load pending, handleSaveEmbedding succeeds first, then stale initial load resolves
    const first = renderHook(() => useMemorySettings(), { wrapper });
    expect(first.result.current.loading).toBe(true);
    act(() => {
      first.result.current.selectProvider("openai");
    });
    await act(async () => {
      await first.result.current.handleSaveEmbedding();
    });
    expect(first.result.current.loading).toBe(false);
    expect(first.result.current.settings?.embedding).toEqual({
      configured: true,
      provider: "openai",
      model: "text-embedding-3-small",
    });
    expect(first.result.current.provider).toBe("openai");
    expect(first.result.current.model).toBe("text-embedding-3-small");
    expect(first.result.current.notice?.kind).toBe("ok");

    await act(async () => {
      initialMemGate.resolve(
        jsonResponse(
          makeMemorySettings({
            embedding: { configured: false, provider: null, model: null },
          }),
        ),
      );
      initialModelsGate.resolve(jsonResponse(makeModelSettings()));
      await Promise.all([initialMemGate.promise, initialModelsGate.promise]);
    });
    expect(first.result.current.loading).toBe(false);
    expect(first.result.current.settings?.embedding.configured).toBe(true);
    expect(first.result.current.provider).toBe("openai");
    expect(first.result.current.embeddingProviders).toEqual(["openai"]);
    expect(first.result.current.notice?.kind).toBe("ok");

    // Case 2: initial load pending, handleSaveEmbedding succeeds, then stale initial load rejects
    const second = renderHook(() => useMemorySettings(), { wrapper });
    expect(second.result.current.loading).toBe(true);
    act(() => {
      second.result.current.selectProvider("openai");
    });
    await act(async () => {
      await second.result.current.handleSaveEmbedding();
    });
    expect(second.result.current.loading).toBe(false);
    expect(second.result.current.notice?.kind).toBe("ok");

    await act(async () => {
      staleRejectMemGate.resolve(
        jsonResponse({ error: { message: "stale memory load failed" } }, 500),
      );
      await staleRejectMemGate.promise;
    });
    expect(second.result.current.loading).toBe(false);
    expect(second.result.current.settings?.embedding.configured).toBe(true);
    expect(second.result.current.notice?.kind).toBe("ok");

    // Case 3: after initial load finishes, manual slow load() is superseded by handleToggleAuto()
    const third = renderHook(() => useMemorySettings(), { wrapper });
    await act(async () => {
      await Promise.resolve();
    });
    expect(third.result.current.loading).toBe(false);
    expect(third.result.current.settings?.autoExtract).toBe(true);

    let slowReload!: Promise<void>;
    act(() => {
      slowReload = third.result.current.load();
    });
    await act(async () => {
      await third.result.current.handleToggleAuto();
    });
    expect(third.result.current.loading).toBe(false);
    expect(third.result.current.settings?.autoExtract).toBe(false);
    expect(third.result.current.notice?.kind).toBe("ok");

    await act(async () => {
      manualMemGate.resolve(jsonResponse(makeMemorySettings({ autoExtract: true })));
      manualModelsGate.resolve(jsonResponse(makeModelSettings()));
      await slowReload;
    });
    expect(third.result.current.loading).toBe(false);
    expect(third.result.current.settings?.autoExtract).toBe(false);
    expect(third.result.current.notice?.kind).toBe("ok");

    // Case 4: manual slow reload rejects after handleToggleAuto() succeeds
    let slowRejectReload!: Promise<void>;
    act(() => {
      slowRejectReload = third.result.current.load();
    });
    await act(async () => {
      await third.result.current.handleToggleAuto();
    });
    expect(third.result.current.settings?.autoExtract).toBe(true);
    expect(third.result.current.notice?.kind).toBe("ok");

    await act(async () => {
      manualRejectMemGate.resolve(
        jsonResponse({ error: { message: "late reload failed" } }, 500),
      );
      await slowRejectReload;
    });
    expect(third.result.current.loading).toBe(false);
    expect(third.result.current.settings?.autoExtract).toBe(true);
    expect(third.result.current.notice?.kind).toBe("ok");
  });

  it("blocks same-tick duplicate and cross-method handleToggleAuto / handleSaveEmbedding calls and unlocks on error", async () => {
    const toggleGate = deferred<Response>();
    const embeddingGate = deferred<Response>();
    let putCalls = 0;
    let mode: "toggle-gate" | "embedding-gate" | "fail" | "ok" = "toggle-gate";

    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = String(input);
        const method = init?.method ?? "GET";
        if (url === "/api/settings/memory" && method === "GET") {
          return jsonResponse(makeMemorySettings());
        }
        if (url === "/api/settings/models" && method === "GET") {
          return jsonResponse(makeModelSettings());
        }
        if (url === "/api/settings/memory" && method === "PUT") {
          putCalls += 1;
          if (mode === "toggle-gate") return toggleGate.promise;
          if (mode === "embedding-gate") return embeddingGate.promise;
          if (mode === "fail") {
            return jsonResponse({ error: { message: "memory save failed" } }, 500);
          }
          return jsonResponse(makeMemorySettings({ autoExtract: false }));
        }
        return jsonResponse({ error: { message: "not found" } }, 404);
      }),
    );

    const { result } = renderHook(() => useMemorySettings(), { wrapper });
    await act(async () => {
      await Promise.resolve();
    });

    // Same-tick duplicate handleToggleAuto + cross handleSaveEmbedding
    let t1!: Promise<void>;
    let t2!: Promise<void>;
    let crossEmb!: Promise<void>;
    act(() => {
      t1 = result.current.handleToggleAuto();
      t2 = result.current.handleToggleAuto();
      crossEmb = result.current.handleSaveEmbedding();
    });
    expect(putCalls).toBe(1);
    expect(result.current.busy).toBe("toggle");

    await act(async () => {
      toggleGate.resolve(jsonResponse(makeMemorySettings({ autoExtract: false })));
      await Promise.all([t1, t2, crossEmb]);
    });
    expect(result.current.busy).toBeNull();
    expect(result.current.settings?.autoExtract).toBe(false);

    // Same-tick duplicate handleSaveEmbedding + cross handleToggleAuto
    mode = "embedding-gate";
    act(() => {
      result.current.selectProvider("openai");
    });
    let e1!: Promise<void>;
    let e2!: Promise<void>;
    let crossTog!: Promise<void>;
    act(() => {
      e1 = result.current.handleSaveEmbedding();
      e2 = result.current.handleSaveEmbedding();
      crossTog = result.current.handleToggleAuto();
    });
    expect(putCalls).toBe(2);
    expect(result.current.busy).toBe("embedding");

    await act(async () => {
      embeddingGate.resolve(
        jsonResponse(
          makeMemorySettings({
            autoExtract: false,
            embedding: {
              configured: true,
              provider: "openai",
              model: "text-embedding-3-small",
            },
          }),
        ),
      );
      await Promise.all([e1, e2, crossTog]);
    });
    expect(result.current.busy).toBeNull();
    expect(result.current.settings?.embedding.configured).toBe(true);

    // Error unlocks busyRef
    mode = "fail";
    await act(async () => {
      await result.current.handleToggleAuto();
    });
    expect(putCalls).toBe(3);
    expect(result.current.busy).toBeNull();
    expect(result.current.notice?.kind).toBe("error");
    expect(result.current.notice?.text).toContain("memory save failed");

    mode = "ok";
    await act(async () => {
      await result.current.handleSaveEmbedding();
    });
    expect(putCalls).toBe(4);
    expect(result.current.busy).toBeNull();
    expect(result.current.notice?.kind).toBe("ok");
  });

  it("ignores late load, handleToggleAuto, and handleSaveEmbedding resolve/reject after unmount", async () => {
    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    const loadGate = deferred<Response>();
    const toggleGate = deferred<Response>();
    const embeddingGate = deferred<Response>();
    let getAttempt = 0;
    let putAttempt = 0;

    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = String(input);
        const method = init?.method ?? "GET";
        if (url === "/api/settings/memory" && method === "GET") {
          getAttempt += 1;
          return getAttempt === 1
            ? loadGate.promise
            : jsonResponse(makeMemorySettings());
        }
        if (url === "/api/settings/models" && method === "GET") {
          return jsonResponse(makeModelSettings());
        }
        if (url === "/api/settings/memory" && method === "PUT") {
          putAttempt += 1;
          return putAttempt === 1 ? toggleGate.promise : embeddingGate.promise;
        }
        return jsonResponse({ error: { message: "not found" } }, 404);
      }),
    );

    const hLoad = renderHook(() => useMemorySettings(), { wrapper });
    hLoad.unmount();
    await act(async () => {
      loadGate.resolve(jsonResponse(makeMemorySettings()));
      await loadGate.promise;
    });

    const hToggle = renderHook(() => useMemorySettings(), { wrapper });
    await act(async () => {
      await Promise.resolve();
    });
    let pendingToggle!: Promise<void>;
    act(() => {
      pendingToggle = hToggle.result.current.handleToggleAuto();
    });
    hToggle.unmount();
    await act(async () => {
      toggleGate.resolve(jsonResponse(makeMemorySettings({ autoExtract: false })));
      await pendingToggle;
    });

    const hEmb = renderHook(() => useMemorySettings(), { wrapper });
    await act(async () => {
      await Promise.resolve();
    });
    let pendingEmb!: Promise<void>;
    act(() => {
      pendingEmb = hEmb.result.current.handleSaveEmbedding();
    });
    hEmb.unmount();
    await act(async () => {
      embeddingGate.reject(new Error("embedding aborted"));
      await pendingEmb;
    });

    expect(errorSpy).not.toHaveBeenCalled();
  });
});
