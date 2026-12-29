import { StrictMode, createElement, type ReactNode } from "react";
import { act, renderHook, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { OwnerSessionDto } from "@muse/shared";
import { useOwnerSessions } from "../src/hooks/use-owner-sessions";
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

function makeSession(
  id: string,
  overrides: Partial<OwnerSessionDto> = {},
): OwnerSessionDto {
  return {
    id,
    createdAt: "2026-12-28T10:00:00.000Z",
    lastSeenAt: "2026-12-28T11:00:00.000Z",
    expiresAt: "2027-01-28T10:00:00.000Z",
    current: false,
    userAgent: "Mozilla/5.0 (Macintosh; Intel Mac OS X) Safari/605.1",
    ...overrides,
  };
}

describe("Ticket 01 v18 useOwnerSessions lifecycle and concurrency hardening", () => {
  beforeEach(() => {
    window.localStorage.setItem("muse.locale", "en");
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
    window.localStorage.clear();
  });

  it("blocks same-tick duplicate revoke/revokeOthers calls, cross-locks in-flight mutations, and unlocks after failure", async () => {
    const cur = makeSession("s-cur", { current: true });
    const other1 = makeSession("s-1");
    const other2 = makeSession("s-2");
    const pendingRevoke = deferred<Response>();
    const pendingBulkFail = deferred<Response>();
    let singleCalls = 0;
    let bulkCalls = 0;
    let failBulk = true;

    vi.stubGlobal(
      "fetch",
      vi.fn((input: RequestInfo | URL, init: RequestInit = {}) => {
        const url = String(input);
        const method = init.method ?? "GET";
        if (url === "/api/auth/sessions" && method === "GET") {
          return Promise.resolve(jsonResponse({ sessions: [cur, other1, other2] }));
        }
        if (url === "/api/auth/sessions/s-1" && method === "DELETE") {
          singleCalls += 1;
          return pendingRevoke.promise;
        }
        if (url === "/api/auth/sessions" && method === "DELETE") {
          bulkCalls += 1;
          if (failBulk) {
            return pendingBulkFail.promise;
          }
          return Promise.resolve(jsonResponse({ revoked: 1 }));
        }
        return Promise.resolve(jsonResponse({}));
      }),
    );

    const { result } = renderHook(() => useOwnerSessions(), { wrapper });
    await waitFor(() => expect(result.current.sessions).toHaveLength(3));

    // Same-tick duplicate revoke + concurrent revokeOthers are blocked.
    await act(async () => {
      void result.current.revoke(other1);
      void result.current.revoke(other1);
      void result.current.revokeOthers();
    });
    expect(singleCalls).toBe(1);
    expect(bulkCalls).toBe(0);
    expect(result.current.busyId).toBe("s-1");
    expect(result.current.revokingOthers).toBe(false);

    await act(async () => {
      pendingRevoke.resolve(new Response(null, { status: 204 }));
    });
    await waitFor(() => expect(result.current.busyId).toBeNull());
    expect(result.current.sessions.map((s) => s.id)).toEqual(["s-cur", "s-2"]);

    // Same-tick duplicate revokeOthers + concurrent revoke are blocked.
    await act(async () => {
      void result.current.revokeOthers();
      void result.current.revokeOthers();
      void result.current.revoke(other2);
    });
    expect(bulkCalls).toBe(1);
    expect(singleCalls).toBe(1);
    expect(result.current.revokingOthers).toBe(true);

    // Failed bulk revoke unlocks busyRef and preserves session list.
    await act(async () => {
      pendingBulkFail.resolve(
        jsonResponse(
          { error: { code: "INTERNAL", message: "Bulk revoke failed" } },
          500,
        ),
      );
    });
    await waitFor(() => expect(result.current.revokingOthers).toBe(false));
    expect(result.current.notice?.kind).toBe("error");
    expect(result.current.sessions.map((s) => s.id)).toEqual(["s-cur", "s-2"]);

    // Retry succeeds after unlock.
    failBulk = false;
    await act(async () => {
      await result.current.revokeOthers();
    });
    expect(bulkCalls).toBe(2);
    expect(result.current.revokingOthers).toBe(false);
    expect(result.current.sessions.map((s) => s.id)).toEqual(["s-cur"]);
    expect(result.current.notice).toEqual({
      kind: "ok",
      text: "Signed out 1 other device.",
    });
  });

  it("suppresses stale GET /api/auth/sessions resolve and reject after revoke or revokeOthers", async () => {
    const cur = makeSession("s-cur", { current: true });
    const other1 = makeSession("s-1");
    const other2 = makeSession("s-2");
    const staleGet = deferred<Response>();

    vi.stubGlobal(
      "fetch",
      vi.fn((input: RequestInfo | URL, init: RequestInit = {}) => {
        const url = String(input);
        const method = init.method ?? "GET";
        if (url === "/api/auth/sessions" && method === "GET") {
          return staleGet.promise;
        }
        if (url === "/api/auth/sessions" && method === "DELETE") {
          return Promise.resolve(jsonResponse({ revoked: 2 }));
        }
        return Promise.resolve(jsonResponse({}));
      }),
    );

    const { result } = renderHook(() => useOwnerSessions(), { wrapper });
    await act(async () => {
      await result.current.revokeOthers();
    });
    expect(result.current.loading).toBe(false);
    expect(result.current.notice).toEqual({
      kind: "ok",
      text: "Signed out 2 other devices.",
    });

    await act(async () => {
      staleGet.resolve(jsonResponse({ sessions: [cur, other1, other2] }));
    });
    expect(result.current.sessions).toEqual([]);
    expect(result.current.notice).toEqual({
      kind: "ok",
      text: "Signed out 2 other devices.",
    });

    // Also test stale GET rejection after single revoke.
    const staleRejectGet = deferred<Response>();
    vi.stubGlobal(
      "fetch",
      vi.fn((input: RequestInfo | URL, init: RequestInit = {}) => {
        const url = String(input);
        const method = init.method ?? "GET";
        if (url === "/api/auth/sessions" && method === "GET") {
          return staleRejectGet.promise;
        }
        if (url === "/api/auth/sessions/s-1" && method === "DELETE") {
          return Promise.resolve(new Response(null, { status: 204 }));
        }
        return Promise.resolve(jsonResponse({}));
      }),
    );
    const second = renderHook(() => useOwnerSessions(), { wrapper });
    await act(async () => {
      await second.result.current.revoke(other1);
    });
    await act(async () => {
      staleRejectGet.reject(new Error("late network failure"));
    });
    expect(second.result.current.notice).toEqual({
      kind: "ok",
      text: "Session revoked.",
    });
  });

  it("formats bulk revoke notices for 0, 1, and multiple devices in en and zh-CN", async () => {
    let revoked = 0;
    vi.stubGlobal(
      "fetch",
      vi.fn((input: RequestInfo | URL, init: RequestInit = {}) => {
        const url = String(input);
        const method = init.method ?? "GET";
        if (url === "/api/auth/sessions" && method === "GET") {
          return Promise.resolve(
            jsonResponse({ sessions: [makeSession("s-cur", { current: true })] }),
          );
        }
        if (url === "/api/auth/sessions" && method === "DELETE") {
          return Promise.resolve(jsonResponse({ revoked }));
        }
        return Promise.resolve(jsonResponse({}));
      }),
    );

    const en = renderHook(() => useOwnerSessions(), { wrapper });
    await waitFor(() => expect(en.result.current.loading).toBe(false));
    for (const [count, expected] of [
      [0, "No other active sessions to sign out."],
      [1, "Signed out 1 other device."],
      [3, "Signed out 3 other devices."],
    ] as const) {
      revoked = count;
      await act(async () => {
        await en.result.current.revokeOthers();
      });
      expect(en.result.current.notice).toEqual({ kind: "ok", text: expected });
    }
    en.unmount();

    window.localStorage.setItem("muse.locale", "zh-CN");
    const zh = renderHook(() => useOwnerSessions(), { wrapper });
    await waitFor(() => expect(zh.result.current.loading).toBe(false));
    for (const [count, expected] of [
      [0, "没有其他需要退出的活跃会话。"],
      [1, "已退出 1 台其他设备。"],
      [2, "已退出 2 台其他设备。"],
    ] as const) {
      revoked = count;
      await act(async () => {
        await zh.result.current.revokeOthers();
      });
      expect(zh.result.current.notice).toEqual({ kind: "ok", text: expected });
    }
  });

  it("works under React StrictMode and suppresses post-unmount updates and reload callbacks", async () => {
    const cur = makeSession("s-cur", { current: true });
    const other = makeSession("s-other");
    const reloadSpy = vi.fn();
    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});

    vi.stubGlobal(
      "fetch",
      vi.fn((input: RequestInfo | URL, init: RequestInit = {}) => {
        const url = String(input);
        const method = init.method ?? "GET";
        if (url === "/api/auth/sessions" && method === "GET") {
          return Promise.resolve(jsonResponse({ sessions: [cur, other] }));
        }
        if (url === "/api/auth/sessions/s-cur" && method === "DELETE") {
          return Promise.resolve(new Response(null, { status: 204 }));
        }
        return Promise.resolve(jsonResponse({}));
      }),
    );

    const strict = renderHook(() => useOwnerSessions({ reload: reloadSpy }), {
      wrapper: strictWrapper,
    });
    await waitFor(() => expect(strict.result.current.loading).toBe(false));
    expect(strict.result.current.sessions).toHaveLength(2);

    await act(async () => {
      await strict.result.current.revoke(cur);
    });
    expect(strict.result.current.notice).toEqual({
      kind: "ok",
      text: "Current session revoked.",
    });
    expect(reloadSpy).toHaveBeenCalledTimes(1);
    strict.unmount();

    // Unmount while GET, revoke(current), and revokeOthers are in flight.
    const lateGet = deferred<Response>();
    const lateCurrentRevoke = deferred<Response>();
    const lateBulk = deferred<Response>();
    const lateReload = vi.fn();

    vi.stubGlobal(
      "fetch",
      vi.fn((input: RequestInfo | URL, init: RequestInit = {}) => {
        const url = String(input);
        const method = init.method ?? "GET";
        if (url === "/api/auth/sessions" && method === "GET") {
          return lateGet.promise;
        }
        if (url === "/api/auth/sessions/s-cur" && method === "DELETE") {
          return lateCurrentRevoke.promise;
        }
        if (url === "/api/auth/sessions" && method === "DELETE") {
          return lateBulk.promise;
        }
        return Promise.resolve(jsonResponse({}));
      }),
    );

    const h1 = renderHook(() => useOwnerSessions({ reload: lateReload }), {
      wrapper,
    });
    await act(async () => {
      void h1.result.current.revoke(cur);
    });
    h1.unmount();
    await act(async () => {
      lateGet.resolve(jsonResponse({ sessions: [cur, other] }));
      lateCurrentRevoke.resolve(new Response(null, { status: 204 }));
    });
    expect(lateReload).not.toHaveBeenCalled();

    const h2 = renderHook(() => useOwnerSessions({ reload: lateReload }), {
      wrapper,
    });
    await act(async () => {
      void h2.result.current.revokeOthers();
    });
    h2.unmount();
    await act(async () => {
      lateBulk.reject(new Error("after unmount"));
    });
    expect(lateReload).not.toHaveBeenCalled();
    expect(errorSpy).not.toHaveBeenCalled();
  });
});
