import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { Lightbulb, Newspaper } from "lucide-react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type {
  FeedPostDto,
  IdeaDto,
  SystemFileEntryDto,
  ThreadDto,
} from "@muse/shared";
import { CommandPalette } from "../../src/components/command-palette";
import { CommandPaletteDialog } from "../../src/components/common/command-palette-dialog";
import { LocaleProvider, setCurrentLocale } from "../../src/lib/i18n";

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" },
  });
}

function makeDeferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (reason?: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

const LOCAL_THREADS: ThreadDto[] = [
  {
    id: "main",
    kind: "main",
    title: "Main Chat",
    pinned: false,
    titleManuallySet: false,
    archived: false,
    lastReadAt: null,
    unreadCount: 0,
    createdAt: "2026-03-01T00:00:00.000Z",
    updatedAt: "2026-03-15T10:00:00.000Z",
    preview: "Latest status update",
  },
  {
    id: "side-1",
    kind: "side",
    title: "Weekly Planning",
    pinned: false,
    titleManuallySet: true,
    archived: false,
    lastReadAt: null,
    unreadCount: 0,
    createdAt: "2026-03-10T00:00:00.000Z",
    updatedAt: "2026-03-14T10:00:00.000Z",
    preview: "Checking schedule",
  },
];

const NESTED_SYSTEM_FILES: SystemFileEntryDto[] = [
  {
    name: "SOUL.md",
    path: "SOUL.md",
    kind: "file",
    size: 40,
    updatedAt: "2026-03-15T00:00:00.000Z",
    description: "Persona",
    editable: true,
    isCore: true,
  },
  {
    name: "notes",
    path: "notes",
    kind: "directory",
    size: null,
    updatedAt: null,
    description: "Sandbox workspace directory",
    editable: false,
    isCore: false,
  },
  {
    name: "roadmap.md",
    path: "notes/roadmap.md",
    kind: "file",
    size: 128,
    updatedAt: null,
    description: null,
    editable: true,
    isCore: false,
  },
];

const FEED_POSTS: FeedPostDto[] = [
  {
    id: "feed-1",
    title: "Morning Semiconductor Brief",
    content: "Foundry capacity expanded for next-gen lithography nodes.",
    summary: "Key chip supply chain takeaways",
    url: "https://example.com/chips",
    source: "SiliconWire",
    category: "Tech",
    tags: ["chips"],
    threadId: null,
    runId: null,
    liked: false,
    createdAt: "2026-03-15T08:00:00.000Z",
  },
];

const IDEAS: IdeaDto[] = [
  {
    id: "idea-1",
    category: "Productivity",
    title: "Automate inbox triage",
    description: "Group newsletters and highlight urgent replies.",
    prompt: "Scan unread mail for nebula-priority threads",
    status: "active",
    source: "agent",
    createdAt: "2026-03-15T07:00:00.000Z",
    updatedAt: "2026-03-15T07:00:00.000Z",
  },
  {
    id: "idea-dismissed",
    category: "Productivity",
    title: "Dismissed nebula idea",
    description: "Should not appear in search.",
    prompt: "nebula-priority hidden",
    status: "dismissed",
    source: "agent",
    createdAt: "2026-03-15T06:00:00.000Z",
    updatedAt: "2026-03-15T06:00:00.000Z",
  },
];

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  window.localStorage.clear();
  setCurrentLocale("zh-CN");
});

