import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { ActiveRunSummary, ArtifactDto, ThreadDto } from "@muse/shared";
import { LocaleProvider } from "../src/lib/i18n";
import { LibraryView } from "../src/components/views/library-view";
import { LibraryToolbar } from "../src/components/library/library-toolbar";
import { Sidebar } from "../src/components/sidebar";

const NOW = "2026-12-18T10:00:00.000Z";

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(body === null ? null : JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" },
  });
}

const DOC: ArtifactDto = {
  id: "doc-1",
  title: "Weekly Report",
  fileName: "weekly.md",
  kind: "markdown",
  mimeType: "text/markdown",
  size: 128,
  threadId: "main",
  runId: "run-1",
  createdAt: "2026-12-02T10:00:00.000Z",
};

const IMAGE: ArtifactDto = {
  id: "img-1",
  title: "Cover Image",
  fileName: "cover.png",
  kind: "image",
  mimeType: "image/png",
  size: 2048,
  threadId: "main",
  runId: "run-1",
  createdAt: "2026-12-03T10:00:00.000Z",
};

const SPACE: ArtifactDto = {
  id: "space-1",
  title: "Focus Space",
  fileName: "focus.html",
  kind: "code",
  mimeType: "text/html",
  size: 512,
  threadId: "main",
  runId: "run-1",
  createdAt: "2026-12-01T10:00:00.000Z",
};

const MAIN_THREAD: ThreadDto = {
  id: "main",
  kind: "main",
  title: "Main Chat",
  pinned: false,
  titleManuallySet: false,
  archived: false,
  lastReadAt: null,
  unreadCount: 0,
  createdAt: NOW,
  updatedAt: NOW,
};

const SIDE_THREAD: ThreadDto = {
  id: "side-1",
  kind: "side",
  title: "甜点计划",
  pinned: true,
  titleManuallySet: true,
  archived: false,
  lastReadAt: null,
  unreadCount: 2,
  createdAt: NOW,
  updatedAt: NOW,
};

const ARCHIVED_THREAD: ThreadDto = {
  ...SIDE_THREAD,
  id: "side-archived",
  title: "旧话题",
  pinned: false,
  archived: true,
  unreadCount: 0,
};

function cardIds(): string[] {
  return screen
    .getAllByTestId("library-artifact-card")
    .map((card) => card.getAttribute("data-artifact-id") ?? "");
}

beforeEach(() => {
  window.localStorage.setItem("muse.locale", "en");
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  window.localStorage.clear();
});

function installLibraryFetch() {
  let artifacts: ArtifactDto[] = [DOC, IMAGE, SPACE];
  const deletes: string[] = [];
  const fetchMock = vi.fn(
    async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      const method = init?.method ?? "GET";
      if (url === "/api/artifacts" || url.startsWith("/api/artifacts?")) {
        return jsonResponse({ artifacts });
      }
      if (url.startsWith("/api/artifacts/") && method === "DELETE") {
        const id = url.slice("/api/artifacts/".length);
        deletes.push(id);
        artifacts = artifacts.filter((artifact) => artifact.id !== id);
        return new Response(null, { status: 204 });
      }
      if (url === "/api/artifacts/doc-1/content") {
        return new Response("# Weekly Report\n\nProgress", {
          status: 200,
          headers: { "content-type": "text/markdown" },
        });
      }
      if (url === "/api/artifacts/space-1/content") {
        return new Response("<html><body>Focus Space</body></html>", {
          status: 200,
          headers: { "content-type": "text/html" },
        });
      }
      return jsonResponse({ error: { message: "not found" } }, 404);
    },
  );
  vi.stubGlobal("fetch", fetchMock);
  return { deletes, fetchMock };
}

