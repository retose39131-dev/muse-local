import { act, renderHook } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type {
  ApprovalDto,
  ArtifactDto,
  ChatMessageDto,
  MainChatStateResponse,
  RunDto,
} from "@muse/shared";
import {
  useThreadChatActions,
  type ThreadChatActions,
} from "../src/hooks/use-thread-actions";
import { useThreadMessageActions } from "../src/hooks/use-thread-message-actions";

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(body === null ? null : JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" },
  });
}

function emptyResponse(status = 204): Response {
  return new Response(null, { status });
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

function makeMessage(overrides: Partial<ChatMessageDto> = {}): ChatMessageDto {
  return {
    id: 1,
    threadId: "main",
    role: "assistant",
    content: "Hello",
    status: "complete",
    runId: null,
    inputTokens: null,
    outputTokens: null,
    options: [],
    selectedOption: null,
    selectedOptionAt: null,
    replyToMessageId: null,
    replyTo: null,
    reactions: [],
    attachments: [],
    createdAt: "2026-12-29T00:00:00.000Z",
    updatedAt: "2026-12-29T00:00:00.000Z",
    ...overrides,
  };
}

function makeRun(overrides: Partial<RunDto> = {}): RunDto {
  return {
    id: "run-1",
    threadId: "main",
    kind: "chat",
    status: "running",
    steps: [],
    createdAt: "2026-12-29T00:00:00.000Z",
    updatedAt: "2026-12-29T00:00:00.000Z",
    ...overrides,
  } as RunDto;
}

function makeApproval(overrides: Partial<ApprovalDto> = {}): ApprovalDto {
  return {
    id: "apr-1",
    status: "pending",
    createdAt: "2026-12-29T00:00:00.000Z",
    updatedAt: "2026-12-29T00:00:00.000Z",
    ...overrides,
  } as ApprovalDto;
}

function makeArtifact(overrides: Partial<ArtifactDto> = {}): ArtifactDto {
  return {
    id: "art-1",
    title: "Report",
    createdAt: "2026-12-29T00:00:00.000Z",
    ...overrides,
  } as ArtifactDto;
}

function makeState(
  overrides: Partial<MainChatStateResponse> = {},
): MainChatStateResponse {
  return {
    thread: {
      id: "main",
      kind: "main",
      title: "Main Chat",
      pinned: false,
      titleManuallySet: false,
      archived: false,
      lastReadAt: null,
      unreadCount: 0,
      createdAt: "2026-12-29T00:00:00.000Z",
      updatedAt: "2026-12-29T00:00:00.000Z",
    },
    messages: [],
    activeRun: null,
    latestRun: null,
    approvals: [],
    artifacts: [],
    ...overrides,
  } as MainChatStateResponse;
}

function createStateHarness(initial: MainChatStateResponse) {
  let state: MainChatStateResponse | null = initial;
  const setState = vi.fn(
    (
      updater:
        | MainChatStateResponse
        | null
        | ((prev: MainChatStateResponse | null) => MainChatStateResponse | null),
    ) => {
      state = typeof updater === "function" ? updater(state) : updater;
    },
  );
  const setError = vi.fn();
  return {
    getState: () => state,
    setState,
    setError,
  };
}

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("Ticket 04 v17 useThreadMessageActions decomposition", () => {
  it("supports concurrent sendMessage calls and tracks sending until all settle", async () => {
    const g1 = deferred<Response>();
    const g2 = deferred<Response>();
    let call = 0;

    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        if (String(input) === "/api/threads/main/messages" && init?.method === "POST") {
          call += 1;
          return call === 1 ? g1.promise : g2.promise;
        }
        return jsonResponse({ error: { message: "not found" } }, 404);
      }),
    );

    const harness = createStateHarness(makeState());
    const { result, rerender } = renderHook(
      ({ state }) =>
        useThreadMessageActions({
          threadId: "main",
          state,
          setState: harness.setState,
          setError: harness.setError,
        }),
      { initialProps: { state: harness.getState() } },
    );

    expect(await result.current.sendMessage("   ")).toBe(false);
    expect(call).toBe(0);

    let p1!: Promise<boolean>;
    let p2!: Promise<boolean>;
    act(() => {
      p1 = result.current.sendMessage("first");
      p2 = result.current.sendMessage("second");
    });
    expect(call).toBe(2);
    expect(result.current.sending).toBe(true);

    await act(async () => {
      g1.resolve(
        jsonResponse({
          message: makeMessage({ id: 10, role: "owner", content: "first" }),
          run: makeRun({ id: "run-10", status: "queued" }),
        }),
      );
      await p1;
    });
    rerender({ state: harness.getState() });
    expect(result.current.sending).toBe(true);

    await act(async () => {
      g2.resolve(
        jsonResponse({
          message: makeMessage({ id: 11, role: "owner", content: "second" }),
          run: makeRun({ id: "run-11", status: "running" }),
        }),
      );
      await p2;
    });
    rerender({ state: harness.getState() });
    expect(result.current.sending).toBe(false);
    expect(harness.getState()?.messages.map((m) => m.id)).toEqual([10, 11]);
    expect(harness.getState()?.activeRun?.id).toBe("run-11");
  });

  it("handles sendMessage failure, sendThreadCommand lock, reactions, and deleteMessage dedupe", async () => {
    const cmdGate = deferred<Response>();
    const reactGate = deferred<Response>();
    const delGate = deferred<Response>();
    let cmdCalls = 0;
    let reactPostCalls = 0;
    let reactDeleteCalls = 0;
    let delCalls = 0;

    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = String(input);
        const method = init?.method ?? "GET";
        if (url === "/api/threads/main/messages" && method === "POST") {
          return jsonResponse({ error: { message: "send failed" } }, 500);
        }
        if (url === "/api/threads/main/commands" && method === "POST") {
          cmdCalls += 1;
          return cmdGate.promise;
        }
        if (url === "/api/threads/main/messages/5/reactions" && method === "POST") {
          reactPostCalls += 1;
          return reactGate.promise;
        }
        if (
          url.startsWith("/api/threads/main/messages/5/reactions?emoji=") &&
          method === "DELETE"
        ) {
          reactDeleteCalls += 1;
          return jsonResponse({
            message: makeMessage({ id: 5, reactions: [] }),
          });
        }
        if (url === "/api/threads/main/messages/5" && method === "DELETE") {
          delCalls += 1;
          return delGate.promise;
        }
        return jsonResponse({ error: { message: "not found" } }, 404);
      }),
    );

    const harness = createStateHarness(
      makeState({ messages: [makeMessage({ id: 5, content: "Hi" })] }),
    );
    const { result, rerender } = renderHook(
      ({ state }) =>
        useThreadMessageActions({
          threadId: "main",
          state,
          setState: harness.setState,
          setError: harness.setError,
        }),
      { initialProps: { state: harness.getState() } },
    );

    await act(async () => {
      expect(await result.current.sendMessage("oops")).toBe(false);
    });
    expect(harness.setError).toHaveBeenCalledWith("send failed");

    let c1!: Promise<boolean>;
    let c2!: Promise<boolean>;
    act(() => {
      c1 = result.current.sendThreadCommand("compact");
      c2 = result.current.sendThreadCommand("compact");
    });
    expect(cmdCalls).toBe(1);
    expect(result.current.commandBusy).toBe(true);
    await act(async () => {
      cmdGate.resolve(
        jsonResponse({
          messages: [makeMessage({ id: 6, role: "assistant", content: "Compacted" })],
        }),
      );
      expect(await c1).toBe(true);
      expect(await c2).toBe(false);
    });
    rerender({ state: harness.getState() });
    expect(result.current.commandBusy).toBe(false);
    expect(harness.getState()?.messages.map((m) => m.id)).toEqual([5, 6]);

    let r1!: Promise<boolean>;
    let r2!: Promise<boolean>;
    act(() => {
      r1 = result.current.toggleReaction(5, "👍");
      r2 = result.current.toggleReaction(5, "👍");
    });
    expect(reactPostCalls).toBe(1);
    await act(async () => {
      reactGate.resolve(
        jsonResponse({
          message: makeMessage({
            id: 5,
            reactions: [{ emoji: "👍", createdAt: "2026-12-29T00:00:00.000Z" }],
          }),
        }),
      );
      expect(await r1).toBe(true);
      expect(await r2).toBe(false);
    });
    rerender({ state: harness.getState() });

    await act(async () => {
      expect(await result.current.toggleReaction(5, "👍")).toBe(true);
    });
    expect(reactDeleteCalls).toBe(1);
    rerender({ state: harness.getState() });

    let d1!: Promise<boolean>;
    let d2!: Promise<boolean>;
    act(() => {
      d1 = result.current.deleteMessage(5);
      d2 = result.current.deleteMessage(5);
    });
    expect(delCalls).toBe(1);
    await act(async () => {
      delGate.resolve(emptyResponse());
      expect(await d1).toBe(true);
      expect(await d2).toBe(false);
    });
    rerender({ state: harness.getState() });
    expect(harness.getState()?.messages.map((m) => m.id)).toEqual([6]);
  });

  it("handles quick option optimistic update, follow-up send, non-selected skip, and error rollback", async () => {
    const optGate = deferred<Response>();
    let optCalls = 0;
    let sendCalls = 0;
    let mode: "selected" | "already" | "fail" = "selected";

    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = String(input);
        const method = init?.method ?? "GET";
        if (url === "/api/threads/main/messages/2/selected-option" && method === "POST") {
          optCalls += 1;
          if (mode === "selected") return optGate.promise;
          if (mode === "already") {
            return jsonResponse({
              selected: false,
              message: makeMessage({
                id: 2,
                options: [{ label: "Yes", sendText: "Yes" }],
                selectedOption: "Yes",
              }),
            });
          }
          return jsonResponse({ error: { message: "option rejected" } }, 400);
        }
        if (url === "/api/threads/main/messages" && method === "POST") {
          sendCalls += 1;
          return jsonResponse({
            message: makeMessage({ id: 9, role: "owner", content: "Yes" }),
            run: makeRun({ id: "run-9", status: "queued" }),
          });
        }
        return jsonResponse({ error: { message: "not found" } }, 404);
      }),
    );

    const target = makeMessage({
      id: 2,
      options: [{ label: "Yes", sendText: "Yes" }],
      selectedOption: null,
    });
    const harness = createStateHarness(makeState({ messages: [target] }));
    const { result, rerender } = renderHook(
      ({ state }) =>
        useThreadMessageActions({
          threadId: "main",
          state,
          setState: harness.setState,
          setError: harness.setError,
        }),
      { initialProps: { state: harness.getState() } },
    );

    let o1!: Promise<boolean>;
    let o2!: Promise<boolean>;
    act(() => {
      o1 = result.current.answerQuickOption(2, "Yes");
      o2 = result.current.answerQuickOption(2, "Yes");
    });
    expect(optCalls).toBe(1);
    expect(harness.getState()?.messages[0]?.selectedOption).toBe("Yes");

    await act(async () => {
      optGate.resolve(
        jsonResponse({
          selected: true,
          message: makeMessage({
            id: 2,
            options: [{ label: "Yes", sendText: "Yes" }],
            selectedOption: "Yes",
          }),
        }),
      );
      expect(await o1).toBe(true);
      expect(await o2).toBe(false);
    });
    expect(sendCalls).toBe(1);

    // selected: false does not trigger sendMessage
    mode = "already";
    const freshHarness = createStateHarness(makeState({ messages: [target] }));
    const alreadyHook = renderHook(() =>
      useThreadMessageActions({
        threadId: "main",
        state: freshHarness.getState(),
        setState: freshHarness.setState,
        setError: freshHarness.setError,
      }),
    );
    await act(async () => {
      expect(await alreadyHook.result.current.answerQuickOption(2, "Yes")).toBe(false);
    });
    expect(sendCalls).toBe(1);

    // Failure rolls back optimistic selectedOption
    mode = "fail";
    const failHarness = createStateHarness(makeState({ messages: [target] }));
    const failHook = renderHook(() =>
      useThreadMessageActions({
        threadId: "main",
        state: failHarness.getState(),
        setState: failHarness.setState,
        setError: failHarness.setError,
      }),
    );
    await act(async () => {
      expect(await failHook.result.current.answerQuickOption(2, "Yes")).toBe(false);
    });
    rerender({ state: harness.getState() });
    expect(failHarness.getState()?.messages[0]?.selectedOption).toBeNull();
    expect(failHarness.setError).toHaveBeenCalledWith("option rejected");
  });

  it("ignores late responses after unmount or thread switch without sending follow-up messages", async () => {
    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    const optGate = deferred<Response>();
    const sendGate = deferred<Response>();
    let sendCalls = 0;

    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = String(input);
        if (url.endsWith("/selected-option") && init?.method === "POST") {
          return optGate.promise;
        }
        if (url.endsWith("/messages") && init?.method === "POST") {
          sendCalls += 1;
          return sendGate.promise;
        }
        return jsonResponse({ error: { message: "not found" } }, 404);
      }),
    );

    const target = makeMessage({
      id: 2,
      options: [{ label: "Yes", sendText: "Yes" }],
    });
    const harness = createStateHarness(makeState({ messages: [target] }));
    const { result, rerender, unmount } = renderHook(
      ({ threadId }) =>
        useThreadMessageActions({
          threadId,
          state: harness.getState(),
          setState: harness.setState,
          setError: harness.setError,
        }),
      { initialProps: { threadId: "main" } },
    );

    let pendingOpt!: Promise<boolean>;
    act(() => {
      pendingOpt = result.current.answerQuickOption(2, "Yes");
    });
    harness.setState.mockClear();
    rerender({ threadId: "side-2" });

    await act(async () => {
      optGate.resolve(
        jsonResponse({
          selected: true,
          message: { ...target, selectedOption: "Yes" },
        }),
      );
      expect(await pendingOpt).toBe(false);
    });
    expect(sendCalls).toBe(0);
    expect(harness.setState).not.toHaveBeenCalled();

    let pendingSend!: Promise<boolean>;
    act(() => {
      pendingSend = result.current.sendMessage("in-flight");
    });
    harness.setState.mockClear();
    harness.setError.mockClear();
    unmount();
    await act(async () => {
      sendGate.resolve(
        jsonResponse({
          message: makeMessage({ id: 99, role: "owner", content: "in-flight" }),
          run: makeRun({ id: "run-99", status: "queued" }),
        }),
      );
      expect(await pendingSend).toBe(false);
    });
    expect(harness.setState).not.toHaveBeenCalled();
    expect(errorSpy).not.toHaveBeenCalled();
  });
});

