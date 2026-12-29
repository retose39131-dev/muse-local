import { createElement, type ReactNode } from "react";
import { act, renderHook, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type {
  FeedPostDto,
  FeedPostProvenanceDto,
  GoalDto,
  IdeaDto,
  RoutineDto,
} from "@muse/shared";
import { useFeed } from "../src/hooks/use-feed";
import { emptyGoalForm, useGoals } from "../src/hooks/use-goals";
import { useIdeas } from "../src/hooks/use-ideas";
import { LocaleProvider } from "../src/lib/i18n";

const sockets: FakeWebSocket[] = [];

class FakeWebSocket {
  url: string;
  onopen: ((ev: Event) => void) | null = null;
  onmessage: ((ev: MessageEvent) => void) | null = null;
  onerror: ((ev: Event) => void) | null = null;
  onclose: ((ev: CloseEvent) => void) | null = null;
  close = vi.fn();

  constructor(url: string) {
    this.url = url;
    sockets.push(this);
  }

  emit(payload: unknown) {
    this.onmessage?.(
      new MessageEvent("message", { data: JSON.stringify(payload) }),
    );
  }
}

function wrapper({ children }: { children: ReactNode }) {
  return createElement(LocaleProvider, null, children);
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

function makeFeedPost(
  id: string,
  overrides: Partial<FeedPostDto> = {},
): FeedPostDto {
  return {
    id,
    title: `Post ${id}`,
    content: `Content ${id}`,
    summary: `Summary ${id}`,
    url: null,
    source: "Digest",
    category: "AI",
    tags: [],
    threadId: null,
    runId: null,
    liked: false,
    createdAt: "2026-12-29T00:00:00.000Z",
    ...overrides,
  };
}

function makeProvenance(postId: string): FeedPostProvenanceDto {
  return {
    postId,
    title: `Post ${postId}`,
    source: `source-for-${postId}`,
    category: "AI",
    tags: ["digest"],
    threadId: null,
    threadTitle: null,
    runId: null,
    runTitle: null,
    runStatus: null,
    routineId: null,
    routineName: null,
    goalId: null,
    goalTitle: null,
    explanation: `guidance-for-${postId}`,
    createdAt: "2026-12-29T00:00:00.000Z",
  };
}

describe("Ticket 02 v19 useFeed concurrency and StrictMode hardening", () => {
  beforeEach(() => {
    sockets.length = 0;
    window.localStorage.setItem("muse.locale", "en");
    vi.stubGlobal("WebSocket", FakeWebSocket);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
    window.localStorage.clear();
  });

  it("ignores stale StrictMode initial load resolve and reject after remount load succeeds", async () => {
    const firstPosts = deferred<Response>();
    const firstSettings = deferred<Response>();
    const secondPosts = deferred<Response>();
    const secondSettings = deferred<Response>();
    let postsCall = 0;
    let settingsCall = 0;

    vi.stubGlobal(
      "fetch",
      vi.fn((input: RequestInfo | URL) => {
        const url = String(input);
        if (url.startsWith("/api/feed?limit=")) {
          postsCall += 1;
          return postsCall === 1 ? firstPosts.promise : secondPosts.promise;
        }
        if (url === "/api/feed/settings") {
          settingsCall += 1;
          return settingsCall === 1
            ? firstSettings.promise
            : secondSettings.promise;
        }
        return Promise.resolve(jsonResponse({}));
      }),
    );

    const { result } = renderHook(() => useFeed(), {
      wrapper,
      reactStrictMode: true,
    });
    await waitFor(() => expect(postsCall).toBeGreaterThanOrEqual(2));

    await act(async () => {
      secondPosts.resolve(jsonResponse({ posts: [makeFeedPost("p-fresh")] }));
      secondSettings.resolve(
        jsonResponse({ settings: { guidance: "Fresh guidance", updatedAt: null } }),
      );
    });
    await waitFor(() => expect(result.current.loading).toBe(false));
    expect(result.current.posts.map((p) => p.id)).toEqual(["p-fresh"]);
    expect(result.current.prompt).toBe("Fresh guidance");

    await act(async () => {
      firstPosts.resolve(jsonResponse({ posts: [makeFeedPost("p-stale")] }));
      firstSettings.resolve(
        jsonResponse({ settings: { guidance: "Stale guidance", updatedAt: null } }),
      );
      await Promise.resolve();
    });

    expect(result.current.posts.map((p) => p.id)).toEqual(["p-fresh"]);
    expect(result.current.prompt).toBe("Fresh guidance");
    expect(result.current.error).toBeNull();

    // Verify stale reject path under StrictMode does not overwrite error.
    const rFirstPosts = deferred<Response>();
    const rFirstSettings = deferred<Response>();
    const rSecondPosts = deferred<Response>();
    const rSecondSettings = deferred<Response>();
    let rPostsCall = 0;
    let rSettingsCall = 0;

    vi.stubGlobal(
      "fetch",
      vi.fn((input: RequestInfo | URL) => {
        const url = String(input);
        if (url.startsWith("/api/feed?limit=")) {
          rPostsCall += 1;
          return rPostsCall === 1 ? rFirstPosts.promise : rSecondPosts.promise;
        }
        if (url === "/api/feed/settings") {
          rSettingsCall += 1;
          return rSettingsCall === 1
            ? rFirstSettings.promise
            : rSecondSettings.promise;
        }
        return Promise.resolve(jsonResponse({}));
      }),
    );

    const second = renderHook(() => useFeed(), {
      wrapper,
      reactStrictMode: true,
    });
    await waitFor(() => expect(rPostsCall).toBeGreaterThanOrEqual(2));

    await act(async () => {
      rSecondPosts.resolve(jsonResponse({ posts: [makeFeedPost("p-ok")] }));
      rSecondSettings.resolve(
        jsonResponse({ settings: { guidance: "OK guidance", updatedAt: null } }),
      );
    });
    await waitFor(() => expect(second.result.current.loading).toBe(false));

    await act(async () => {
      rFirstPosts.reject(new Error("stale failure"));
      rFirstSettings.resolve(
        jsonResponse({ settings: { guidance: "Stale guidance", updatedAt: null } }),
      );
      await Promise.resolve();
    });
    expect(second.result.current.error).toBeNull();
    expect(second.result.current.posts.map((p) => p.id)).toEqual(["p-ok"]);
  });

  it("ignores out-of-order realtime loadPosts responses and rejects", async () => {
    const rtFirst = deferred<Response>();
    const rtSecond = deferred<Response>();
    let postsCall = 0;

    vi.stubGlobal(
      "fetch",
      vi.fn((input: RequestInfo | URL) => {
        const url = String(input);
        if (url.startsWith("/api/feed?limit=")) {
          postsCall += 1;
          if (postsCall === 1) {
            return Promise.resolve(jsonResponse({ posts: [makeFeedPost("p-0")] }));
          }
          if (postsCall === 2) return rtFirst.promise;
          return rtSecond.promise;
        }
        if (url === "/api/feed/settings") {
          return Promise.resolve(
            jsonResponse({ settings: { guidance: "Guide", updatedAt: null } }),
          );
        }
        return Promise.resolve(jsonResponse({}));
      }),
    );

    const { result } = renderHook(() => useFeed(), { wrapper });
    await waitFor(() => expect(result.current.loading).toBe(false));
    const ws = sockets[sockets.length - 1]!;

    act(() => {
      ws.emit({ type: "feed.updated" });
      ws.emit({ type: "feed.updated" });
    });
    expect(postsCall).toBe(3);

    await act(async () => {
      rtSecond.resolve(jsonResponse({ posts: [makeFeedPost("p-newest")] }));
    });
    await waitFor(() =>
      expect(result.current.posts.map((p) => p.id)).toEqual(["p-newest"]),
    );

    await act(async () => {
      rtFirst.resolve(jsonResponse({ posts: [makeFeedPost("p-older")] }));
      await Promise.resolve();
    });
    expect(result.current.posts.map((p) => p.id)).toEqual(["p-newest"]);
    expect(result.current.error).toBeNull();
  });

  it("supersedes slow initial load when realtime loadPosts finishes, settling loading to false", async () => {
    const initialPosts = deferred<Response>();
    const initialSettings = deferred<Response>();
    const rtPosts = deferred<Response>();
    let postsCall = 0;

    vi.stubGlobal(
      "fetch",
      vi.fn((input: RequestInfo | URL) => {
        const url = String(input);
        if (url.startsWith("/api/feed?limit=")) {
          postsCall += 1;
          return postsCall === 1 ? initialPosts.promise : rtPosts.promise;
        }
        if (url === "/api/feed/settings") {
          return initialSettings.promise;
        }
        return Promise.resolve(jsonResponse({}));
      }),
    );

    const { result } = renderHook(() => useFeed(), { wrapper });
    const ws = sockets[sockets.length - 1]!;
    act(() => {
      ws.emit({ type: "feed.updated" });
    });

    await act(async () => {
      rtPosts.resolve(jsonResponse({ posts: [makeFeedPost("p-rt")] }));
    });
    await waitFor(() => expect(result.current.loading).toBe(false));
    expect(result.current.posts.map((p) => p.id)).toEqual(["p-rt"]);

    await act(async () => {
      initialPosts.resolve(jsonResponse({ posts: [makeFeedPost("p-init")] }));
      initialSettings.resolve(
        jsonResponse({ settings: { guidance: "Loaded guide", updatedAt: null } }),
      );
      await Promise.resolve();
    });
    expect(result.current.posts.map((p) => p.id)).toEqual(["p-rt"]);
    expect(result.current.prompt).toBe("Loaded guide");
  });

  it("prevents stale load or loadPosts from reverting toggleLike, deletePost, or savePrompt", async () => {
    const post = makeFeedPost("p-1", { liked: false });
    const stalePosts = deferred<Response>();
    const staleSettings = deferred<Response>();

    vi.stubGlobal(
      "fetch",
      vi.fn((input: RequestInfo | URL, init: RequestInit = {}) => {
        const url = String(input);
        const method = init.method ?? "GET";
        if (url.startsWith("/api/feed?limit=")) {
          return stalePosts.promise;
        }
        if (url === "/api/feed/settings" && method === "GET") {
          return staleSettings.promise;
        }
        if (url === "/api/feed/settings" && method === "PUT") {
          const body = JSON.parse(String(init.body)) as { guidance: string };
          return Promise.resolve(
            jsonResponse({ settings: { guidance: body.guidance, updatedAt: null } }),
          );
        }
        if (url === "/api/feed/p-1/like" && method === "PATCH") {
          return Promise.resolve(
            jsonResponse({ post: { ...post, liked: true } }),
          );
        }
        if (url === "/api/feed/p-1" && method === "DELETE") {
          return Promise.resolve(new Response(null, { status: 204 }));
        }
        return Promise.resolve(jsonResponse({}));
      }),
    );

    const { result } = renderHook(() => useFeed(), { wrapper });
    act(() => {
      result.current.setPromptDraft("Saved guidance");
    });
    await act(async () => {
      await result.current.savePrompt();
      await result.current.toggleLike(post);
      await result.current.deletePost(post);
    });

    await act(async () => {
      stalePosts.resolve(jsonResponse({ posts: [post] }));
      staleSettings.resolve(
        jsonResponse({ settings: { guidance: "Old guidance", updatedAt: null } }),
      );
      await Promise.resolve();
    });

    expect(result.current.posts).toEqual([]);
    expect(result.current.prompt).toBe("Saved guidance");
    expect(result.current.promptDraft).toBe("Saved guidance");
    expect(result.current.loading).toBe(false);
  });

  it("prevents stale provenance responses from overwriting newer why dialogs, closeWhy, or deletes", async () => {
    const postA = makeFeedPost("post-a");
    const postB = makeFeedPost("post-b");
    const provA1 = deferred<Response>();
    const provB = deferred<Response>();
    const provA2 = deferred<Response>();
    let aCalls = 0;

    vi.stubGlobal(
      "fetch",
      vi.fn((input: RequestInfo | URL, init: RequestInit = {}) => {
        const url = String(input);
        const method = init.method ?? "GET";
        if (url.startsWith("/api/feed?limit=")) {
          return Promise.resolve(jsonResponse({ posts: [postA, postB] }));
        }
        if (url === "/api/feed/settings") {
          return Promise.resolve(
            jsonResponse({ settings: { guidance: "Guide", updatedAt: null } }),
          );
        }
        if (url === "/api/feed/post-a/provenance") {
          aCalls += 1;
          return aCalls === 1 ? provA1.promise : provA2.promise;
        }
        if (url === "/api/feed/post-b/provenance") {
          return provB.promise;
        }
        if (url === "/api/feed/post-b" && method === "DELETE") {
          return Promise.resolve(new Response(null, { status: 204 }));
        }
        return Promise.resolve(jsonResponse({}));
      }),
    );

    const { result } = renderHook(() => useFeed(), { wrapper });
    await waitFor(() => expect(result.current.loading).toBe(false));

    // openWhy(A) slow -> openWhy(B) fast -> late A resolve ignored.
    act(() => {
      void result.current.openWhy(postA);
      void result.current.openWhy(postB);
    });
    await act(async () => {
      provB.resolve(jsonResponse({ provenance: makeProvenance("post-b") }));
    });
    expect(result.current.why?.post.id).toBe("post-b");
    expect(result.current.why?.loading).toBe(false);

    await act(async () => {
      provA1.resolve(jsonResponse({ provenance: makeProvenance("post-a") }));
      await Promise.resolve();
    });
    expect(result.current.why?.post.id).toBe("post-b");
    expect(result.current.why?.error).toBeNull();

    // openWhy(A) slow -> closeWhy() -> openWhy(A) fast -> late first A rejected ignored.
    const provA3 = deferred<Response>();
    let aRound = 0;
    vi.stubGlobal(
      "fetch",
      vi.fn((input: RequestInfo | URL, init: RequestInit = {}) => {
        const url = String(input);
        const method = init.method ?? "GET";
        if (url.startsWith("/api/feed?limit=")) {
          return Promise.resolve(jsonResponse({ posts: [postA, postB] }));
        }
        if (url === "/api/feed/settings") {
          return Promise.resolve(
            jsonResponse({ settings: { guidance: "Guide", updatedAt: null } }),
          );
        }
        if (url === "/api/feed/post-a/provenance") {
          aRound += 1;
          return aRound === 1 ? provA2.promise : provA3.promise;
        }
        if (url === "/api/feed/post-a" && method === "DELETE") {
          return Promise.resolve(new Response(null, { status: 204 }));
        }
        return Promise.resolve(jsonResponse({}));
      }),
    );

    act(() => {
      void result.current.openWhy(postA);
    });
    act(() => {
      result.current.closeWhy();
    });
    await act(async () => {
      provA2.resolve(jsonResponse({ provenance: makeProvenance("post-a") }));
      await Promise.resolve();
    });
    expect(result.current.why).toBeNull();

    // Same post reopened: old request settling later cannot overwrite new loading/data.
    const slowSame = deferred<Response>();
    const fastSame = deferred<Response>();
    let sameCall = 0;
    vi.stubGlobal(
      "fetch",
      vi.fn((input: RequestInfo | URL, init: RequestInit = {}) => {
        const url = String(input);
        const method = init.method ?? "GET";
        if (url.startsWith("/api/feed?limit=")) {
          return Promise.resolve(jsonResponse({ posts: [postA] }));
        }
        if (url === "/api/feed/settings") {
          return Promise.resolve(
            jsonResponse({ settings: { guidance: "Guide", updatedAt: null } }),
          );
        }
        if (url === "/api/feed/post-a/provenance") {
          sameCall += 1;
          return sameCall === 1 ? slowSame.promise : fastSame.promise;
        }
        if (url === "/api/feed/post-a" && method === "DELETE") {
          return Promise.resolve(new Response(null, { status: 204 }));
        }
        return Promise.resolve(jsonResponse({}));
      }),
    );

    act(() => {
      void result.current.openWhy(postA);
    });
    act(() => {
      result.current.closeWhy();
      void result.current.openWhy(postA);
    });
    await act(async () => {
      fastSame.resolve(jsonResponse({ provenance: makeProvenance("post-a") }));
    });
    await act(async () => {
      slowSame.reject(new Error("late old error"));
      await Promise.resolve();
    });
    expect(result.current.why?.post.id).toBe("post-a");
    expect(result.current.why?.error).toBeNull();
    expect(result.current.why?.loading).toBe(false);

    // Realtime feed.deleted invalidates pending why response.
    const deletedProv = deferred<Response>();
    vi.stubGlobal(
      "fetch",
      vi.fn((input: RequestInfo | URL) => {
        const url = String(input);
        if (url.startsWith("/api/feed?limit=")) {
          return Promise.resolve(jsonResponse({ posts: [] }));
        }
        if (url === "/api/feed/settings") {
          return Promise.resolve(
            jsonResponse({ settings: { guidance: "Guide", updatedAt: null } }),
          );
        }
        if (url === "/api/feed/post-a/provenance") {
          return deletedProv.promise;
        }
        return Promise.resolve(jsonResponse({}));
      }),
    );

    act(() => {
      void result.current.openWhy(postA);
    });
    const ws = sockets[sockets.length - 1]!;
    act(() => {
      ws.emit({ type: "feed.deleted", postId: "post-a" });
    });
    expect(result.current.why).toBeNull();
    await act(async () => {
      deletedProv.resolve(jsonResponse({ provenance: makeProvenance("post-a") }));
      await Promise.resolve();
    });
    expect(result.current.why).toBeNull();
  });

  it("deduplicates same-tick savePrompt and per-post mutations while allowing distinct posts concurrently", async () => {
    const postA = makeFeedPost("p-a", { liked: false });
    const postB = makeFeedPost("p-b", { liked: false });
    const promptDeferred = deferred<Response>();
    const likeADeferred = deferred<Response>();
    const likeBDeferred = deferred<Response>();
    let putCalls = 0;
    let likeACalls = 0;
    let likeBCalls = 0;
    let deleteACalls = 0;
    let failNextPrompt = false;

    vi.stubGlobal(
      "fetch",
      vi.fn((input: RequestInfo | URL, init: RequestInit = {}) => {
        const url = String(input);
        const method = init.method ?? "GET";
        if (url.startsWith("/api/feed?limit=")) {
          return Promise.resolve(jsonResponse({ posts: [postA, postB] }));
        }
        if (url === "/api/feed/settings" && method === "GET") {
          return Promise.resolve(
            jsonResponse({ settings: { guidance: "Guide", updatedAt: null } }),
          );
        }
        if (url === "/api/feed/settings" && method === "PUT") {
          putCalls += 1;
          if (putCalls === 1) return promptDeferred.promise;
          if (failNextPrompt) {
            return Promise.resolve(jsonResponse({ error: "boom" }, 500));
          }
          return Promise.resolve(
            jsonResponse({ settings: { guidance: "Retry OK", updatedAt: null } }),
          );
        }
        if (url === "/api/feed/p-a/like" && method === "PATCH") {
          likeACalls += 1;
          return likeADeferred.promise;
        }
        if (url === "/api/feed/p-b/like" && method === "PATCH") {
          likeBCalls += 1;
          return likeBDeferred.promise;
        }
        if (url === "/api/feed/p-a" && method === "DELETE") {
          deleteACalls += 1;
          return Promise.resolve(new Response(null, { status: 204 }));
        }
        return Promise.resolve(jsonResponse({}));
      }),
    );

    const { result } = renderHook(() => useFeed(), { wrapper });
    await waitFor(() => expect(result.current.loading).toBe(false));

    act(() => {
      void result.current.savePrompt();
      void result.current.savePrompt();
      void result.current.toggleLike(postA);
      void result.current.toggleLike(postA);
      void result.current.deletePost(postA);
      void result.current.toggleLike(postB);
    });

    expect(putCalls).toBe(1);
    expect(likeACalls).toBe(1);
    expect(deleteACalls).toBe(0);
    expect(likeBCalls).toBe(1);

    await act(async () => {
      promptDeferred.resolve(
        jsonResponse({ settings: { guidance: "Saved 1", updatedAt: null } }),
      );
      likeADeferred.reject(new Error("like failed"));
      likeBDeferred.resolve(jsonResponse({ post: { ...postB, liked: true } }));
    });
    await waitFor(() => expect(result.current.savingPrompt).toBe(false));

    // Failure unlocks savePrompt and postA so retries succeed.
    failNextPrompt = true;
    await act(async () => {
      await result.current.savePrompt();
    });
    expect(putCalls).toBe(2);
    failNextPrompt = false;
    await act(async () => {
      await result.current.savePrompt();
    });
    expect(putCalls).toBe(3);
    expect(result.current.prompt).toBe("Retry OK");

    await act(async () => {
      await result.current.deletePost(postA);
    });
    expect(deleteACalls).toBe(1);
  });

  it("suppresses state updates after unmount while requests are pending", async () => {
    const post = makeFeedPost("p-unmount");
    const pendingPosts = deferred<Response>();
    const pendingSettings = deferred<Response>();
    const pendingProv = deferred<Response>();
    const pendingSave = deferred<Response>();
    const pendingLike = deferred<Response>();
    const pendingDelete = deferred<Response>();

    vi.stubGlobal(
      "fetch",
      vi.fn((input: RequestInfo | URL, init: RequestInit = {}) => {
        const url = String(input);
        const method = init.method ?? "GET";
        if (url.startsWith("/api/feed?limit=")) return pendingPosts.promise;
        if (url === "/api/feed/settings" && method === "GET") {
          return pendingSettings.promise;
        }
        if (url === "/api/feed/settings" && method === "PUT") {
          return pendingSave.promise;
        }
        if (url === "/api/feed/p-unmount/provenance") return pendingProv.promise;
        if (url === "/api/feed/p-unmount/like") return pendingLike.promise;
        if (url === "/api/feed/p-unmount" && method === "DELETE") {
          return pendingDelete.promise;
        }
        return Promise.resolve(jsonResponse({}));
      }),
    );

    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    const { result, unmount } = renderHook(() => useFeed(), { wrapper });

    act(() => {
      void result.current.openWhy(post);
      void result.current.savePrompt();
      void result.current.toggleLike(post);
      void result.current.deletePost(post);
    });

    unmount();

    await act(async () => {
      pendingPosts.resolve(jsonResponse({ posts: [post] }));
      pendingSettings.resolve(
        jsonResponse({ settings: { guidance: "Late", updatedAt: null } }),
      );
      pendingProv.resolve(jsonResponse({ provenance: makeProvenance(post.id) }));
      pendingSave.resolve(
        jsonResponse({ settings: { guidance: "Late save", updatedAt: null } }),
      );
      pendingLike.resolve(jsonResponse({ post: { ...post, liked: true } }));
      pendingDelete.resolve(new Response(null, { status: 204 }));
      await Promise.resolve();
    });

    expect(errorSpy).not.toHaveBeenCalled();
  });
});

function makeGoal(id: string, overrides: Partial<GoalDto> = {}): GoalDto {
  return {
    id,
    title: `Goal ${id}`,
    description: null,
    kind: "goal",
    category: "health",
    status: "active",
    checkInCron: null,
    routineId: null,
    createdAt: "2026-12-29T00:00:00.000Z",
    updatedAt: "2026-12-29T00:00:00.000Z",
    ...overrides,
  };
}

function makeRoutine(id: string): RoutineDto {
  return {
    id,
    name: `Routine ${id}`,
    scheduleType: "cron",
    cronExpression: "0 9 * * *",
    runAt: null,
    timezone: "Asia/Shanghai",
    instruction: "Check in",
    threadId: "main",
    enabled: true,
    consecutiveFailures: 0,
    failureThreshold: 3,
    pausedReason: null,
    lastRunId: null,
    lastRunAt: null,
    lastStatus: null,
    lastError: null,
    nextRunAt: null,
    completedAt: null,
    createdAt: "2026-12-29T00:00:00.000Z",
    updatedAt: "2026-12-29T00:00:00.000Z",
  };
}

describe("Ticket 02 v19 useGoals concurrency and StrictMode hardening", () => {
  beforeEach(() => {
    sockets.length = 0;
    window.localStorage.setItem("muse.locale", "en");
    vi.stubGlobal("WebSocket", FakeWebSocket);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
    window.localStorage.clear();
  });

  it("ignores stale StrictMode and overlapping realtime Promise.all loads (resolve and reject)", async () => {
    const gFirst = deferred<Response>();
    const rFirst = deferred<Response>();
    const gSecond = deferred<Response>();
    const rSecond = deferred<Response>();
    let goalsCall = 0;
    let routinesCall = 0;

    vi.stubGlobal(
      "fetch",
      vi.fn((input: RequestInfo | URL) => {
        const url = String(input);
        if (url === "/api/goals") {
          goalsCall += 1;
          return goalsCall === 1 ? gFirst.promise : gSecond.promise;
        }
        if (url === "/api/routines") {
          routinesCall += 1;
          return routinesCall === 1 ? rFirst.promise : rSecond.promise;
        }
        return Promise.resolve(jsonResponse({}));
      }),
    );

    const { result } = renderHook(() => useGoals(), {
      wrapper,
      reactStrictMode: true,
    });
    await waitFor(() => expect(goalsCall).toBeGreaterThanOrEqual(2));

    await act(async () => {
      gSecond.resolve(jsonResponse({ goals: [makeGoal("g-fresh")] }));
      rSecond.resolve(jsonResponse({ routines: [makeRoutine("r-fresh")] }));
    });
    await waitFor(() => expect(result.current.loading).toBe(false));
    expect(result.current.goals.map((g) => g.id)).toEqual(["g-fresh"]);
    expect(result.current.routines.map((r) => r.id)).toEqual(["r-fresh"]);

    await act(async () => {
      gFirst.resolve(jsonResponse({ goals: [makeGoal("g-stale")] }));
      rFirst.resolve(jsonResponse({ routines: [makeRoutine("r-stale")] }));
      await Promise.resolve();
    });
    expect(result.current.goals.map((g) => g.id)).toEqual(["g-fresh"]);
    expect(result.current.routines.map((r) => r.id)).toEqual(["r-fresh"]);

    // Overlapping realtime loads where slower #1 rejects after #2 resolves.
    const rtGoals1 = deferred<Response>();
    const rtRoutines1 = deferred<Response>();
    const rtGoals2 = deferred<Response>();
    const rtRoutines2 = deferred<Response>();
    let rtCall = 0;
    vi.stubGlobal(
      "fetch",
      vi.fn((input: RequestInfo | URL) => {
        const url = String(input);
        if (url === "/api/goals") {
          rtCall += 1;
          return rtCall === 1 ? rtGoals1.promise : rtGoals2.promise;
        }
        if (url === "/api/routines") {
          return rtCall === 1 ? rtRoutines1.promise : rtRoutines2.promise;
        }
        return Promise.resolve(jsonResponse({}));
      }),
    );
    const ws = sockets[sockets.length - 1]!;
    act(() => {
      ws.emit({ type: "goal.updated" });
      ws.emit({ type: "goal.updated" });
    });
    await act(async () => {
      rtGoals2.resolve(jsonResponse({ goals: [makeGoal("g-rt-2")] }));
      rtRoutines2.resolve(jsonResponse({ routines: [] }));
    });
    await waitFor(() =>
      expect(result.current.goals.map((g) => g.id)).toEqual(["g-rt-2"]),
    );
    await act(async () => {
      rtGoals1.reject(new Error("late goal error"));
      rtRoutines1.resolve(jsonResponse({ routines: [] }));
      await Promise.resolve();
    });
    expect(result.current.goals.map((g) => g.id)).toEqual(["g-rt-2"]);
    expect(result.current.notice).toBeNull();
  });

  it("enforces synchronous busyRef locking across submitGoal, toggleStatus, togglePause, handleDelete, and linkRoutine", async () => {
    const goal = makeGoal("g-1");
    let postCalls = 0;
    let patchCalls = 0;
    let deleteCalls = 0;
    let failNextPatch = false;
    const pendingPost = deferred<Response>();
    const pendingPatch1 = deferred<Response>();
    const pendingPatch2 = deferred<Response>();
    const pendingPatchRetry = deferred<Response>();
    const pendingDelete = deferred<Response>();
    const pendingLink = deferred<Response>();
    let patchMode: "status" | "pause" | "link" | "retry" = "status";

    vi.stubGlobal(
      "fetch",
      vi.fn((input: RequestInfo | URL, init: RequestInit = {}) => {
        const url = String(input);
        const method = init.method ?? "GET";
        if (url === "/api/goals" && method === "GET") {
          return Promise.resolve(jsonResponse({ goals: [goal] }));
        }
        if (url === "/api/routines" && method === "GET") {
          return Promise.resolve(jsonResponse({ routines: [] }));
        }
        if (url === "/api/goals" && method === "POST") {
          postCalls += 1;
          return pendingPost.promise;
        }
        if (url === "/api/goals/g-1" && method === "PATCH") {
          patchCalls += 1;
          if (failNextPatch) return Promise.resolve(jsonResponse({ error: "boom" }, 500));
          if (patchMode === "status") return pendingPatch1.promise;
          if (patchMode === "pause") return pendingPatch2.promise;
          if (patchMode === "retry") return pendingPatchRetry.promise;
          return pendingLink.promise;
        }
        if (url === "/api/goals/g-1" && method === "DELETE") {
          deleteCalls += 1;
          return pendingDelete.promise;
        }
        return Promise.resolve(jsonResponse({}));
      }),
    );

    const { result } = renderHook(() => useGoals(), { wrapper });
    await waitFor(() => expect(result.current.loading).toBe(false));

    // Blank title validation must NOT lock busyRef.
    await act(async () => {
      const res = await result.current.submitGoal({
        ...emptyGoalForm(),
        title: "   ",
      });
      expect(res).toBeNull();
    });
    expect(result.current.busyId).toBeNull();

    // Same-tick submitGoal + submitGoal + toggleStatus -> only 1 POST.
    act(() => {
      void result.current.submitGoal({ ...emptyGoalForm(), title: "Valid" });
      void result.current.submitGoal({ ...emptyGoalForm(), title: "Dup" });
      void result.current.toggleStatus(goal);
    });
    expect(postCalls).toBe(1);
    expect(patchCalls).toBe(0);
    await act(async () => {
      pendingPost.resolve(jsonResponse({ goal: makeGoal("g-new", { title: "Valid" }) }));
    });
    await waitFor(() => expect(result.current.busyId).toBeNull());

    // Same-tick toggleStatus + togglePause -> only 1 PATCH.
    patchMode = "status";
    act(() => {
      void result.current.toggleStatus(goal);
      void result.current.togglePause(goal);
    });
    expect(patchCalls).toBe(1);
    await act(async () => {
      pendingPatch1.resolve(jsonResponse({ goal: { ...goal, status: "completed" } }));
    });
    await waitFor(() => expect(result.current.busyId).toBeNull());

    // Same-tick togglePause + handleDelete -> only 1 PATCH.
    patchMode = "pause";
    act(() => {
      void result.current.togglePause(goal);
      void result.current.handleDelete(goal);
    });
    expect(patchCalls).toBe(2);
    expect(deleteCalls).toBe(0);
    await act(async () => {
      pendingPatch2.resolve(jsonResponse({ goal: { ...goal, status: "paused" } }));
    });
    await waitFor(() => expect(result.current.busyId).toBeNull());

    // Same-tick handleDelete + linkRoutine -> only 1 DELETE.
    act(() => {
      void result.current.handleDelete(goal);
      void result.current.linkRoutine(goal);
    });
    expect(deleteCalls).toBe(1);
    expect(patchCalls).toBe(2);
    await act(async () => {
      pendingDelete.resolve(new Response(null, { status: 204 }));
    });
    await waitFor(() => expect(result.current.busyId).toBeNull());

    // Same-tick double linkRoutine -> only 1 PATCH; failure unlocks busyRef.
    patchMode = "link";
    act(() => {
      void result.current.linkRoutine(goal);
      void result.current.linkRoutine(goal);
    });
    expect(patchCalls).toBe(3);
    await act(async () => {
      pendingLink.resolve(jsonResponse({ goal: { ...goal, routineId: "r-1" } }));
    });
    await waitFor(() => expect(result.current.busyId).toBeNull());

    failNextPatch = true;
    await act(async () => {
      await result.current.linkRoutine(goal);
    });
    expect(result.current.busyId).toBeNull();
    failNextPatch = false;
    patchMode = "retry";
    act(() => {
      void result.current.toggleStatus(goal);
    });
    expect(patchCalls).toBe(5);
    await act(async () => {
      pendingPatchRetry.resolve(jsonResponse({ goal: { ...goal, status: "completed" } }));
    });
    await waitFor(() => expect(result.current.busyId).toBeNull());
    expect(result.current.notice).toBeNull();
  });

  it("ignores stale initial load after submitGoal and suppresses post-unmount loads", async () => {
    const staleGoals = deferred<Response>();
    const staleRoutines = deferred<Response>();
    const pendingPost = deferred<Response>();
    let goalsGets = 0;

    vi.stubGlobal(
      "fetch",
      vi.fn((input: RequestInfo | URL, init: RequestInit = {}) => {
        const url = String(input);
        const method = init.method ?? "GET";
        if (url === "/api/goals" && method === "GET") {
          goalsGets += 1;
          return goalsGets === 1
            ? staleGoals.promise
            : Promise.resolve(jsonResponse({ goals: [makeGoal("g-after")] }));
        }
        if (url === "/api/routines" && method === "GET") {
          return staleRoutines.promise;
        }
        if (url === "/api/goals" && method === "POST") {
          return pendingPost.promise;
        }
        return Promise.resolve(jsonResponse({}));
      }),
    );

    const { result, unmount } = renderHook(() => useGoals(), { wrapper });
    act(() => {
      void result.current.submitGoal({ ...emptyGoalForm(), title: "Unmount goal" });
    });
    expect(goalsGets).toBe(1);
    unmount();

    await act(async () => {
      pendingPost.resolve(jsonResponse({ goal: makeGoal("g-after") }));
      staleGoals.resolve(jsonResponse({ goals: [makeGoal("g-stale")] }));
      staleRoutines.resolve(jsonResponse({ routines: [] }));
      await Promise.resolve();
    });
    // Post-unmount reload must NOT fire after submitGoal resolves.
    expect(goalsGets).toBe(1);
  });
});

function makeIdea(id: string, overrides: Partial<IdeaDto> = {}): IdeaDto {
  return {
    id,
    title: `Idea ${id}`,
    description: `Description ${id}`,
    prompt: `Prompt ${id}`,
    category: "productivity",
    status: "active",
    source: "agent",
    createdAt: "2026-12-29T00:00:00.000Z",
    updatedAt: "2026-12-29T00:00:00.000Z",
    ...overrides,
  };
}

describe("Ticket 02 v19 useIdeas concurrency and StrictMode hardening", () => {
  beforeEach(() => {
    sockets.length = 0;
    window.localStorage.setItem("muse.locale", "en");
    vi.stubGlobal("WebSocket", FakeWebSocket);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
    window.localStorage.clear();
  });

  it("ignores stale StrictMode and realtime loadSeqRef responses and prevents mutation resurrection", async () => {
    const first = deferred<Response>();
    const second = deferred<Response>();
    let getCalls = 0;

    vi.stubGlobal(
      "fetch",
      vi.fn((input: RequestInfo | URL, init: RequestInit = {}) => {
        const url = String(input);
        const method = init.method ?? "GET";
        if (url === "/api/ideas" && method === "GET") {
          getCalls += 1;
          return getCalls === 1 ? first.promise : second.promise;
        }
        if (url === "/api/ideas/i-fresh" && method === "PATCH") {
          return Promise.resolve(jsonResponse({ idea: makeIdea("i-fresh") }));
        }
        return Promise.resolve(jsonResponse({}));
      }),
    );

    const { result } = renderHook(() => useIdeas(), {
      wrapper,
      reactStrictMode: true,
    });
    await waitFor(() => expect(getCalls).toBeGreaterThanOrEqual(2));

    await act(async () => {
      second.resolve(jsonResponse({ ideas: [makeIdea("i-fresh")] }));
    });
    await waitFor(() => expect(result.current.loading).toBe(false));
    expect(result.current.ideas.map((i) => i.id)).toEqual(["i-fresh"]);

    await act(async () => {
      first.reject(new Error("stale idea failure"));
      await Promise.resolve();
    });
    expect(result.current.ideas.map((i) => i.id)).toEqual(["i-fresh"]);
    expect(result.current.error).toBeNull();

    // Overlapping realtime load superseded by startIdea must not resurrect started idea.
    const rtSlow = deferred<Response>();
    const rtFast = deferred<Response>();
    let rtCalls = 0;
    vi.stubGlobal(
      "fetch",
      vi.fn((input: RequestInfo | URL, init: RequestInit = {}) => {
        const url = String(input);
        const method = init.method ?? "GET";
        if (url === "/api/ideas" && method === "GET") {
          rtCalls += 1;
          return rtCalls === 1 ? rtSlow.promise : rtFast.promise;
        }
        if (url === "/api/ideas/i-rt" && method === "PATCH") {
          return Promise.resolve(jsonResponse({ idea: makeIdea("i-rt") }));
        }
        return Promise.resolve(jsonResponse({}));
      }),
    );
    const ws = sockets[sockets.length - 1]!;
    act(() => {
      ws.emit({ type: "idea.updated" });
      ws.emit({ type: "idea.updated" });
    });
    await act(async () => {
      rtFast.resolve(jsonResponse({ ideas: [makeIdea("i-rt")] }));
    });
    await waitFor(() =>
      expect(result.current.ideas.map((i) => i.id)).toEqual(["i-rt"]),
    );

    await act(async () => {
      await result.current.startIdea(makeIdea("i-rt"));
    });
    expect(result.current.ideas).toEqual([]);

    await act(async () => {
      rtSlow.resolve(jsonResponse({ ideas: [makeIdea("i-rt")] }));
      await Promise.resolve();
    });
    expect(result.current.ideas).toEqual([]);
  });

  it("enforces synchronous busyRef and independent generatingRef locks and unlocks on failure", async () => {
    const idea1 = makeIdea("i-1");
    const idea2 = makeIdea("i-2");
    const pendingPatch1 = deferred<Response>();
    const pendingPatch2 = deferred<Response>();
    const pendingPatchRetry = deferred<Response>();
    const pendingGen = deferred<Response>();
    const pendingGenRetry = deferred<Response>();
    let patchCalls = 0;
    let genCalls = 0;
    let failNextPatch = false;
    let failNextGen = false;

    vi.stubGlobal(
      "fetch",
      vi.fn((input: RequestInfo | URL, init: RequestInit = {}) => {
        const url = String(input);
        const method = init.method ?? "GET";
        if (url === "/api/ideas" && method === "GET") {
          return Promise.resolve(jsonResponse({ ideas: [idea1, idea2] }));
        }
        if (url.startsWith("/api/ideas/") && method === "PATCH") {
          patchCalls += 1;
          if (failNextPatch) return Promise.resolve(jsonResponse({ error: "fail" }, 500));
          if (patchCalls === 1) return pendingPatch1.promise;
          if (patchCalls === 2) return pendingPatch2.promise;
          return pendingPatchRetry.promise;
        }
        if (url === "/api/ideas/generate" && method === "POST") {
          genCalls += 1;
          if (failNextGen) return Promise.resolve(jsonResponse({ error: "gen fail" }, 500));
          return genCalls === 1 ? pendingGen.promise : pendingGenRetry.promise;
        }
        return Promise.resolve(jsonResponse({}));
      }),
    );

    const { result } = renderHook(() => useIdeas(), { wrapper });
    await waitFor(() => expect(result.current.loading).toBe(false));

    // Same-tick double startIdea + dismissIdea -> only 1 PATCH; duplicate returns null.
    let secondStart: Promise<string | null> | undefined;
    act(() => {
      void result.current.startIdea(idea1);
      secondStart = result.current.startIdea(idea1);
      void result.current.dismissIdea(idea2);
    });
    expect(patchCalls).toBe(1);
    expect(await secondStart).toBeNull();
    await act(async () => {
      pendingPatch1.resolve(jsonResponse({ idea: idea1 }));
    });
    await waitFor(() => expect(result.current.busyId).toBeNull());

    // Same-tick double generate -> only 1 POST; dismissIdea still runs concurrently.
    act(() => {
      void result.current.generate({ focus: "AI" });
      void result.current.generate({ focus: "AI" });
      void result.current.dismissIdea(idea2);
      void result.current.dismissIdea(idea2);
    });
    expect(genCalls).toBe(1);
    expect(patchCalls).toBe(2);
    await act(async () => {
      pendingPatch2.resolve(jsonResponse({ idea: idea2 }));
      pendingGen.resolve(jsonResponse({ ideas: [] }));
    });
    await waitFor(() => {
      expect(result.current.generating).toBe(false);
      expect(result.current.busyId).toBeNull();
    });

    // Failures unlock both refs so subsequent calls proceed.
    failNextPatch = true;
    failNextGen = true;
    await act(async () => {
      await result.current.dismissIdea(idea1);
      await result.current.generate();
    });
    expect(patchCalls).toBe(3);
    expect(genCalls).toBe(2);
    failNextPatch = false;
    failNextGen = false;
    act(() => {
      void result.current.startIdea(idea1);
      void result.current.generate();
    });
    expect(patchCalls).toBe(4);
    expect(genCalls).toBe(3);
    await act(async () => {
      pendingPatchRetry.resolve(jsonResponse({ idea: idea1 }));
      pendingGenRetry.resolve(jsonResponse({ ideas: [] }));
    });
    await waitFor(() => {
      expect(result.current.busyId).toBeNull();
      expect(result.current.generating).toBe(false);
    });
    expect(result.current.error).toBeNull();
  });

  it("preserves newly generated ideas when dismissIdea completes while generate() refresh is in flight", async () => {
    const existingIdea = makeIdea("i-old");
    const freshIdea = makeIdea("i-gen-new");
    const genRefreshGet = deferred<Response>();
    let getCalls = 0;

    vi.stubGlobal(
      "fetch",
      vi.fn((input: RequestInfo | URL, init: RequestInit = {}) => {
        const url = String(input);
        const method = init.method ?? "GET";
        if (url === "/api/ideas" && method === "GET") {
          getCalls += 1;
          if (getCalls === 1) {
            return Promise.resolve(jsonResponse({ ideas: [existingIdea] }));
          }
          return genRefreshGet.promise;
        }
        if (url === "/api/ideas/generate" && method === "POST") {
          return Promise.resolve(jsonResponse({ ideas: [freshIdea] }));
        }
        if (url === "/api/ideas/i-old" && method === "PATCH") {
          return Promise.resolve(jsonResponse({ idea: { ...existingIdea, status: "dismissed" } }));
        }
        return Promise.resolve(jsonResponse({}));
      }),
    );

    const { result } = renderHook(() => useIdeas(), { wrapper });
    await waitFor(() => expect(result.current.loading).toBe(false));

    let genPromise!: Promise<void>;
    act(() => {
      genPromise = result.current.generate();
    });
    await waitFor(() => expect(getCalls).toBe(2));

    await act(async () => {
      await result.current.dismissIdea(existingIdea);
    });
    expect(result.current.ideas).toEqual([]);

    await act(async () => {
      genRefreshGet.resolve(jsonResponse({ ideas: [existingIdea, freshIdea] }));
      await genPromise;
    });
    // Dismissed i-old stays hidden, while newly generated i-gen-new appears!
    expect(result.current.ideas.map((item) => item.id)).toEqual(["i-gen-new"]);
  });

  it("suppresses post-unmount state updates and reload after generate", async () => {
    const idea = makeIdea("i-unmount");
    const pendingPatch = deferred<Response>();
    const pendingGen = deferred<Response>();
    let getCalls = 0;

    vi.stubGlobal(
      "fetch",
      vi.fn((input: RequestInfo | URL, init: RequestInit = {}) => {
        const url = String(input);
        const method = init.method ?? "GET";
        if (url === "/api/ideas" && method === "GET") {
          getCalls += 1;
          return Promise.resolve(jsonResponse({ ideas: [idea] }));
        }
        if (url === "/api/ideas/i-unmount" && method === "PATCH") {
          return pendingPatch.promise;
        }
        if (url === "/api/ideas/generate" && method === "POST") {
          return pendingGen.promise;
        }
        return Promise.resolve(jsonResponse({}));
      }),
    );

    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    const { result, unmount } = renderHook(() => useIdeas(), { wrapper });
    await waitFor(() => expect(result.current.loading).toBe(false));
    const getsBeforeUnmount = getCalls;

    act(() => {
      void result.current.startIdea(idea);
      void result.current.generate();
    });
    unmount();

    await act(async () => {
      pendingPatch.resolve(jsonResponse({ idea }));
      pendingGen.resolve(jsonResponse({ ideas: [] }));
      await Promise.resolve();
    });
    expect(getCalls).toBe(getsBeforeUnmount);
    expect(errorSpy).not.toHaveBeenCalled();
  });
});