describe("Ticket 04 v10 LibraryView extracted toolbar and cards", () => {
  it("filters by search, sorts through the toolbar menu and opens a card preview", async () => {
    installLibraryFetch();
    const { unmount } = render(
      <LocaleProvider>
        <LibraryView filter="all" search="Weekly" onSendPrompt={() => undefined} />
      </LocaleProvider>,
    );
    await waitFor(() => expect(cardIds()).toEqual([DOC.id]));
    expect(screen.getByRole("heading", { name: "All artifacts" })).toBeTruthy();
    unmount();

    render(
      <LocaleProvider>
        <LibraryView filter="all" onSendPrompt={() => undefined} />
      </LocaleProvider>,
    );
    await waitFor(() => expect(cardIds()).toHaveLength(3), { timeout: 5_000 });

    fireEvent.click(screen.getByTestId("library-sort"));
    fireEvent.click(screen.getByTestId("library-sort-name-asc"));
    await waitFor(
      () => expect(cardIds()).toEqual([IMAGE.id, SPACE.id, DOC.id]),
      { timeout: 5_000 },
    );

    fireEvent.click(screen.getByTestId("library-sort"));
    fireEvent.click(screen.getByTestId("library-sort-newest"));
    await waitFor(
      () => expect(cardIds()).toEqual([IMAGE.id, DOC.id, SPACE.id]),
      { timeout: 5_000 },
    );
    expect(screen.getByTestId("library-create-button")).toBeTruthy();

    const docCard = screen
      .getAllByTestId("library-artifact-card")
      .find((card) => card.getAttribute("data-artifact-id") === DOC.id)!;
    fireEvent.click(within(docCard).getByTestId("library-artifact-card-more"));
    fireEvent.click(await screen.findByTestId("library-artifact-menu-preview"));
    const modal = await screen.findByTestId("artifact-preview-modal");
    expect(modal.textContent).toContain("Weekly Report");
    await waitFor(() =>
      expect(screen.getByTestId("artifact-preview-markdown").textContent).toContain(
        "Progress",
      ),
    );
    fireEvent.click(screen.getByTestId("artifact-preview-close"));
    await waitFor(() =>
      expect(screen.queryByTestId("artifact-preview-modal")).toBeNull(),
    );

    const docCardAgain = screen
      .getAllByTestId("library-artifact-card")
      .find((card) => card.getAttribute("data-artifact-id") === DOC.id)!;
    fireEvent.click(within(docCardAgain).getByTestId("library-artifact-card-open"));
    await screen.findByTestId("document-editor");
    expect(screen.getByTestId("document-editor-content").textContent).toContain(
      "Progress",
    );
    fireEvent.click(screen.getByTestId("document-back"));
    await waitFor(() =>
      expect(screen.queryByTestId("document-editor")).toBeNull(),
    );
  });

  it("supports inline select mode, card menu actions and card delete", async () => {
    const { deletes } = installLibraryFetch();
    render(
      <LocaleProvider>
        <LibraryView filter="all" onSendPrompt={() => undefined} />
      </LocaleProvider>,
    );
    await waitFor(() => expect(cardIds()).toHaveLength(3));

    fireEvent.click(screen.getByTestId("library-select-toggle"));
    expect(screen.getByTestId("library-batch-bar")).toBeTruthy();
    expect(screen.getAllByTestId("library-artifact-checkbox")).toHaveLength(3);
    fireEvent.click(screen.getByTestId("library-batch-bar-close"));
    expect(screen.queryByTestId("library-batch-bar")).toBeNull();

    const imageCard = screen
      .getAllByTestId("library-artifact-card")
      .find((card) => card.getAttribute("data-artifact-id") === IMAGE.id)!;
    fireEvent.click(within(imageCard).getByTestId("library-artifact-card-more"));
    const menu = await screen.findByTestId("floating-menu");
    expect(menu.textContent).toContain("Download");
    expect(menu.textContent).toContain("Delete");
    fireEvent.click(within(menu).getByTestId("library-artifact-menu-delete"));
    await waitFor(() => expect(deletes).toEqual([IMAGE.id]));
    await waitFor(() => expect(cardIds()).not.toContain(IMAGE.id));
    expect(screen.getByTestId("library-notice").textContent).toContain(
      "Deleted Cover Image.",
    );
  });

  it("shows the filtered empty state and sends the create prompt", async () => {
    installLibraryFetch();
    const onSendPrompt = vi.fn();
    render(
      <LocaleProvider>
        <LibraryView
          filter="documents"
          search="NoSuchImage"
          onSendPrompt={onSendPrompt}
        />
      </LocaleProvider>,
    );
    const empty = await screen.findByTestId("library-empty");
    expect(empty.textContent).toContain("No Artifacts match this filter.");
    fireEvent.click(screen.getByTestId("library-create-button"));
    expect(onSendPrompt).toHaveBeenCalledWith(
      expect.stringContaining("create_document"),
    );
    expect(String(onSendPrompt.mock.calls[0]?.[0] ?? "")).not.toMatch(
      /[\u3400-\u9fff]/,
    );
  });
});

