import { StrictMode, type ReactNode, type RefObject } from "react";
import { act, renderHook, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { useSpaceState } from "../src/hooks/use-space-state";
import {
  canonicalizeSpaceState,
  consumeOwnSaveEntry,
  enqueueSpaceMessage,
  flushSpaceStateKeepalive,
  recordOwnSaveEntry,
  rememberSpaceInvocation,
  resetOwnSaveEntries,
  serializeSpaceState,
  waitForInFlightSpaceSave,
  type SpaceOwnSaveEntry,
} from "../src/lib/space-state-protocol";

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" },
  });
}

function createDeferred<T>() {
  let resolveFn: ((value: T) => void) | undefined;
  let rejectFn: ((reason: unknown) => void) | undefined;
  const promise = new Promise<T>((resolve, reject) => {
    resolveFn = resolve;
    rejectFn = reject;
  });
  return {
    promise,
    resolve: (value: T) => {
      resolveFn?.(value);
    },
    reject: (reason: unknown) => {
      rejectFn?.(reason);
    },
  };
}

class FakeWebSocket {
  static instances: FakeWebSocket[] = [];
  onopen: (() => void) | null = null;
  onmessage: ((event: { data: string }) => void) | null = null;
  onerror: (() => void) | null = null;
  onclose: (() => void) | null = null;
  constructor(_url: string) {
    FakeWebSocket.instances.push(this);
  }
  close(): void {
    // no-op
  }
}

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  FakeWebSocket.instances = [];
  document.body.innerHTML = "";
});

describe("Ticket 02 v28 space-state protocol helpers", () => {
  it("canonicalizes nested state keys and serializes deterministically", () => {
    const nested = { z: 1, a: { d: 2, b: [3, { y: 1, x: 2 }] } };
    expect(JSON.stringify(canonicalizeSpaceState(nested))).toBe(
      '{"a":{"b":[3,{"x":2,"y":1}],"d":2},"z":1}',
    );
    expect(serializeSpaceState({ b: 1, a: { z: 2, y: 3 } })).toBe(
      '{"a":{"y":3,"z":2},"b":1}',
    );
    expect(serializeSpaceState({ value: BigInt(1) })).toBe("");
  });

  it("deduplicates invocations with a bounded LRU window and bounds queued messages", () => {
    const seen = new Set<string>();
    expect(rememberSpaceInvocation(seen, "")).toBe(false);
    expect(rememberSpaceInvocation(seen, "inv-0")).toBe(false);
    expect(rememberSpaceInvocation(seen, "inv-0")).toBe(true);
    for (let index = 1; index < 65; index += 1) {
      expect(rememberSpaceInvocation(seen, `inv-${index}`)).toBe(false);
    }
    expect(rememberSpaceInvocation(seen, "inv-0")).toBe(false);
    expect(rememberSpaceInvocation(seen, "inv-1")).toBe(false);
    expect(rememberSpaceInvocation(seen, "inv-64")).toBe(true);

    const queue: unknown[] = [];
    for (let index = 0; index < 40; index += 1) {
      enqueueSpaceMessage(queue, { index });
    }
    expect(queue).toHaveLength(32);
    expect(queue[0]).toEqual({ index: 8 });
    expect(queue[31]).toEqual({ index: 39 });
  });

  it("tracks own-save signatures with TTL, bounded entries, removal, and reset", () => {
    const entries: SpaceOwnSaveEntry[] = [];
    const entry = recordOwnSaveEntry(entries, "sig-1", 1_000);
    expect(entry).not.toBeNull();
    expect(consumeOwnSaveEntry(entries, "sig-1", 4_000)).toBe(true);
    expect(consumeOwnSaveEntry(entries, "sig-1", 4_000)).toBe(false);

    recordOwnSaveEntry(entries, "expired", 0);
    expect(consumeOwnSaveEntry(entries, "expired", 6_000)).toBe(false);

    for (let index = 0; index < 33; index += 1) {
      recordOwnSaveEntry(entries, `bounded-${index}`, 10_000);
    }
    expect(consumeOwnSaveEntry(entries, "bounded-0", 10_000)).toBe(false);
    expect(consumeOwnSaveEntry(entries, "bounded-32", 10_000)).toBe(true);
    resetOwnSaveEntries(entries);
    expect(entries).toHaveLength(0);
  });

  it("persists pending state with keepalive fetch and tracks in-flight saves", async () => {
    const fetchMock = vi.fn(
      async (input: RequestInfo | URL, init?: RequestInit) => {
        expect(String(input)).toBe("/api/artifacts/space%201/state");
        expect(init?.method).toBe("PUT");
        expect(init?.keepalive).toBe(true);
        expect(JSON.parse(String(init?.body ?? "{}"))).toEqual({
          state: { count: 2 },
        });
        return jsonResponse({
          artifactId: "space 1",
          state: { count: 2 },
          updatedAt: "2026-12-31T00:00:00.000Z",
        });
      },
    );
    vi.stubGlobal("fetch", fetchMock);

    flushSpaceStateKeepalive("space 1", { count: 2 });
    const pending = waitForInFlightSpaceSave("space 1");
    expect(pending).toBeInstanceOf(Promise);
    await pending;
    await Promise.resolve();
    expect(waitForInFlightSpaceSave("space 1")).toBeUndefined();
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });
});

