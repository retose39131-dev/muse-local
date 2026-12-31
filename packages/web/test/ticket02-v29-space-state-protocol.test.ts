import { afterEach, describe, expect, it, vi } from "vitest";
import * as codec from "../src/lib/space-state-codec";
import {
  buildSpaceActionCallErrorMessage,
  buildSpaceActionCallResultMessage,
  buildSpaceActionInvokedMessage,
  buildSpaceStateSyncMessage,
  canonicalizeSpaceState,
  consumeOwnSaveEntry,
  enqueueSpaceMessage,
  evaluateSpaceStateSync,
  flushSpaceStateKeepalive,
  isSpaceRecord,
  parseSpaceActionCall,
  parseSpaceIframeMessage,
  planSpaceRealtimeEvent,
  recordOwnSaveEntry,
  recordSpaceActionInvocationResult,
  rememberSpaceInvocation,
  removeOwnSaveEntry,
  resetOwnSaveEntries,
  selectLoadedSpaceState,
  serializeSpaceState,
  trackInFlightSpaceSave,
  waitForInFlightSpaceSave,
  type SpaceOwnSaveEntry,
} from "../src/lib/space-state-protocol";

function createDeferred(): { promise: Promise<void>; resolve: () => void } {
  let resolveFn: (() => void) | undefined;
  const promise = new Promise<void>((resolve) => {
    resolveFn = resolve;
  });
  return {
    promise,
    resolve: () => {
      resolveFn?.();
    },
  };
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("Ticket 02 v29 space state codec decomposition", () => {
  it("keeps space-state-protocol as a pure facade over the codec module", () => {
    expect(canonicalizeSpaceState).toBe(codec.canonicalizeSpaceState);
    expect(serializeSpaceState).toBe(codec.serializeSpaceState);
    expect(enqueueSpaceMessage).toBe(codec.enqueueSpaceMessage);
    expect(rememberSpaceInvocation).toBe(codec.rememberSpaceInvocation);
    expect(isSpaceRecord).toBe(codec.isSpaceRecord);
    expect(recordSpaceActionInvocationResult).toBe(
      codec.recordSpaceActionInvocationResult,
    );
    expect(buildSpaceActionCallResultMessage).toBe(
      codec.buildSpaceActionCallResultMessage,
    );
    expect(buildSpaceActionCallErrorMessage).toBe(
      codec.buildSpaceActionCallErrorMessage,
    );
    expect(buildSpaceActionInvokedMessage).toBe(
      codec.buildSpaceActionInvokedMessage,
    );
    expect(buildSpaceStateSyncMessage).toBe(codec.buildSpaceStateSyncMessage);
  });

  it("canonicalizes nested state deterministically and bounds invocation and message buffers", () => {
    const nested = { z: 1, a: { d: 2, b: [3, { y: 1, x: 2 }] } };
    expect(JSON.stringify(canonicalizeSpaceState(nested))).toBe(
      '{"a":{"b":[3,{"x":2,"y":1}],"d":2},"z":1}',
    );
    expect(serializeSpaceState({ b: 1, a: { z: 2, y: 3 } })).toBe(
      '{"a":{"y":3,"z":2},"b":1}',
    );
    expect(serializeSpaceState({ value: BigInt(1) })).toBe("");

    const seen = new Set<string>();
    expect(rememberSpaceInvocation(seen, "")).toBe(false);
    for (let index = 0; index < 64; index += 1) {
      expect(rememberSpaceInvocation(seen, `inv-${index}`)).toBe(false);
    }
    expect(rememberSpaceInvocation(seen, "inv-63")).toBe(true);
    expect(rememberSpaceInvocation(seen, "inv-new")).toBe(false);
    expect(rememberSpaceInvocation(seen, "inv-0")).toBe(false);
    expect(rememberSpaceInvocation(seen, "inv-63")).toBe(true);

    const queue: unknown[] = [];
    for (let index = 0; index < 40; index += 1) {
      enqueueSpaceMessage(queue, { index });
    }
    expect(queue).toHaveLength(32);
    expect(queue[0]).toEqual({ index: 8 });
    expect(queue[31]).toEqual({ index: 39 });
  });

  it("tracks own-save entries with TTL, bounded capacity, removal, and reset", () => {
    const entries: SpaceOwnSaveEntry[] = [];
    const entry = recordOwnSaveEntry(entries, "sig-1", 1_000);
    expect(entry).not.toBeNull();
    expect(consumeOwnSaveEntry(entries, "sig-1", 5_999)).toBe(true);
    expect(consumeOwnSaveEntry(entries, "sig-1", 6_000)).toBe(false);

    const removable = recordOwnSaveEntry(entries, "sig-2", 1_000);
    removeOwnSaveEntry(entries, removable);
    expect(consumeOwnSaveEntry(entries, "sig-2", 1_000)).toBe(false);

    recordOwnSaveEntry(entries, "expired", 0);
    expect(consumeOwnSaveEntry(entries, "expired", 6_000)).toBe(false);

    for (let index = 0; index < 33; index += 1) {
      recordOwnSaveEntry(entries, `bounded-${index}`, 10_000);
    }
    expect(entries).toHaveLength(32);
    expect(consumeOwnSaveEntry(entries, "bounded-0", 10_000)).toBe(false);
    expect(consumeOwnSaveEntry(entries, "bounded-32", 10_000)).toBe(true);
    resetOwnSaveEntries(entries);
    expect(entries).toHaveLength(0);
  });

  it("selects the freshest loaded state and parses iframe protocol messages", () => {
    expect(
      selectLoadedSpaceState({ source: "fetched" }, null, {
        state: null,
        timestamp: null,
      }),
    ).toEqual({ source: "fetched" });
    expect(
      selectLoadedSpaceState(
        { source: "fetched" },
        "2026-06-01T10:00:02.000Z",
        { state: { source: "pre" }, timestamp: "2026-06-01T10:00:01.000Z" },
      ),
    ).toEqual({ source: "fetched" });
    expect(
      selectLoadedSpaceState(
        { source: "fetched" },
        "2026-06-01T10:00:01.000Z",
        { state: { source: "pre" }, timestamp: "2026-06-01T10:00:02.000Z" },
      ),
    ).toEqual({ source: "pre" });
    expect(
      selectLoadedSpaceState({ source: "fetched" }, "not-a-date", {
        state: { source: "pre" },
        timestamp: "2026-06-01T10:00:02.000Z",
      }),
    ).toEqual({ source: "pre" });

    expect(
      parseSpaceActionCall({
        requestId: "req-1",
        action: "increment",
        input: { by: 2 },
      }),
    ).toEqual({
      requestId: "req-1",
      action: "increment",
      input: { by: 2 },
    });
    expect(
      parseSpaceActionCall({ requestId: "req-1", action: "increment" }),
    ).toEqual({ requestId: "req-1", action: "increment", input: {} });
    expect(parseSpaceActionCall({ requestId: "", action: "increment" })).toBeNull();
    expect(
      parseSpaceIframeMessage({ type: "muse:space-ready", spaceId: "space-1" }, "space-1"),
    ).toEqual({ kind: "ready" });
    expect(
      parseSpaceIframeMessage(
        {
          type: "muse:space-action-call",
          spaceId: "space-1",
          requestId: "req-1",
          action: "increment",
          input: { by: 1 },
        },
        "space-1",
      ),
    ).toEqual({
      kind: "action-call",
      call: { requestId: "req-1", action: "increment", input: { by: 1 } },
    });
    expect(
      parseSpaceIframeMessage(
        { type: "muse:space-state", spaceId: "space-1", state: { count: 2 } },
        "space-1",
      ),
    ).toEqual({ kind: "state", state: { count: 2 } });
    expect(
      parseSpaceIframeMessage(
        { type: "muse:space-state", spaceId: "other", state: { count: 2 } },
        "space-1",
      ),
    ).toBeNull();
    expect(
      parseSpaceIframeMessage(
        { type: "muse:space-state", spaceId: "space-1", state: [1, 2] },
        "space-1",
      ),
    ).toBeNull();
  });

  it("deduplicates action invocation results and plans realtime state syncs", () => {
    const seen = new Set<string>();
    const first = recordSpaceActionInvocationResult({
      spaceId: "space-1",
      requestId: "req-1",
      response: {
        invocationId: "inv-1",
        ok: true,
        result: { total: 3 },
        state: { count: 3 },
      },
      seenInvocations: seen,
    });
    expect(first.alreadySeen).toBe(false);
    expect(first.nextState).toEqual({ count: 3 });
    expect(first.message).toEqual({
      type: "muse:space-action-result",
      spaceId: "space-1",
      requestId: "req-1",
      invocationId: "inv-1",
      ok: true,
      result: { total: 3 },
      state: { count: 3 },
      error: undefined,
      skipStateApply: false,
    });

    const replay = recordSpaceActionInvocationResult({
      spaceId: "space-1",
      requestId: "req-2",
      response: {
        invocationId: "inv-1",
        ok: true,
        result: { total: 3 },
        state: { count: 3 },
      },
      seenInvocations: seen,
    });
    expect(replay.alreadySeen).toBe(true);
    expect(replay.nextState).toBeNull();
    expect(replay.message.skipStateApply).toBe(true);

    const entries: SpaceOwnSaveEntry[] = [];
    const ownSave = recordOwnSaveEntry(entries, '{"a":1,"b":2}', 1_000);
    expect(ownSave).not.toBeNull();
    expect(
      evaluateSpaceStateSync({
        state: { b: 2, a: 1 },
        updatedAt: "2026-06-01T10:00:00.000Z",
        stateReady: true,
        latestState: { b: 2, a: 1 },
        hasPendingSave: true,
        inFlightLocalSaves: 1,
        ownSaveEntries: entries,
      }),
    ).toEqual({ skip: true, storePreReady: false, clearPendingSave: false });

    expect(
      evaluateSpaceStateSync({
        state: { b: 2, a: 1 },
        updatedAt: "2026-06-01T10:00:00.000Z",
        stateReady: true,
        latestState: { b: 2, a: 1 },
        hasPendingSave: true,
        inFlightLocalSaves: 1,
        ownSaveEntries: [],
      }),
    ).toEqual({ skip: true, storePreReady: false, clearPendingSave: false });

    expect(
      evaluateSpaceStateSync({
        state: { count: 2 },
        updatedAt: "2026-06-01T10:00:00.000Z",
        stateReady: false,
        latestState: {},
        hasPendingSave: false,
        inFlightLocalSaves: 0,
        ownSaveEntries: [],
      }),
    ).toEqual({ skip: false, storePreReady: true, clearPendingSave: false });

    expect(
      evaluateSpaceStateSync({
        state: { count: 2 },
        updatedAt: "2026-06-01T10:00:00.000Z",
        stateReady: true,
        latestState: { count: 1 },
        hasPendingSave: false,
        inFlightLocalSaves: 0,
        ownSaveEntries: [],
      }),
    ).toEqual({ skip: false, storePreReady: false, clearPendingSave: true });

    const actionPlan = planSpaceRealtimeEvent({
      artifactId: "space-1",
      event: {
        type: "space.action.invoked",
        invocationId: "inv-9",
        action: "increment",
        input: { by: 1 },
        result: null,
        state: { count: 4 },
        caller: "agent",
        invokedAt: "2026-06-01T10:00:00.000Z",
      },
      stateReady: false,
      latestState: {},
      hasPendingSave: false,
      inFlightLocalSaves: 0,
      ownSaveEntries: [],
      seenInvocations: new Set<string>(),
    });
    expect(actionPlan).toMatchObject({
      storePreReady: true,
      preReadyState: { count: 4 },
      preReadyTimestamp: "2026-06-01T10:00:00.000Z",
      latestState: { count: 4 },
      clearPendingSave: false,
    });
    expect(actionPlan?.message).toMatchObject({
      type: "muse:space-action",
      spaceId: "space-1",
      skipStateApply: false,
    });

    const syncPlan = planSpaceRealtimeEvent({
      artifactId: "space-1",
      event: {
        type: "space.state.updated",
        state: { count: 5 },
        updatedAt: "2026-06-01T10:00:01.000Z",
      },
      stateReady: true,
      latestState: { count: 4 },
      hasPendingSave: true,
      inFlightLocalSaves: 1,
      ownSaveEntries: [],
      seenInvocations: new Set<string>(),
    });
    expect(syncPlan).toMatchObject({
      storePreReady: false,
      preReadyState: null,
      preReadyTimestamp: null,
      latestState: { count: 5 },
      clearPendingSave: false,
    });
    expect(syncPlan?.message).toEqual({
      type: "muse:space-state-sync",
      spaceId: "space-1",
      state: { count: 5 },
    });
    expect(
      planSpaceRealtimeEvent({
        artifactId: "space-1",
        event: { type: "space.unrelated" },
        stateReady: true,
        latestState: {},
        hasPendingSave: false,
        inFlightLocalSaves: 0,
        ownSaveEntries: [],
        seenInvocations: new Set<string>(),
      }),
    ).toBeNull();
  });

  it("flushes keepalive state and tracks in-flight saves until settled", async () => {
    const fetchMock = vi.fn(
      async (input: RequestInfo | URL, init?: RequestInit) => {
        expect(String(input)).toBe("/api/artifacts/space%201/state");
        expect(init?.method).toBe("PUT");
        expect(init?.credentials).toBe("same-origin");
        expect(init?.keepalive).toBe(true);
        expect(JSON.parse(String(init?.body ?? "{}"))).toEqual({
          state: { count: 2 },
        });
        return new Response("{}", { status: 200 });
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

    const deferred = createDeferred();
    let settled = 0;
    trackInFlightSpaceSave("space-2", deferred.promise, () => {
      settled += 1;
    });
    expect(waitForInFlightSpaceSave("space-2")).toBe(deferred.promise);
    deferred.resolve();
    await deferred.promise;
    await Promise.resolve();
    expect(settled).toBe(1);
    expect(waitForInFlightSpaceSave("space-2")).toBeUndefined();
  });
});