describe("Ticket 04 v10 LibraryToolbar optional controls", () => {
  it("wires search input, kind filter chips and refresh through props", () => {
    const onSearchChange = vi.fn();
    const onKindFilterChange = vi.fn();
    const onRefresh = vi.fn();
    render(
      <LocaleProvider>
        <LibraryToolbar
          selecting={false}
          onToggleSelect={() => undefined}
          sortMode="newest"
          onSortModeChange={() => undefined}
          createLabel="Create space"
          onCreate={() => undefined}
          searchValue="Weekly"
          onSearchChange={onSearchChange}
          searchPlaceholder="Search artifacts"
          kindFilters={[
            { id: "all", label: "All" },
            { id: "documents", label: "Documents" },
          ]}
          kindFilter="all"
          onKindFilterChange={onKindFilterChange}
          onRefresh={onRefresh}
        />
      </LocaleProvider>,
    );
    const search = screen.getByTestId("library-search");
    expect(search.getAttribute("aria-label")).toBe("Search artifacts");
    fireEvent.change(search, { target: { value: "Report" } });
    expect(onSearchChange).toHaveBeenCalledWith("Report");
    fireEvent.click(screen.getByTestId("library-kind-filter-documents"));
    expect(onKindFilterChange).toHaveBeenCalledWith("documents");
    fireEvent.click(screen.getByTestId("library-refresh"));
    expect(onRefresh).toHaveBeenCalledTimes(1);
  });
});

