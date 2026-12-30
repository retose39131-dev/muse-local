import { StrictMode, type ReactNode } from "react";
import { act, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type {
  ApprovalDto,
  ApprovalListResponse,
  ArtifactDto,
  ArtifactListResponse,
  AuthStatusResponse,
  ConnectorListResponse,
  SessionResponse,
  SystemActivityResponse,
} from "@muse/shared";
import { useApprovalAlerts } from "../src/hooks/use-approval-alerts";
import { useApprovalHistory } from "../src/hooks/use-approval-history";
import { useAuthSession } from "../src/hooks/use-auth";
import { useConnectors } from "../src/hooks/use-connectors";
import { useLibrary } from "../src/hooks/use-library";
import { api } from "../src/lib/api";
import { LocaleProvider, setCurrentLocale } from "../src/lib/i18n";

interface Deferred<T> {
  promise: Promise<T>;
  resolve: (value: T) => void;
  reject: (reason: unknown) => void;
}

function createDeferred<T>(): Deferred<T> {
  let resolveFn: ((value: T) => void) | undefined;
  let rejectFn: ((reason: unknown) => void) | undefined;
  const promise = new Promise<T>((resolve, reject) => {
    resolveFn = resolve;
    rejectFn = reject;
  });
  return {
    promise,
    resolve: (value) => resolveFn?.(value),
    reject: (reason) => rejectFn?.(reason),
  };
}

class FakeWebSocket {
  static CONNECTING = 0;
  static OPEN = 1;
  static CLOSING = 2;
  static CLOSED = 3;
  static instances: FakeWebSocket[] = [];

  onopen: ((ev: Event) => void) | null = null;
  onmessage: ((ev: MessageEvent<string>) => void) | null = null;
  onerror: ((ev: Event) => void) | null = null;
  onclose: ((ev: CloseEvent) => void) | null = null;
  closed = false;

  constructor(_url: string) {
    FakeWebSocket.instances.push(this);
  }

  close(): void {
    this.closed = true;
  }

  send(): void {
    // no-op
  }
}

function makeWrapper(strict = false) {
  return function Wrapper({ children }: { children: ReactNode }) {
    const content = <LocaleProvider>{children}</LocaleProvider>;
    return strict ? <StrictMode>{content}</StrictMode> : content;
  };
}

async function flushMicrotasks(rounds = 4): Promise<void> {
  for (let i = 0; i < rounds; i += 1) {
    await Promise.resolve();
  }
}

function makeActivity(
  pendingApprovals: number,
  runId: string,
): SystemActivityResponse {
  return {
    pendingApprovals,
    activeRuns: [
      {
        threadId: "thread-1",
        runId,
        status: "running",
        statusPhrase: `Running ${runId}`,
        createdAt: "2026-12-30T00:00:00.000Z",
      },
    ],
  };
}

function makeApproval(id: string, title: string): ApprovalDto {
  return {
    id,
    runId: "run-1",
    threadId: "thread-1",
    toolCallId: "tc-1",
    toolName: "http_request",
    actionKind: "http",
    target: "example.com",
    method: "GET",
    path: "/",
    params: {},
    editedParams: null,
    status: "pending",
    decisionKind: "pending",
    decision: "pending",
    decisionScope: "once",
    riskLevel: "normal",
    riskCategory: null,
    canAlwaysAllow: true,
    site: "example.com",
    feedback: null,
    remember: false,
    policyId: null,
    policyRevoked: false,
    humanTitle: title,
    humanDescription: title,
    iconKind: "web",
    createdAt: "2026-12-30T00:00:00.000Z",
    expiresAt: "2026-12-30T01:00:00.000Z",
    decidedAt: null,
  };
}

function makeConnectorList(redirectUri: string): ConnectorListResponse {
  return {
    connectors: [
      {
        id: "google",
        name: "Google Workspace",
        configured: true,
        connected: false,
        needsReauth: false,
        status: "disconnected",
        clientIdMasked: "1234...abcd",
        redirectUri,
        accountEmail: null,
        scopes: [],
        connectedAt: null,
        accessTokenExpiresAt: null,
        lastRefreshAt: null,
        lastError: null,
      },
    ],
    permissions: {
      gmail: { read: "ask", write: "ask" },
      calendar: { read: "ask", write: "ask" },
    },
  };
}

function makeArtifact(id: string, title: string): ArtifactDto {
  return {
    id,
    title,
    fileName: `${id}.md`,
    kind: "markdown",
    mimeType: "text/markdown",
    size: 64,
    threadId: null,
    runId: null,
    createdAt: "2026-12-30T00:00:00.000Z",
  };
}

const SAMPLE_SESSION: SessionResponse = {
  authenticated: true,
  owner: {
    id: 1,
    createdAt: "2026-12-30T00:00:00.000Z",
  },
};

describe("Ticket 06 v25: hook async-effect unmount cleanup and StrictMode sequence guards", () => {
  beforeEach(() => {
    FakeWebSocket.instances = [];
    vi.stubGlobal("WebSocket", FakeWebSocket);
    window.localStorage.setItem("muse.locale", "en");
    setCurrentLocale("en");
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
    window.localStorage.clear();
    setCurrentLocale("zh-CN");
  });

  it("useApprovalAlerts ignores stale out-of-order refresh and unmount completions, and works under StrictMode", async () => {
    const first = createDeferred<SystemActivityResponse>();
    const second = createDeferred<SystemActivityResponse>();
    vi.spyOn(api, "systemActivity")
      .mockReturnValueOnce(first.promise)
      .mockReturnValueOnce(second.promise);

    const { result, unmount } = renderHook(() => useApprovalAlerts(), {
      wrapper: makeWrapper(false),
    });

    await act(async () => {
      const pendingRefresh = result.current.refresh();
      second.resolve(makeActivity(2, "run-new"));
      await pendingRefresh;
    });

    expect(result.current.pendingCount).toBe(2);
    expect(result.current.activeRuns.map((item) => item.runId)).toEqual(["run-new"]);

    await act(async () => {
      first.resolve(makeActivity(9, "run-stale"));
      await flushMicrotasks();
    });

    expect(result.current.pendingCount).toBe(2);
    expect(result.current.activeRuns.map((item) => item.runId)).toEqual(["run-new"]);

    const afterUnmount = createDeferred<SystemActivityResponse>();
    vi.spyOn(api, "systemActivity").mockReturnValueOnce(afterUnmount.promise);
    act(() => {
      void result.current.refresh();
    });
    unmount();
    await act(async () => {
      afterUnmount.resolve(makeActivity(5, "run-after-unmount"));
      await flushMicrotasks();
    });

    vi.spyOn(api, "systemActivity").mockResolvedValue(makeActivity(3, "run-strict"));
    const strict = renderHook(() => useApprovalAlerts(), {
      wrapper: makeWrapper(true),
    });
    await act(async () => {
      await flushMicrotasks();
    });
    expect(strict.result.current.pendingCount).toBe(3);
    expect(strict.result.current.activeRuns.map((item) => item.runId)).toEqual(["run-strict"]);

    vi.useFakeTimers();
    const wsRefreshSpy = vi
      .spyOn(api, "systemActivity")
      .mockResolvedValue(makeActivity(7, "run-ws"));
    wsRefreshSpy.mockClear();
    const activeSocket = FakeWebSocket.instances[FakeWebSocket.instances.length - 1];
    if (!activeSocket) throw new Error("Expected active WebSocket instance");
    act(() => {
      activeSocket.onmessage?.(
        new MessageEvent<string>("message", {
          data: JSON.stringify({ type: "approval.created" }),
        }),
      );
    });
    await act(async () => {
      vi.advanceTimersByTime(80);
      await flushMicrotasks();
    });
    expect(wsRefreshSpy).toHaveBeenCalledTimes(1);
    expect(strict.result.current.pendingCount).toBe(7);
    vi.useRealTimers();
    strict.unmount();
  });

  it("useApprovalHistory discards stale out-of-order refresh and post-unmount resolutions, and loads under StrictMode", async () => {
    const first = createDeferred<ApprovalListResponse>();
    const second = createDeferred<ApprovalListResponse>();
    vi.spyOn(api, "approvals")
      .mockReturnValueOnce(first.promise)
      .mockReturnValueOnce(second.promise);

    const { result, unmount } = renderHook(() => useApprovalHistory(), {
      wrapper: makeWrapper(false),
    });

    await act(async () => {
      const pending = result.current.refresh();
      second.resolve({ approvals: [makeApproval("app-new", "New approval")] });
      await pending;
    });

    expect(result.current.approvals.map((item) => item.id)).toEqual(["app-new"]);
    expect(result.current.loading).toBe(false);

    await act(async () => {
      first.resolve({ approvals: [makeApproval("app-stale", "Stale approval")] });
      await flushMicrotasks();
    });

    expect(result.current.approvals.map((item) => item.id)).toEqual(["app-new"]);

    const afterUnmount = createDeferred<ApprovalListResponse>();
    vi.spyOn(api, "approvals").mockReturnValueOnce(afterUnmount.promise);
    act(() => {
      void result.current.refresh();
    });
    unmount();
    await act(async () => {
      afterUnmount.reject(new Error("unmounted failure"));
      await flushMicrotasks();
    });

    vi.spyOn(api, "approvals").mockResolvedValue({
      approvals: [makeApproval("app-strict", "Strict approval")],
    });
    const strict = renderHook(() => useApprovalHistory(), {
      wrapper: makeWrapper(true),
    });
    await act(async () => {
      await flushMicrotasks();
    });
    expect(strict.result.current.loading).toBe(false);
    expect(strict.result.current.approvals.map((item) => item.id)).toEqual(["app-strict"]);
    strict.unmount();
  });

  it("useAuthSession short-circuits chained api.me() after unmount and completes cleanly under StrictMode", async () => {
    const statusDeferred = createDeferred<AuthStatusResponse>();
    vi.spyOn(api, "authStatus").mockReturnValueOnce(statusDeferred.promise);
    const meSpy = vi.spyOn(api, "me").mockResolvedValue(SAMPLE_SESSION);

    const { unmount } = renderHook(() => useAuthSession(), {
      wrapper: makeWrapper(false),
    });

    unmount();
    await act(async () => {
      statusDeferred.resolve({ setupRequired: false, authenticated: true });
      await flushMicrotasks();
    });

    expect(meSpy).toHaveBeenCalledTimes(0);

    vi.spyOn(api, "authStatus").mockResolvedValue({
      setupRequired: false,
      authenticated: true,
    });
    const strict = renderHook(() => useAuthSession(), {
      wrapper: makeWrapper(true),
    });
    await act(async () => {
      await flushMicrotasks();
    });
    expect(strict.result.current.phase).toEqual({
      kind: "ready",
      session: SAMPLE_SESSION,
    });
    strict.unmount();
  });

  it("useConnectors discards stale out-of-order loads and post-unmount rejections, and loads under StrictMode", async () => {
    const first = createDeferred<ConnectorListResponse>();
    const second = createDeferred<ConnectorListResponse>();
    vi.spyOn(api, "connectors")
      .mockReturnValueOnce(first.promise)
      .mockReturnValueOnce(second.promise);

    const { result, unmount } = renderHook(() => useConnectors(), {
      wrapper: makeWrapper(false),
    });

    await act(async () => {
      const pending = result.current.load();
      second.resolve(makeConnectorList("http://localhost/new-callback"));
      await pending;
    });

    expect(result.current.redirectUri).toBe("http://localhost/new-callback");
    expect(result.current.loading).toBe(false);

    await act(async () => {
      first.resolve(makeConnectorList("http://localhost/stale-callback"));
      await flushMicrotasks();
    });

    expect(result.current.redirectUri).toBe("http://localhost/new-callback");

    const afterUnmount = createDeferred<ConnectorListResponse>();
    vi.spyOn(api, "connectors").mockReturnValueOnce(afterUnmount.promise);
    act(() => {
      void result.current.load();
    });
    unmount();
    await act(async () => {
      afterUnmount.reject(new Error("unmounted connector load"));
      await flushMicrotasks();
    });

    vi.spyOn(api, "connectors").mockResolvedValue(
      makeConnectorList("http://localhost/strict-callback"),
    );
    const strict = renderHook(() => useConnectors(), {
      wrapper: makeWrapper(true),
    });
    await act(async () => {
      await flushMicrotasks();
    });
    expect(strict.result.current.loading).toBe(false);
    expect(strict.result.current.redirectUri).toBe("http://localhost/strict-callback");
    strict.unmount();
  });

  it("useLibrary discards stale out-of-order search responses and post-unmount completions, and loads under StrictMode", async () => {
    vi.useFakeTimers();
    const first = createDeferred<ArtifactListResponse>();
    const second = createDeferred<ArtifactListResponse>();
    const artifactsSpy = vi
      .spyOn(api, "artifacts")
      .mockReturnValueOnce(first.promise)
      .mockReturnValueOnce(second.promise);

    const { result, rerender, unmount } = renderHook(
      ({ q }: { q: string }) => useLibrary("all", q),
      {
        initialProps: { q: "" },
        wrapper: makeWrapper(false),
      },
    );

    rerender({ q: "fresh" });
    await act(async () => {
      vi.advanceTimersByTime(200);
      await flushMicrotasks();
    });
    expect(artifactsSpy).toHaveBeenCalledTimes(2);

    await act(async () => {
      second.resolve({ artifacts: [makeArtifact("art-fresh", "Fresh doc")] });
      await flushMicrotasks();
    });
    expect(result.current.artifacts.map((item) => item.id)).toEqual(["art-fresh"]);

    await act(async () => {
      first.resolve({ artifacts: [makeArtifact("art-stale", "Stale doc")] });
      await flushMicrotasks();
    });
    expect(result.current.artifacts.map((item) => item.id)).toEqual(["art-fresh"]);

    const afterUnmount = createDeferred<ArtifactListResponse>();
    artifactsSpy.mockReturnValueOnce(afterUnmount.promise);
    rerender({ q: "unmount" });
    await act(async () => {
      vi.advanceTimersByTime(200);
      await flushMicrotasks();
    });
    unmount();
    await act(async () => {
      afterUnmount.reject(new Error("unmounted artifacts load"));
      await flushMicrotasks();
    });

    artifactsSpy.mockResolvedValue({
      artifacts: [makeArtifact("art-strict", "Strict doc")],
    });
    const strict = renderHook(() => useLibrary("all"), {
      wrapper: makeWrapper(true),
    });
    await act(async () => {
      await flushMicrotasks();
    });
    expect(strict.result.current.loading).toBe(false);
    expect(strict.result.current.artifacts.map((item) => item.id)).toEqual(["art-strict"]);
    strict.unmount();
  });

  it("mutations invalidate in-flight stale loads in useApprovalHistory, useConnectors, and useLibrary", async () => {
    const staleApprovals = createDeferred<ApprovalListResponse>();
    vi.spyOn(api, "approvals").mockReturnValueOnce(staleApprovals.promise);
    const decidedApproval: ApprovalDto = {
      ...makeApproval("app-1", "Approve write"),
      status: "approved",
      decisionKind: "approved_once",
      decision: "approved_once",
      decidedAt: "2026-12-30T00:01:00.000Z",
    };
    vi.spyOn(api, "decideApproval").mockResolvedValueOnce({
      approval: decidedApproval,
    });

    const history = renderHook(() => useApprovalHistory(), {
      wrapper: makeWrapper(false),
    });
    await act(async () => {
      await history.result.current.decide("app-1", {
        action: "approve",
        scope: "once",
      });
    });
    expect(history.result.current.approvals.map((a) => a.status)).toEqual([
      "approved",
    ]);
    await act(async () => {
      staleApprovals.resolve({
        approvals: [makeApproval("app-1", "Approve write")],
      });
      await flushMicrotasks();
    });
    expect(history.result.current.approvals.map((a) => a.status)).toEqual([
      "approved",
    ]);
    history.unmount();

    const staleConnectors = createDeferred<ConnectorListResponse>();
    vi.spyOn(api, "connectors").mockReturnValueOnce(staleConnectors.promise);
    const disconnectedList = makeConnectorList("http://localhost/after-disconnect");
    vi.spyOn(api, "disconnectGoogle").mockResolvedValueOnce({
      connector: disconnectedList.connectors[0]!,
      permissions: disconnectedList.permissions,
    });
    const connectors = renderHook(() => useConnectors(), {
      wrapper: makeWrapper(false),
    });
    await act(async () => {
      await connectors.result.current.handleDisconnect();
    });
    expect(connectors.result.current.data?.connectors[0]?.redirectUri).toBe(
      "http://localhost/after-disconnect",
    );
    await act(async () => {
      staleConnectors.resolve(makeConnectorList("http://localhost/stale-list"));
      await flushMicrotasks();
    });
    expect(connectors.result.current.data?.connectors[0]?.redirectUri).toBe(
      "http://localhost/after-disconnect",
    );
    connectors.unmount();

    const staleArtifacts = createDeferred<ArtifactListResponse>();
    const initialArtifacts = [makeArtifact("art-1", "Keep"), makeArtifact("art-2", "Drop")];
    vi.spyOn(api, "artifacts")
      .mockResolvedValueOnce({ artifacts: initialArtifacts })
      .mockReturnValueOnce(staleArtifacts.promise);
    vi.spyOn(api, "deleteArtifact").mockResolvedValueOnce(undefined);
    const library = renderHook(({ q }: { q: string }) => useLibrary("all", q), {
      initialProps: { q: "" },
      wrapper: makeWrapper(false),
    });
    await act(async () => {
      await flushMicrotasks();
    });
    expect(library.result.current.artifacts.map((a) => a.id)).toEqual([
      "art-1",
      "art-2",
    ]);

    vi.useFakeTimers();
    library.rerender({ q: "k" });
    await act(async () => {
      vi.advanceTimersByTime(200);
      await flushMicrotasks();
    });
    vi.useRealTimers();

    await act(async () => {
      await library.result.current.handleDelete(initialArtifacts[1]!);
    });
    expect(library.result.current.artifacts.map((a) => a.id)).toEqual(["art-1"]);
    await act(async () => {
      staleArtifacts.resolve({ artifacts: initialArtifacts });
      await flushMicrotasks();
    });
    expect(library.result.current.artifacts.map((a) => a.id)).toEqual(["art-1"]);
    library.unmount();
  });
});