describe("Enhanced ⌘K Global Search (real browser)", () => {
  it("indexes recursive nested System Files, Feed posts, and Ideas with icons and callbacks", async () => {
    window.localStorage.setItem("muse.locale", "zh-CN");
    const requestedUrls: string[] = [];

    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL) => {
        const url = String(input);
        requestedUrls.push(url);
        if (url === "/api/artifacts") return jsonResponse({ artifacts: [] });
        if (url === "/api/goals") return jsonResponse({ goals: [] });
        if (url === "/api/system-files?recursive=1") {
          return jsonResponse({ files: NESTED_SYSTEM_FILES });
        }
        if (url === "/api/memories") return jsonResponse({ memories: [] });
        if (url === "/api/routines") return jsonResponse({ routines: [] });
        if (url.startsWith("/api/feed")) {
          return jsonResponse({ posts: FEED_POSTS });
        }
        if (url === "/api/ideas") return jsonResponse({ ideas: IDEAS });
        if (url.startsWith("/api/threads")) {
          return jsonResponse({ threads: [] });
        }
        return jsonResponse({ error: { message: "not found" } }, 404);
      }),
    );

    const onClose = vi.fn();
    const onOpenSystemFile = vi.fn();
    const onOpenFeed = vi.fn();
    const onOpenIdeas = vi.fn();

    render(
      <LocaleProvider>
        <CommandPalette
          open
          onClose={onClose}
          threads={LOCAL_THREADS}
          onSelectThread={vi.fn()}
          onOpenSystemFile={onOpenSystemFile}
          onOpenArtifact={vi.fn()}
          onOpenGoal={vi.fn()}
          onOpenRoutine={vi.fn()}
          onOpenMemory={vi.fn()}
          onOpenFeed={onOpenFeed}
          onOpenIdeas={onOpenIdeas}
        />
      </LocaleProvider>,
    );

    await waitFor(() => {
      expect(requestedUrls).toContain("/api/system-files?recursive=1");
      expect(requestedUrls.some((u) => u.startsWith("/api/feed"))).toBe(true);
      expect(requestedUrls).toContain("/api/ideas");
    });

    const input = screen.getByTestId("command-palette-input");

    // 1. Nested System File matched by relative POSIX path (directory skipped)
    fireEvent.change(input, { target: { value: "notes/roadmap" } });
    await waitFor(() => {
      const results = screen.getAllByTestId("command-palette-result");
      expect(results).toHaveLength(1);
      expect(results[0]?.getAttribute("data-kind")).toBe("system_file");
      expect(results[0]?.textContent).toContain("roadmap.md");
      expect(results[0]?.textContent).toContain("notes/roadmap.md");
    });
    fireEvent.click(screen.getByTestId("command-palette-result"));
    expect(onOpenSystemFile).toHaveBeenCalledWith("notes/roadmap.md");
    expect(onClose).toHaveBeenCalledTimes(1);
    onClose.mockClear();

    // 2. Feed post matched by source/content with Newspaper icon and localized group label
    fireEvent.change(input, { target: { value: "SiliconWire" } });
    await waitFor(() => {
      const result = screen.getByTestId("command-palette-result");
      expect(result.getAttribute("data-kind")).toBe("feed");
      expect(result.textContent).toContain("Morning Semiconductor Brief");
      expect(result.querySelector(".lucide-newspaper")).toBeTruthy();
    });
    expect(screen.getByRole("heading", { level: 3, name: "动态" })).toBeTruthy();
    fireEvent.click(screen.getByTestId("command-palette-result"));
    expect(onOpenFeed).toHaveBeenCalledTimes(1);
    expect(onClose).toHaveBeenCalledTimes(1);
    onClose.mockClear();

    // 3. Idea matched by prompt with Lightbulb icon (dismissed ideas excluded)
    fireEvent.change(input, { target: { value: "nebula-priority" } });
    await waitFor(() => {
      const results = screen.getAllByTestId("command-palette-result");
      expect(results).toHaveLength(1);
      expect(results[0]?.getAttribute("data-kind")).toBe("idea");
      expect(results[0]?.textContent).toContain("Automate inbox triage");
      expect(results[0]?.querySelector(".lucide-lightbulb")).toBeTruthy();
    });
    expect(screen.getByRole("heading", { level: 3, name: "点子" })).toBeTruthy();
    fireEvent.click(screen.getByTestId("command-palette-result"));
    expect(onOpenIdeas).toHaveBeenCalledTimes(1);
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it("performs debounced backend full-text thread search, deduplicates, and ignores stale responses", async () => {
    window.localStorage.setItem("muse.locale", "en");
    const slowFirstSearch = makeDeferred<Response>();
    const threadSearchUrls: string[] = [];

    const matchedArchivedThread: ThreadDto = {
      id: "side-archived",
      kind: "side",
      title: "Q1 Retro",
      pinned: false,
      titleManuallySet: true,
      archived: true,
      lastReadAt: null,
      unreadCount: 0,
      createdAt: "2026-02-01T00:00:00.000Z",
      updatedAt: "2026-03-10T00:00:00.000Z",
      preview: "Action items saved for review",
    };

    vi.stubGlobal(
      "fetch",
      vi.fn((input: RequestInfo | URL) => {
        const url = String(input);
        if (url === "/api/artifacts") return Promise.resolve(jsonResponse({ artifacts: [] }));
        if (url === "/api/goals") return Promise.resolve(jsonResponse({ goals: [] }));
        if (url === "/api/system-files?recursive=1") {
          return Promise.resolve(jsonResponse({ files: [] }));
        }
        if (url === "/api/memories") return Promise.resolve(jsonResponse({ memories: [] }));
        if (url === "/api/routines") return Promise.resolve(jsonResponse({ routines: [] }));
        if (url.startsWith("/api/feed")) return Promise.resolve(jsonResponse({ posts: [] }));
        if (url === "/api/ideas") return Promise.resolve(jsonResponse({ ideas: [] }));
        if (url.startsWith("/api/threads?")) {
          threadSearchUrls.push(url);
          if (url.includes("q=stale-token")) {
            return slowFirstSearch.promise;
          }
          if (url.includes("q=quantum-banana")) {
            return Promise.resolve(
              jsonResponse({
                threads: [
                  { ...LOCAL_THREADS[0]!, preview: "Matched body preview" },
                  matchedArchivedThread,
                ],
              }),
            );
          }
          return Promise.resolve(jsonResponse({ threads: [] }));
        }
        return Promise.resolve(jsonResponse({ error: { message: "not found" } }, 404));
      }),
    );

    const onSelectThread = vi.fn();
    const onClose = vi.fn();

    render(
      <LocaleProvider>
        <CommandPalette
          open
          onClose={onClose}
          threads={LOCAL_THREADS}
          onSelectThread={onSelectThread}
          onOpenSystemFile={vi.fn()}
          onOpenArtifact={vi.fn()}
          onOpenGoal={vi.fn()}
          onOpenRoutine={vi.fn()}
          onOpenMemory={vi.fn()}
        />
      </LocaleProvider>,
    );

    const input = screen.getByTestId("command-palette-input");

    // Start first query whose server response is slow
    fireEvent.change(input, { target: { value: "stale-token" } });
    await waitFor(
      () =>
        expect(threadSearchUrls.some((u) => u.includes("q=stale-token"))).toBe(true),
      { timeout: 1500 },
    );

    // Switch query to "quantum-banana" (matches message body, NOT thread title/preview)
    fireEvent.change(input, { target: { value: "quantum-banana" } });
    await waitFor(
      () => {
        const results = screen.getAllByTestId("command-palette-result");
        expect(results).toHaveLength(2);
        expect(results[0]?.textContent).toContain("Main Chat");
        expect(results[0]?.textContent).toContain("Matched body preview");
        expect(results[1]?.textContent).toContain("Q1 Retro");
        expect(results[1]?.textContent).toContain("Action items saved for review");
      },
      { timeout: 1500 },
    );

    expect(
      threadSearchUrls.some(
        (u) => u.includes("q=quantum-banana") && u.includes("archived=all"),
      ),
    ).toBe(true);

    // Late resolution of first query MUST be ignored by searchSeqRef guard
    slowFirstSearch.resolve(
      jsonResponse({
        threads: [
          {
            ...matchedArchivedThread,
            id: "side-stale",
            title: "Stale Thread That Must Not Appear",
          },
        ],
      }),
    );
    await new Promise((resolve) => setTimeout(resolve, 60));
    expect(screen.queryByText("Stale Thread That Must Not Appear")).toBeNull();
    expect(screen.getAllByTestId("command-palette-result")).toHaveLength(2);

    // Clicking the archived body-matched thread selects it and closes
    fireEvent.click(screen.getAllByTestId("command-palette-result")[1]!);
    expect(onSelectThread).toHaveBeenCalledWith("side-archived");
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it("CommandPaletteDialog renders caller-supplied icon components and falls back to neutral Search icon", () => {
    render(
      <CommandPaletteDialog
        open
        title="Search"
        placeholder="Search"
        closeLabel="Clear"
        query="digest"
        onQueryChange={() => undefined}
        onClose={() => undefined}
        emptyText="No results"
        groups={[
          {
            id: "feed",
            label: "Feed",
            items: [
              {
                id: "feed-1",
                kind: "feed",
                title: "Daily Digest",
                subtitle: "Summary",
                icon: Newspaper,
                action: () => undefined,
              },
            ],
          },
          {
            id: "idea",
            label: "Ideas",
            items: [
              {
                id: "idea-1",
                kind: "idea",
                title: "Smart Digest Idea",
                subtitle: "Idea description",
                icon: Lightbulb,
                action: () => undefined,
              },
            ],
          },
          {
            id: "fallback",
            label: "Other",
            items: [
              {
                id: "other-1",
                kind: "custom",
                title: "Generic Result",
                subtitle: "No explicit icon",
                action: () => undefined,
              },
            ],
          },
        ]}
      />,
    );

    const rows = screen.getAllByTestId("command-palette-result");
    expect(rows[0]?.querySelector(".lucide-newspaper")).toBeTruthy();
    expect(rows[1]?.querySelector(".lucide-lightbulb")).toBeTruthy();
    expect(rows[2]?.querySelector(".lucide-search")).toBeTruthy();
  });
});