describe("Ticket 04 v10 Sidebar extracted header, library nav and thread list", () => {
  function renderSidebar(
    overrides: Partial<React.ComponentProps<typeof Sidebar>> = {},
  ) {
    const props = {
      collapsed: false,
      activeView: "main" as const,
      activeThreadId: "main",
      threads: [MAIN_THREAD, SIDE_THREAD, ARCHIVED_THREAD],
      activeRuns: [] as ActiveRunSummary[],
      keepPanelOpen: false,
      showArchived: false,
      libraryFilter: "all" as const,
      onKeepPanelOpenChange: vi.fn(),
      onShowArchivedChange: vi.fn(),
      onLibraryFilterChange: vi.fn(),
      onClose: vi.fn(),
      onSelect: vi.fn(),
      onSelectThread: vi.fn(),
      onCreateSideThread: vi.fn(),
      onRenameThread: vi.fn(),
      onTogglePinThread: vi.fn(),
      onArchiveThread: vi.fn(),
      onDeleteThread: vi.fn(),
      ...overrides,
    };
    const view = render(
      <LocaleProvider>
        <Sidebar {...props} />
      </LocaleProvider>,
    );
    return { ...props, ...view };
  }

  it("selects threads, shows active run status and renames through the context menu", async () => {
    const calls: string[] = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL) => {
        calls.push(String(input));
        return jsonResponse({ threads: [SIDE_THREAD] });
      }),
    );
    const props = renderSidebar({
      activeRuns: [
        {
          threadId: "main",
          runId: "run-main",
          status: "running",
          statusPhrase: "检索网页…",
          createdAt: NOW,
        },
        {
          threadId: "side-1",
          runId: "run-side",
          status: "running",
          statusPhrase: "整理食谱…",
          createdAt: NOW,
        },
      ],
    });
    expect(screen.getByTestId("main-active-run-phrase").textContent).toBe(
      "检索网页…",
    );
    expect(screen.getByTestId("side-chat-title").textContent).toBe("甜点计划");
    expect(screen.getByTestId("side-chat-pinned-icon")).toBeTruthy();
    const sideRow = screen.getByTestId("side-chat-item");
    expect(
      within(sideRow).getByTestId("side-chat-active-run").getAttribute(
        "data-run-status",
      ),
    ).toBe("running");
    expect(
      within(sideRow).getByTestId("side-chat-active-run-phrase").textContent,
    ).toBe("整理食谱…");

    fireEvent.click(screen.getByTestId("side-chat-select"));
    expect(props.onSelectThread).toHaveBeenCalledWith("side-1");
    fireEvent.click(screen.getByTestId("nav-main"));
    expect(props.onSelect).toHaveBeenCalledWith("main");
    expect(props.onSelectThread).toHaveBeenCalledWith("main");

    fireEvent.click(screen.getByTestId("side-chat-more"));
    fireEvent.click(await screen.findByTestId("side-chat-menu-rename"));
    const input = await screen.findByTestId("side-chat-rename-input");
    fireEvent.change(input, { target: { value: "新甜点计划" } });
    fireEvent.click(screen.getByTestId("side-chat-rename-save"));
    expect(props.onRenameThread).toHaveBeenCalledWith("side-1", "新甜点计划");

    fireEvent.click(screen.getByTestId("side-chat-more"));
    const pinItem = await screen.findByTestId("side-chat-menu-pin");
    expect(pinItem.textContent).toContain("Unpin");
    expect(pinItem.textContent).not.toMatch(/[\u3400-\u9fff]/);
    fireEvent.click(pinItem);
    expect(props.onTogglePinThread).toHaveBeenCalledWith("side-1", false);

    fireEvent.click(screen.getByTestId("side-chat-more"));
    fireEvent.click(await screen.findByTestId("side-chat-menu-archive"));
    expect(props.onArchiveThread).toHaveBeenCalledWith("side-1", true);

    fireEvent.click(screen.getByTestId("side-chat-more"));
    fireEvent.click(await screen.findByTestId("side-chat-menu-delete"));
    const confirm = await screen.findByTestId("confirm-dialog");
    expect(confirm.textContent).toContain("甜点计划");
    fireEvent.click(screen.getByTestId("confirm-dialog-confirm"));
    expect(props.onDeleteThread).toHaveBeenCalledWith("side-1");
  });

  it("searches side chats, toggles archived rows and controls sidebar options", async () => {
    const calls: string[] = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL) => {
        const url = String(input);
        calls.push(url);
        if (url.startsWith("/api/threads?")) {
          return jsonResponse({ threads: [SIDE_THREAD] });
        }
        return jsonResponse({ error: { message: "not found" } }, 404);
      }),
    );
    const props = renderSidebar({ showArchived: true });
    expect(screen.getByTestId("archived-side-chat-list").textContent).toContain(
      "旧话题",
    );
    fireEvent.click(screen.getByTestId("toggle-archived-chats"));
    expect(props.onShowArchivedChange).toHaveBeenCalledWith(false);

    fireEvent.click(screen.getByTestId("side-chat-options"));
    const keepItem = await screen.findByTestId("side-chat-options-keep");
    expect(keepItem.textContent).toContain("Keep chat panel open");
    expect(keepItem.textContent).not.toMatch(/[\u3400-\u9fff]/);
    fireEvent.click(keepItem);
    expect(props.onKeepPanelOpenChange).toHaveBeenCalledWith(true);
    fireEvent.click(screen.getByTestId("side-chat-options"));
    fireEvent.click(await screen.findByTestId("side-chat-options-archived"));
    expect(props.onShowArchivedChange).toHaveBeenCalledWith(false);

    fireEvent.click(screen.getByTestId("new-side-chat"));
    expect(props.onCreateSideThread).toHaveBeenCalledTimes(1);

    fireEvent.change(screen.getByTestId("side-chat-search"), {
      target: { value: "提拉米苏" },
    });
    await waitFor(
      () =>
        expect(
          calls.some(
            (url) =>
              url.startsWith("/api/threads?") &&
              url.includes(encodeURIComponent("提拉米苏")),
          ),
        ).toBe(true),
      { timeout: 2_000 },
    );
    await waitFor(() =>
      expect(screen.getAllByTestId("side-chat-title").length).toBeGreaterThan(0),
    );
  });

  it("navigates library filters and closes the sidebar", async () => {
    const props = renderSidebar({
      activeView: "library",
      libraryFilter: "all",
    });
    expect(screen.getByTestId("library-filter-web")).toBeTruthy();
    fireEvent.click(screen.getByTestId("library-filter-documents"));
    expect(props.onLibraryFilterChange).toHaveBeenCalledWith("documents");
    fireEvent.click(screen.getByTestId("library-system-files"));
    expect(props.onLibraryFilterChange).toHaveBeenCalledWith("system");
    fireEvent.click(screen.getByTestId("sidebar-close"));
    expect(props.onClose).toHaveBeenCalledTimes(1);
  });
});