describe("Ticket 02 v28 useSpaceState unmount cleanup", () => {
  it("ignores stale async state loads and removes listeners after unmount", async () => {
    vi.stubGlobal("WebSocket", FakeWebSocket);
    const gate = createDeferred<void>();
    const fetchMock = vi.fn(
      async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = String(input);
        if (url === "/api/artifacts/space-unmount/state" && init?.method !== "PUT") {
          await gate.promise;
          return jsonResponse({
            artifactId: "space-unmount",
            state: { count: 1 },
            updatedAt: "2026-12-31T00:00:00.000Z",
          });
        }
        return jsonResponse({ error: { message: "not found" } }, 404);
      },
    );
    vi.stubGlobal("fetch", fetchMock);
    const removeListenerSpy = vi.spyOn(window, "removeEventListener");
    const iframeRef: RefObject<HTMLIFrameElement | null> = { current: null };

    const { result, unmount } = renderHook(() =>
      useSpaceState("space-unmount", true, iframeRef),
    );
    expect(result.current.stateReady).toBe(false);
    unmount();
    gate.resolve();
    await act(async () => {
      await Promise.resolve();
      await Promise.resolve();
    });

    expect(result.current.stateReady).toBe(false);
    expect(removeListenerSpy).toHaveBeenCalledWith("message", expect.any(Function));
    expect(removeListenerSpy).toHaveBeenCalledWith(
      "beforeunload",
      expect.any(Function),
    );
  });

  it("is StrictMode-safe and flushes pending state with keepalive on unmount", async () => {
    vi.stubGlobal("WebSocket", FakeWebSocket);
    const puts: Array<{ url: string; body: unknown; keepalive: boolean }> = [];
    const fetchMock = vi.fn(
      async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = String(input);
        if (url === "/api/artifacts/space-strict/state" && init?.method === "PUT") {
          puts.push({
            url,
            body: JSON.parse(String(init.body ?? "{}")),
            keepalive: init.keepalive === true,
          });
          return jsonResponse({
            artifactId: "space-strict",
            state: { count: 9 },
            updatedAt: "2026-12-31T00:00:01.000Z",
          });
        }
        if (url === "/api/artifacts/space-strict/state") {
          return jsonResponse({
            artifactId: "space-strict",
            state: { count: 3 },
            updatedAt: "2026-12-31T00:00:00.000Z",
          });
        }
        return jsonResponse({ error: { message: "not found" } }, 404);
      },
    );
    vi.stubGlobal("fetch", fetchMock);

    const iframe = document.createElement("iframe");
    document.body.appendChild(iframe);
    const iframeRef: RefObject<HTMLIFrameElement | null> = { current: iframe };
    function Wrapper({ children }: { children: ReactNode }) {
      return <StrictMode>{children}</StrictMode>;
    }

    const { result, unmount } = renderHook(
      () => useSpaceState("space-strict", true, iframeRef),
      { wrapper: Wrapper },
    );
    await waitFor(() => expect(result.current.stateReady).toBe(true));
    expect(result.current.initialState).toEqual({ count: 3 });

    const frameWindow = iframe.contentWindow;
    if (!frameWindow) throw new Error("Expected iframe contentWindow");
    act(() => {
      window.dispatchEvent(
        new MessageEvent("message", {
          data: {
            type: "muse:space-state",
            spaceId: "space-strict",
            state: { count: 9 },
          },
          origin: "null",
          source: frameWindow,
        }),
      );
    });
    unmount();
    await waitFor(() => expect(puts).toHaveLength(1));
    expect(puts[0]).toEqual({
      url: "/api/artifacts/space-strict/state",
      body: { state: { count: 9 } },
      keepalive: true,
    });
  });
});
