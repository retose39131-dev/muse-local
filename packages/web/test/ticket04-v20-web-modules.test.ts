import { createElement, type ReactNode } from "react";
import { act, renderHook, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { FeedPostDto, FeedPostProvenanceDto } from "@muse/shared";
import { useFeed } from "../src/hooks/use-feed";
import { useFeedGuidance } from "../src/hooks/use-feed-guidance";
import { useFeedProvenance } from "../src/hooks/use-feed-provenance";
import {
  GoogleConnectorCard,
  GoogleOAuthGuide,
} from "../src/components/connectors/google-oauth-card";
import { GoogleOAuthGuide as ExtractedGoogleOAuthGuide } from "../src/components/connectors/google-oauth-guide";
import {
  DataControlsPanel,
  DataMemoryCard,
  DataResetCard,
} from "../src/components/settings/data-controls-panel";
import { DataMemoryCard as ExtractedDataMemoryCard } from "../src/components/settings/data-memory-card";
import { DataResetCard as ExtractedDataResetCard } from "../src/components/settings/data-reset-card";
import { LocaleProvider } from "../src/lib/i18n";

const DEFAULT_PROMPT =
  "Make me a feed about my interests. Keep the tone clear and direct. Ensure that it is quick to skim. Try to avoid clickbait.";

const sockets: FakeWebSocket[] = [];

class FakeWebSocket {
  url: string;
  onopen: (() => void) | null = null;
  onmessage: ((event: { data: string }) => void) | null = null;
  onclose: (() => void) | null = null;
  onerror: (() => void) | null = null;

  constructor(url: string) {
    this.url = url;
    sockets.push(this);
  }

  emit(payload: unknown) {
    this.onmessage?.({ data: JSON.stringify(payload) });
  }

  close() {
    this.onclose?.();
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
    summary: `Summary ${id}`,
    content: `Content ${id}`,
    url: `https://example.com/${id}`,
    source: "Daily Digest",
    category: "Tech",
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
    source: "Daily Digest",
    category: "Tech",
    tags: [],
    threadId: null,
    threadTitle: null,
    runId: `run-${postId}`,
    runTitle: `Run ${postId}`,
    runStatus: "completed",
    routineId: null,
    routineName: null,
    goalId: null,
    goalTitle: null,
    explanation: `Why ${postId} was created`,
    createdAt: "2026-12-29T00:00:00.000Z",
  };
}

describe("Ticket 04 v20 useFeedProvenance concurrency and invalidation", () => {
  beforeEach(() => {
    window.localStorage.setItem("muse.locale", "en");
  });

  afterEach(() => {
    vi.restoreAllMocks();
    window.localStorage.clear();
  });

  it("discards stale provenance response when openWhy is called for a newer post", async () => {
    const post1 = makeFeedPost("p1");
    const post2 = makeFeedPost("p2");
    const firstReq = deferred<Response>();
    const secondReq = deferred<Response>();

    vi.stubGlobal(
      "fetch",
      vi.fn((input: string | URL) => {
        const url = String(input);
        if (url === "/api/feed/p1/provenance") return firstReq.promise;
        if (url === "/api/feed/p2/provenance") return secondReq.promise;
        return Promise.resolve(jsonResponse({ error: { message: `unexpected ${url}` } }, 404));
      }),
    );

    const { result } = renderHook(() => useFeedProvenance(), { wrapper });

    let p1Promise!: Promise<void>;
    let p2Promise!: Promise<void>;
    act(() => {
      p1Promise = result.current.openWhy(post1);
      p2Promise = result.current.openWhy(post2);
    });

    await act(async () => {
      secondReq.resolve(jsonResponse({ provenance: makeProvenance("p2") }));
      await p2Promise;
    });
    expect(result.current.why?.post.id).toBe("p2");
    expect(result.current.why?.provenance?.explanation).toBe("Why p2 was created");
    expect(result.current.why?.loading).toBe(false);

    await act(async () => {
      firstReq.resolve(jsonResponse({ provenance: makeProvenance("p1") }));
      await p1Promise;
    });
    expect(result.current.why?.post.id).toBe("p2");
    expect(result.current.why?.provenance?.explanation).toBe("Why p2 was created");
  });

  it("invalidates in-flight openWhy request when closeWhy is called", async () => {
    const post1 = makeFeedPost("p1");
    const req = deferred<Response>();

    vi.stubGlobal(
      "fetch",
      vi.fn(() => req.promise),
    );

    const { result } = renderHook(() => useFeedProvenance(), { wrapper });

    let openPromise!: Promise<void>;
    act(() => {
      openPromise = result.current.openWhy(post1);
      result.current.closeWhy();
    });
    expect(result.current.why).toBeNull();

    await act(async () => {
      req.resolve(jsonResponse({ provenance: makeProvenance("p1") }));
      await openPromise;
    });
    expect(result.current.why).toBeNull();
  });

  it("invalidateWhyForPost only closes and invalidates matching postId", async () => {
    const post1 = makeFeedPost("p1");
    const req = deferred<Response>();

    vi.stubGlobal(
      "fetch",
      vi.fn(() => req.promise),
    );

    const { result } = renderHook(() => useFeedProvenance(), { wrapper });

    let openPromise!: Promise<void>;
    act(() => {
      openPromise = result.current.openWhy(post1);
    });

    act(() => {
      result.current.invalidateWhyForPost("other");
    });
    expect(result.current.why?.post.id).toBe("p1");

    act(() => {
      result.current.invalidateWhyForPost("p1");
    });
    expect(result.current.why).toBeNull();

    await act(async () => {
      req.resolve(jsonResponse({ provenance: makeProvenance("p1") }));
      await openPromise;
    });
    expect(result.current.why).toBeNull();
  });

  it("ignores stale provenance resolution after unmount", async () => {
    const post1 = makeFeedPost("p1");
    const req = deferred<Response>();
    const consoleError = vi.spyOn(console, "error").mockImplementation(() => {});

    vi.stubGlobal(
      "fetch",
      vi.fn(() => req.promise),
    );

    const { result, unmount } = renderHook(() => useFeedProvenance(), { wrapper });

    let openPromise!: Promise<void>;
    act(() => {
      openPromise = result.current.openWhy(post1);
    });
    unmount();

    await act(async () => {
      req.resolve(jsonResponse({ provenance: makeProvenance("p1") }));
      await openPromise;
    });
    expect(consoleError).not.toHaveBeenCalled();
  });
});

describe("Ticket 04 v20 useFeedGuidance concurrency and locking", () => {
  beforeEach(() => {
    window.localStorage.setItem("muse.locale", "en");
  });

  afterEach(() => {
    vi.restoreAllMocks();
    window.localStorage.clear();
  });

  it("locks concurrent savePrompt calls, falls back to default for blank draft, and cancels edits", async () => {
    const putReq = deferred<Response>();
    let putCount = 0;
    let lastGuidance = "";
    const onError = vi.fn();

    vi.stubGlobal(
      "fetch",
      vi.fn((input: string | URL, init?: RequestInit) => {
        if (String(input) === "/api/feed/settings" && init?.method === "PUT") {
          putCount += 1;
          const body = JSON.parse(String(init.body)) as { guidance: string };
          lastGuidance = body.guidance;
          return putReq.promise;
        }
        return Promise.resolve(jsonResponse({ error: { message: "unexpected" } }, 404));
      }),
    );

    const { result } = renderHook(() => useFeedGuidance({ onError }), { wrapper });

    act(() => {
      result.current.setEditingPrompt(true);
      result.current.setPromptDraft("   ");
    });

    let save1!: Promise<void>;
    let save2!: Promise<void>;
    act(() => {
      save1 = result.current.savePrompt();
      save2 = result.current.savePrompt();
    });
    expect(putCount).toBe(1);
    expect(lastGuidance).toBe(DEFAULT_PROMPT);
    expect(result.current.savingPrompt).toBe(true);

    await act(async () => {
      putReq.resolve(jsonResponse({ settings: { guidance: DEFAULT_PROMPT, updatedAt: "2026-12-29T00:00:00.000Z" } }));
      await Promise.all([save1, save2]);
    });

    expect(result.current.savingPrompt).toBe(false);
    expect(result.current.editingPrompt).toBe(false);
    expect(result.current.prompt).toBe(DEFAULT_PROMPT);
    expect(onError).toHaveBeenLastCalledWith(null);

    act(() => {
      result.current.setEditingPrompt(true);
      result.current.setPromptDraft("Temporary draft");
      result.current.cancelPromptEdit();
    });
    expect(result.current.editingPrompt).toBe(false);
    expect(result.current.promptDraft).toBe(DEFAULT_PROMPT);
  });

  it("reports savePrompt errors via onError and releases the saving lock", async () => {
    const onError = vi.fn();
    let attempt = 0;

    vi.stubGlobal(
      "fetch",
      vi.fn((input: string | URL, init?: RequestInit) => {
        if (String(input) === "/api/feed/settings" && init?.method === "PUT") {
          attempt += 1;
          if (attempt === 1) {
            return Promise.resolve(
              jsonResponse({ error: { message: "Guidance save failed" } }, 500),
            );
          }
          return Promise.resolve(
            jsonResponse({ settings: { guidance: "Saved retry", updatedAt: "2026-12-29T00:00:00.000Z" } }),
          );
        }
        return Promise.resolve(jsonResponse({ error: { message: "unexpected" } }, 404));
      }),
    );

    const { result } = renderHook(() => useFeedGuidance({ onError }), { wrapper });

    act(() => {
      result.current.setPromptDraft("Saved retry");
    });

    await act(async () => {
      await result.current.savePrompt();
    });
    expect(result.current.savingPrompt).toBe(false);
    expect(onError).toHaveBeenCalledWith("Guidance save failed");

    await act(async () => {
      await result.current.savePrompt();
    });
    expect(attempt).toBe(2);
    expect(result.current.prompt).toBe("Saved retry");
    expect(onError).toHaveBeenLastCalledWith(null);
  });
});

describe("Ticket 04 v20 useFeed integration across decomposed child hooks", () => {
  beforeEach(() => {
    sockets.length = 0;
    window.localStorage.setItem("muse.locale", "en");
    vi.stubGlobal("WebSocket", FakeWebSocket);
  });

  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
    window.localStorage.clear();
  });

  it("prevents a slow initial load from overwriting a newer saved guidance prompt", async () => {
    const initialPosts = deferred<Response>();
    const initialSettings = deferred<Response>();

    vi.stubGlobal(
      "fetch",
      vi.fn((input: string | URL, init?: RequestInit) => {
        const url = String(input);
        if (url.startsWith("/api/feed?limit=") && (!init?.method || init.method === "GET")) {
          return initialPosts.promise;
        }
        if (url === "/api/feed/settings" && (!init?.method || init.method === "GET")) {
          return initialSettings.promise;
        }
        if (url === "/api/feed/settings" && init?.method === "PUT") {
          return Promise.resolve(
            jsonResponse({ settings: { guidance: "New guidance", updatedAt: "2026-12-29T00:00:00.000Z" } }),
          );
        }
        return Promise.resolve(jsonResponse({ error: { message: `unexpected ${url}` } }, 404));
      }),
    );

    const { result } = renderHook(() => useFeed(), { wrapper });

    act(() => {
      result.current.setPromptDraft("New guidance");
    });
    await act(async () => {
      await result.current.savePrompt();
    });
    expect(result.current.prompt).toBe("New guidance");

    await act(async () => {
      initialPosts.resolve(jsonResponse({ posts: [makeFeedPost("p1")] }));
      initialSettings.resolve(
        jsonResponse({ settings: { guidance: "Stale initial guidance", updatedAt: "2026-12-28T00:00:00.000Z" } }),
      );
    });

    await waitFor(() => expect(result.current.loading).toBe(false));
    expect(result.current.posts.map((p) => p.id)).toEqual(["p1"]);
    expect(result.current.prompt).toBe("New guidance");
    expect(result.current.promptDraft).toBe("New guidance");
  });

  it("closes open provenance dialog on deletePost and on feed.deleted realtime event", async () => {
    const post1 = makeFeedPost("p1");
    const post2 = makeFeedPost("p2");
    const prov1 = deferred<Response>();
    const prov2 = deferred<Response>();

    vi.stubGlobal(
      "fetch",
      vi.fn((input: string | URL, init?: RequestInit) => {
        const url = String(input);
        if (url.startsWith("/api/feed?limit=") && (!init?.method || init.method === "GET")) {
          return Promise.resolve(jsonResponse({ posts: [post1, post2] }));
        }
        if (url === "/api/feed/settings") {
          return Promise.resolve(
            jsonResponse({ settings: { guidance: DEFAULT_PROMPT, updatedAt: "2026-12-29T00:00:00.000Z" } }),
          );
        }
        if (url === "/api/feed/p1/provenance") return prov1.promise;
        if (url === "/api/feed/p2/provenance") return prov2.promise;
        if (url === "/api/feed/p1" && init?.method === "DELETE") {
          return Promise.resolve(new Response(null, { status: 204 }));
        }
        return Promise.resolve(jsonResponse({ error: { message: `unexpected ${url}` } }, 404));
      }),
    );

    const { result } = renderHook(() => useFeed(), { wrapper });
    await waitFor(() => expect(result.current.loading).toBe(false));

    let why1!: Promise<void>;
    act(() => {
      why1 = result.current.openWhy(post1);
    });
    expect(result.current.why?.post.id).toBe("p1");

    await act(async () => {
      await result.current.deletePost(post1);
    });
    expect(result.current.why).toBeNull();

    await act(async () => {
      prov1.resolve(jsonResponse({ provenance: makeProvenance("p1") }));
      await why1;
    });
    expect(result.current.why).toBeNull();

    let why2!: Promise<void>;
    act(() => {
      why2 = result.current.openWhy(post2);
    });
    expect(result.current.why?.post.id).toBe("p2");

    await act(async () => {
      for (const socket of sockets) {
        socket.emit({ type: "feed.deleted", postId: "p2" });
      }
    });
    expect(result.current.why).toBeNull();

    await act(async () => {
      prov2.resolve(jsonResponse({ provenance: makeProvenance("p2") }));
      await why2;
    });
    expect(result.current.why).toBeNull();
  });

  it("prevents stale initial load from clobbering promptDraft while savePrompt is in flight and fails", async () => {
    const initialPosts = deferred<Response>();
    const initialSettings = deferred<Response>();
    const saveSettings = deferred<Response>();

    vi.stubGlobal(
      "fetch",
      vi.fn((input: string | URL, init?: RequestInit) => {
        const url = String(input);
        if (url.startsWith("/api/feed?limit=")) return initialPosts.promise;
        if (url === "/api/feed/settings" && (!init?.method || init.method === "GET")) {
          return initialSettings.promise;
        }
        if (url === "/api/feed/settings" && init?.method === "PUT") {
          return saveSettings.promise;
        }
        return Promise.resolve(jsonResponse({}));
      }),
    );

    const { result } = renderHook(() => useFeed());
    act(() => {
      result.current.setPromptDraft("Owner unsaved draft");
    });
    let savePromise!: Promise<void>;
    act(() => {
      savePromise = result.current.savePrompt();
    });
    await act(async () => {
      initialPosts.resolve(jsonResponse({ posts: [] }));
      initialSettings.resolve(
        jsonResponse({
          settings: {
            guidance: "Stale initial server guidance",
            updatedAt: "2026-12-28T00:00:00.000Z",
          },
        }),
      );
    });
    await act(async () => {
      saveSettings.resolve(
        jsonResponse({ error: { message: "Temporary failure" } }, 500),
      );
      await savePromise;
    });
    expect(result.current.promptDraft).toBe("Owner unsaved draft");
    expect(result.current.prompt).not.toBe("Stale initial server guidance");
  });
});

describe("Ticket 04 v20 connector module re-exports", () => {
  it("re-exports GoogleOAuthGuide from google-oauth-card with identical reference", () => {
    expect(GoogleConnectorCard).toBeTypeOf("function");
    expect(GoogleOAuthGuide).toBe(ExtractedGoogleOAuthGuide);
  });
});

describe("Ticket 04 v20 data controls module re-exports", () => {
  it("re-exports DataMemoryCard and DataResetCard from data-controls-panel", () => {
    expect(DataControlsPanel).toBeTypeOf("function");
    expect(DataMemoryCard).toBe(ExtractedDataMemoryCard);
    expect(DataResetCard).toBe(ExtractedDataResetCard);
  });
});