describe("Ticket 04 v17 useThreadChatActions composition and run/approval/artifact actions", () => {
  it("exposes all ThreadChatActions fields and guards concurrent run, approval, and artifact actions", async () => {
    const pauseGate = deferred<Response>();
    const relaxGate = deferred<Response>();
    const approvalGate = deferred<Response>();
    const artifactGate = deferred<Response>();
    let pauseCalls = 0;
    let cancelCalls = 0;
    let relaxCalls = 0;
    let approvalCalls = 0;
    let artifactCalls = 0;

    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = String(input);
        const method = init?.method ?? "GET";
        if (url === "/api/runs/run-1/pause" && method === "POST") {
          pauseCalls += 1;
          return pauseGate.promise;
        }
        if (url === "/api/runs/run-1/cancel" && method === "POST") {
          cancelCalls += 1;
          return jsonResponse(makeRun({ id: "run-1", status: "cancelled" }));
        }
        if (url === "/api/runs/run-1/budget/relax" && method === "POST") {
          relaxCalls += 1;
          return relaxGate.promise;
        }
        if (url === "/api/approvals/apr-1/decision" && method === "POST") {
          approvalCalls += 1;
          return approvalGate.promise;
        }
        if (url === "/api/artifacts/art-1" && method === "DELETE") {
          artifactCalls += 1;
          return artifactGate.promise;
        }
        return jsonResponse({ error: { message: "not found" } }, 404);
      }),
    );

    const activeRun = makeRun({ id: "run-1", status: "running" });
    const harness = createStateHarness(
      makeState({
        activeRun,
        latestRun: activeRun,
        approvals: [makeApproval({ id: "apr-1", status: "pending" })],
        artifacts: [makeArtifact({ id: "art-1" }), makeArtifact({ id: "art-2" })],
      }),
    );
    const { result, rerender } = renderHook(
      ({ state }) =>
        useThreadChatActions({
          threadId: "main",
          state,
          setState: harness.setState,
          setError: harness.setError,
        }),
      { initialProps: { state: harness.getState() } },
    );

    const typedCheck: ThreadChatActions = result.current;
    expect(Object.keys(typedCheck).sort()).toEqual(
      [
        "actionPending",
        "answerQuickOption",
        "approvalPendingId",
        "cancelActiveRun",
        "commandBusy",
        "decideApproval",
        "deleteArtifact",
        "deleteMessage",
        "pauseActiveRun",
        "relaxRunBudget",
        "sendMessage",
        "sendThreadCommand",
        "sending",
        "stopRun",
        "toggleReaction",
      ].sort(),
    );

    let pauseP!: Promise<void>;
    let cancelP!: Promise<void>;
    act(() => {
      pauseP = result.current.pauseActiveRun();
      cancelP = result.current.cancelActiveRun();
    });
    expect(pauseCalls).toBe(1);
    expect(cancelCalls).toBe(0);
    expect(result.current.actionPending).toBe("pause");

    await act(async () => {
      pauseGate.resolve(jsonResponse(makeRun({ id: "run-1", status: "paused" })));
      await Promise.all([pauseP, cancelP]);
    });
    rerender({ state: harness.getState() });
    expect(result.current.actionPending).toBeNull();
    expect(harness.getState()?.latestRun?.status).toBe("paused");

    // Budget resume path
    harness.setState((current) =>
      makeState({
        ...(current ?? {}),
        activeRun: null,
        latestRun: makeRun({ id: "run-1", status: "budget_exceeded" }),
      }),
    );
    rerender({ state: harness.getState() });
    let r1!: Promise<void>;
    let r2!: Promise<void>;
    act(() => {
      r1 = result.current.relaxRunBudget("run-1");
      r2 = result.current.relaxRunBudget("run-1");
    });
    expect(relaxCalls).toBe(1);
    await act(async () => {
      relaxGate.resolve(jsonResponse(makeRun({ id: "run-1", status: "queued" })));
      await Promise.all([r1, r2]);
    });
    expect(harness.getState()?.latestRun?.status).toBe("queued");

    let a1!: Promise<boolean>;
    let a2!: Promise<boolean>;
    act(() => {
      a1 = result.current.decideApproval("apr-1", { decision: "approve" });
      a2 = result.current.decideApproval("apr-1", { decision: "deny" });
    });
    expect(approvalCalls).toBe(1);
    expect(result.current.approvalPendingId).toBe("apr-1");
    await act(async () => {
      approvalGate.resolve(
        jsonResponse({ approval: makeApproval({ id: "apr-1", status: "approved" }) }),
      );
      expect(await a1).toBe(true);
      expect(await a2).toBe(false);
    });
    expect(result.current.approvalPendingId).toBeNull();

    let d1!: Promise<boolean>;
    let d2!: Promise<boolean>;
    act(() => {
      d1 = result.current.deleteArtifact("art-1");
      d2 = result.current.deleteArtifact("art-1");
    });
    expect(artifactCalls).toBe(1);
    await act(async () => {
      artifactGate.resolve(emptyResponse());
      expect(await d1).toBe(true);
      expect(await d2).toBe(false);
    });
    expect(harness.getState()?.artifacts?.map((a) => a.id)).toEqual(["art-2"]);
  });

  it("ignores late run, approval, and artifact settlements after unmount", async () => {
    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    const runGate = deferred<Response>();
    const approvalGate = deferred<Response>();
    const artifactGate = deferred<Response>();

    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL) => {
        const url = String(input);
        if (url.endsWith("/cancel")) return runGate.promise;
        if (url.endsWith("/decision")) return approvalGate.promise;
        if (url.includes("/api/artifacts/")) return artifactGate.promise;
        return jsonResponse({ error: { message: "not found" } }, 404);
      }),
    );

    const harness = createStateHarness(
      makeState({
        activeRun: makeRun({ id: "run-1" }),
        approvals: [makeApproval({ id: "apr-1" })],
        artifacts: [makeArtifact({ id: "art-1" })],
      }),
    );
    const { result, unmount } = renderHook(() =>
      useThreadChatActions({
        threadId: "main",
        state: harness.getState(),
        setState: harness.setState,
        setError: harness.setError,
      }),
    );

    let pRun!: Promise<void>;
    let pApp!: Promise<boolean>;
    let pArt!: Promise<boolean>;
    act(() => {
      pRun = result.current.cancelActiveRun();
      pApp = result.current.decideApproval("apr-1", { decision: "approve" });
      pArt = result.current.deleteArtifact("art-1");
    });
    harness.setState.mockClear();
    harness.setError.mockClear();
    unmount();

    await act(async () => {
      runGate.resolve(jsonResponse(makeRun({ id: "run-1", status: "cancelled" })));
      approvalGate.reject(new Error("aborted"));
      artifactGate.resolve(emptyResponse());
      await Promise.all([pRun, pApp, pArt]);
    });

    expect(harness.setState).not.toHaveBeenCalled();
    expect(harness.setError).not.toHaveBeenCalled();
    expect(errorSpy).not.toHaveBeenCalled();
  });

  it("ignores late Thread A run/approval/artifact settlements after switching to Thread B", async () => {
    const runGate = deferred<Response>();
    const approvalGate = deferred<Response>();
    const artifactGate = deferred<Response>();

    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = String(input);
        const method = init?.method ?? "GET";
        if (url === "/api/runs/run-a/pause" && method === "POST") {
          return runGate.promise;
        }
        if (url === "/api/sentinel/approvals/apr-a/decision" && method === "POST") {
          return approvalGate.promise;
        }
        if (url === "/api/artifacts/art-a" && method === "DELETE") {
          return artifactGate.promise;
        }
        return jsonResponse({ error: { message: "unexpected" } }, 404);
      }),
    );

    const stateA = makeState({
      thread: {
        id: "thread-a",
        kind: "side",
        title: "Thread A",
        pinned: false,
        unreadCount: 0,
        lastMessageAt: null,
        createdAt: "2026-12-29T00:00:00.000Z",
        updatedAt: "2026-12-29T00:00:00.000Z",
      },
      activeRun: makeRun({ id: "run-a", threadId: "thread-a", status: "running" }),
      latestRun: makeRun({ id: "run-a", threadId: "thread-a", status: "running" }),
      approvals: [makeApproval({ id: "apr-a", runId: "run-a", threadId: "thread-a" })],
      artifacts: [makeArtifact({ id: "art-a", threadId: "thread-a" })],
    });
    const stateB = makeState({
      thread: {
        id: "thread-b",
        kind: "side",
        title: "Thread B",
        pinned: false,
        unreadCount: 0,
        lastMessageAt: null,
        createdAt: "2026-12-29T00:00:00.000Z",
        updatedAt: "2026-12-29T00:00:00.000Z",
      },
      activeRun: makeRun({ id: "run-b", threadId: "thread-b", status: "running" }),
      latestRun: makeRun({ id: "run-b", threadId: "thread-b", status: "running" }),
      approvals: [],
      artifacts: [makeArtifact({ id: "art-b", threadId: "thread-b" })],
    });

    const harness = createStateHarness(stateA);
    const { result, rerender } = renderHook(
      ({ threadId, state }: { threadId: string; state: MainChatStateResponse }) =>
        useThreadChatActions({
          threadId,
          state,
          setState: harness.setState,
          setError: harness.setError,
        }),
      { initialProps: { threadId: "thread-a", state: stateA } },
    );

    let pRun!: Promise<void>;
    let pApp!: Promise<boolean>;
    let pArt!: Promise<boolean>;
    act(() => {
      pRun = result.current.stopRun("run-a", "pause");
      pApp = result.current.decideApproval("apr-a", { decision: "approve" });
      pArt = result.current.deleteArtifact("art-a");
    });
    expect(result.current.actionPending).toBe("pause");
    expect(result.current.approvalPendingId).toBe("apr-a");

    // Switch to Thread B before Thread A settles
    harness.setState(stateB);
    rerender({ threadId: "thread-b", state: stateB });
    expect(result.current.actionPending).toBeNull();
    expect(result.current.approvalPendingId).toBeNull();
    harness.setState.mockClear();
    harness.setError.mockClear();

    await act(async () => {
      runGate.resolve(
        jsonResponse(makeRun({ id: "run-a", threadId: "thread-a", status: "paused" })),
      );
      approvalGate.resolve(
        jsonResponse({
          approval: makeApproval({
            id: "apr-a",
            runId: "run-a",
            threadId: "thread-a",
            status: "approved",
          }),
        }),
      );
      artifactGate.reject(new Error("thread-a artifact failed"));
      await Promise.all([pRun, pApp, pArt]);
    });

    expect(harness.setState).not.toHaveBeenCalled();
    expect(harness.setError).not.toHaveBeenCalled();
    expect(harness.getState()?.thread.id).toBe("thread-b");
    expect(harness.getState()?.activeRun?.id).toBe("run-b");
    expect(harness.getState()?.approvals).toEqual([]);
  });

  it("scopes sending, commandBusy, and quick-option locks per thread so Thread A never locks Thread B", async () => {
    const sendAGate = deferred<Response>();
    const cmdAGate = deferred<Response>();
    const optAGate = deferred<Response>();

    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL) => {
        const url = String(input);
        if (url === "/api/threads/thread-a/messages") return sendAGate.promise;
        if (url === "/api/threads/thread-a/commands") return cmdAGate.promise;
        if (url === "/api/threads/thread-a/messages/11/option") return optAGate.promise;
        if (url === "/api/threads/thread-b/messages") {
          return jsonResponse({
            message: makeMessage({ id: 20, threadId: "thread-b", content: "Hi B" }),
            run: makeRun({ id: "run-b", threadId: "thread-b", status: "running" }),
          });
        }
        if (url === "/api/threads/thread-b/commands") {
          return jsonResponse({
            messages: [makeMessage({ id: 21, threadId: "thread-b", content: "cmd ok" })],
          });
        }
        if (url === "/api/threads/thread-b/messages/22/option") {
          return jsonResponse({
            selected: false,
            message: makeMessage({
              id: 22,
              threadId: "thread-b",
              options: ["Yes", "No"],
              selectedOption: "Yes",
            }),
          });
        }
        return jsonResponse({ error: { message: "unexpected" } }, 404);
      }),
    );

    const stateA = makeState({
      thread: {
        id: "thread-a",
        kind: "side",
        title: "A",
        pinned: false,
        unreadCount: 0,
        lastMessageAt: null,
        createdAt: "2026-12-29T00:00:00.000Z",
        updatedAt: "2026-12-29T00:00:00.000Z",
      },
      messages: [makeMessage({ id: 11, threadId: "thread-a", options: ["A1", "A2"] })],
    });
    const stateB = makeState({
      thread: {
        id: "thread-b",
        kind: "side",
        title: "B",
        pinned: false,
        unreadCount: 0,
        lastMessageAt: null,
        createdAt: "2026-12-29T00:00:00.000Z",
        updatedAt: "2026-12-29T00:00:00.000Z",
      },
      messages: [makeMessage({ id: 22, threadId: "thread-b", options: ["Yes", "No"] })],
    });

    const harness = createStateHarness(stateA);
    const { result, rerender } = renderHook(
      ({ threadId, state }: { threadId: string; state: MainChatStateResponse }) =>
        useThreadMessageActions({
          threadId,
          state,
          setState: harness.setState,
          setError: harness.setError,
        }),
      { initialProps: { threadId: "thread-a", state: stateA } },
    );

    let pSendA!: Promise<boolean>;
    let pCmdA!: Promise<boolean>;
    let pOptA!: Promise<boolean>;
    act(() => {
      pSendA = result.current.sendMessage("Msg A");
      pCmdA = result.current.sendThreadCommand("status");
      pOptA = result.current.answerQuickOption(11, "A1");
    });
    expect(result.current.sending).toBe(true);
    expect(result.current.commandBusy).toBe(true);

    // Switch to Thread B: sending/commandBusy/option locks must NOT bleed from Thread A
    harness.setState(stateB);
    rerender({ threadId: "thread-b", state: stateB });
    expect(result.current.sending).toBe(false);
    expect(result.current.commandBusy).toBe(false);

    let okMsgB = false;
    let okCmdB = false;
    let okOptB = false;
    await act(async () => {
      okMsgB = await result.current.sendMessage("Hi B");
      okCmdB = await result.current.sendThreadCommand("status");
      okOptB = await result.current.answerQuickOption(22, "Yes");
    });
    expect(okMsgB).toBe(true);
    expect(okCmdB).toBe(true);
    expect(okOptB).toBe(false); // selected: false after persisting choice

    await act(async () => {
      sendAGate.resolve(
        jsonResponse({
          message: makeMessage({ id: 12, threadId: "thread-a", content: "Msg A" }),
          run: makeRun({ id: "run-a", threadId: "thread-a", status: "running" }),
        }),
      );
      cmdAGate.resolve(jsonResponse({ messages: [] }));
      optAGate.resolve(
        jsonResponse({
          selected: false,
          message: makeMessage({ id: 11, threadId: "thread-a", selectedOption: "A1" }),
        }),
      );
      await Promise.all([pSendA, pCmdA, pOptA]);
    });
    expect(result.current.sending).toBe(false);
    expect(result.current.commandBusy).toBe(false);
    expect(harness.getState()?.messages.some((m) => m.threadId === "thread-a")).toBe(false);
  });
});
