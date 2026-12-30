import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { page } from "vitest/browser";
import type { ArtifactDto, ThreadDto } from "@muse/shared";
import { Shell } from "../../src/components/shell";
import { LocaleProvider } from "../../src/lib/i18n";
import { buildIterateSpacePrompt } from "../../src/lib/space-prompts";

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" },
  });
}

class FakeWebSocket {
  static instances: FakeWebSocket[] = [];
  url: string;
  readyState = 1;
  onopen: (() => void) | null = null;
  onmessage: ((event: { data: string }) => void) | null = null;
  onerror: (() => void) | null = null;
  onclose: (() => void) | null = null;
  constructor(url: string) {
    this.url = url;
    FakeWebSocket.instances.push(this);
    queueMicrotask(() => this.onopen?.());
  }
  close() {
    this.readyState = 3;
  }
}

const NOW = "2026-12-30T10:00:00.000Z";

const THREAD: ThreadDto = {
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

const PROFILE = {
  name: "Muse",
  locale: "en",
  avatar: { kind: "preset" as const, preset: "phoenix", url: null },
  updatedAt: NOW,
};

const DOC_ARTIFACT: ArtifactDto = {
  id: "doc-roadmap-1",
  title: "Q1 Roadmap",
  fileName: "q1-roadmap.md",
  kind: "markdown",
  mimeType: "text/markdown",
  size: 120,
  threadId: "main",
  runId: "run-1",
  createdAt: NOW,
  updatedAt: NOW,
};

const SPACE_ARTIFACT: ArtifactDto = {
  id: "space-tracker-1",
  title: "Release Tracker",
  fileName: "release-tracker.html",
  kind: "code",
  mimeType: "text/html",
  size: 512,
  threadId: "main",
  runId: "run-1",
  pinned: true,
  icon: "rocket",
  createdAt: NOW,
  updatedAt: NOW,
  lastOpenedAt: NOW,
};

const INITIAL_DOC_MD = "# Q1 Roadmap\n\n## Goals\n\nShip live Markdown editor.\n";
const SAMPLE_SPACE_HTML =
  "<!doctype html><html><body><h1>Release Tracker</h1></body></html>";

function createShellHarness(options: { failDelete?: boolean } = {}) {
  let docArtifact = { ...DOC_ARTIFACT };
  let docMarkdown = INITIAL_DOC_MD;
  const savedPayloads: Array<{ id: string; content: string }> = [];
  const createdThreads: ThreadDto[] = [];
  const soulFile = {
    path: "SOUL.md",
    name: "SOUL.md",
    kind: "file" as const,
    size: 24,
    updatedAt: NOW,
    editable: true,
    isCore: true,
    description: "Core persona",
  };

  vi.stubGlobal("WebSocket", FakeWebSocket as unknown as typeof WebSocket);
  vi.stubGlobal(
    "fetch",
    vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      const method = (init?.method ?? "GET").toUpperCase();

      if (url === "/api/artifacts" || url.startsWith("/api/artifacts?")) {
        return jsonResponse({ artifacts: [docArtifact, SPACE_ARTIFACT] });
      }
      if (url === `/api/artifacts/${docArtifact.id}` && method === "DELETE") {
        if (options.failDelete) {
          return jsonResponse(
            { error: { code: "DELETE_FAILED", message: "Delete blocked by server" } },
            500,
          );
        }
        return new Response(null, { status: 204 });
      }
      if (url === `/api/artifacts/${docArtifact.id}/content` && method === "GET") {
        return new Response(docMarkdown, {
          status: 200,
          headers: { "content-type": "text/markdown; charset=utf-8" },
        });
      }
      if (url === `/api/artifacts/${docArtifact.id}/content` && method === "PUT") {
        const parsed = JSON.parse(String(init?.body ?? "{}")) as {
          content: string;
          title?: string;
        };
        docMarkdown = parsed.content;
        savedPayloads.push({ id: docArtifact.id, content: parsed.content });
        docArtifact = {
          ...docArtifact,
          title: parsed.title ?? docArtifact.title,
          size: docMarkdown.length,
          updatedAt: "2026-12-30T11:30:00.000Z",
        };
        return jsonResponse({ artifact: docArtifact });
      }
      if (url === `/api/artifacts/${SPACE_ARTIFACT.id}/content` && method === "GET") {
        return new Response(SAMPLE_SPACE_HTML, {
          status: 200,
          headers: { "content-type": "text/html; charset=utf-8" },
        });
      }
      if (url === `/api/artifacts/${SPACE_ARTIFACT.id}/open` && method === "POST") {
        return jsonResponse({ artifact: SPACE_ARTIFACT });
      }
      if (url === `/api/artifacts/${SPACE_ARTIFACT.id}/state` && method === "GET") {
        return jsonResponse({
          artifactId: SPACE_ARTIFACT.id,
          state: {},
          updatedAt: null,
        });
      }
      if (url === "/api/threads" && method === "POST") {
        const parsed = JSON.parse(String(init?.body ?? "{}")) as { title?: string };
        const thread: ThreadDto = {
          ...THREAD,
          id: `side-doc-${createdThreads.length + 1}`,
          kind: "side",
          title: parsed.title ?? "Discuss",
        };
        createdThreads.push(thread);
        return jsonResponse({ thread }, 201);
      }
      if (url.startsWith("/api/threads?archived=all")) {
        return jsonResponse({ threads: [THREAD, ...createdThreads] });
      }
      if (url.startsWith("/api/threads/side-doc-")) {
        const id = url.slice("/api/threads/".length);
        const found = createdThreads.find((t) => t.id === id) ?? THREAD;
        return jsonResponse({
          thread: found,
          messages: [],
          activeRun: null,
          latestRun: null,
          approvals: [],
          artifacts: [],
        });
      }
      if (url === "/api/threads/main") {
        return jsonResponse({
          thread: THREAD,
          messages: [],
          activeRun: null,
          latestRun: null,
          approvals: [],
          artifacts: [],
        });
      }
      if (url === "/api/threads/main/read") return jsonResponse({ thread: THREAD });
      if (url.startsWith("/api/browser/state")) {
        return jsonResponse({
          browser: {
            available: false,
            activeRunId: null,
            activeThreadId: null,
            url: "",
            title: "",
            takeoverLocked: false,
            takeoverThreadId: null,
            takeoverRunId: null,
            tabs: [],
            vncPath: "/api/browser/vnc",
          },
        });
      }
      if (url === "/api/system/overview") {
        return jsonResponse({
          version: "test",
          sandbox: { status: "online" },
          vault: { unlocked: true },
        });
      }
      if (url === "/api/system/activity") {
        return jsonResponse({ pendingApprovals: 0, activeRuns: [] });
      }
      if (url === "/api/assistant/profile") return jsonResponse({ profile: PROFILE });
      if (url === "/api/assistant/status") {
        return jsonResponse({
          status: "connected",
          profile: PROFILE,
          activeRunCount: 0,
          pendingApprovalCount: 0,
          updatedAt: NOW,
        });
      }
      if (url === "/api/assistant/soul") {
        return jsonResponse({ soulMarkdown: "# SOUL", updatedAt: NOW });
      }
      if (url.startsWith("/api/system-files/content") && method === "GET") {
        return jsonResponse({
          file: soulFile,
          content: "# SOUL\n\nIdentity file.\n",
          readOnly: false,
        });
      }
      if (url === "/api/system-files" || url.startsWith("/api/system-files?")) {
        return jsonResponse({ files: [soulFile] });
      }
      if (url === "/api/goals" || url.startsWith("/api/goals?")) {
        return jsonResponse({ goals: [] });
      }
      if (url === "/api/feed" || url.startsWith("/api/feed?")) {
        return jsonResponse({ posts: [] });
      }
      if (url === "/api/ideas" || url.startsWith("/api/ideas?")) {
        return jsonResponse({ ideas: [] });
      }
      if (url === "/api/memories" || url.startsWith("/api/memories?")) {
        return jsonResponse({ memories: [] });
      }
      if (url === "/api/routines") return jsonResponse({ routines: [] });
      if (url.startsWith("/api/activities")) return jsonResponse({ groups: [] });
      if (url.startsWith("/api/approvals")) return jsonResponse({ approvals: [] });
      if (url === "/api/sentinel/policies") return jsonResponse({ policies: [] });
      if (url === "/api/connectors") {
        return jsonResponse({ connectors: [], permissions: {} });
      }
      if (url === "/api/connectors/mcp") return jsonResponse({ servers: [] });
      return jsonResponse({ error: { message: "not found" } }, 404);
    }),
  );

  return {
    savedPayloads,
    getDocMarkdown: () => docMarkdown,
    getDocArtifact: () => docArtifact,
    emitWsEvent: (payload: Record<string, unknown>) => {
      const data = JSON.stringify(payload);
      for (const socket of FakeWebSocket.instances) {
        socket.onmessage?.({ data });
      }
    },
  };
}

afterEach(async () => {
  cleanup();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  FakeWebSocket.instances = [];
  window.localStorage.clear();
  window.history.replaceState({}, "", "/");
  await page.viewport(1280, 900);
});

describe("Library Markdown DocumentEditor and Safe preview", () => {
  it("opens Markdown artifacts in fullscreen DocumentEditor, saves live via Cmd+S and button, opens outline and docked discussion, and supports Safe preview -> Edit handoff", async () => {
    await page.viewport(1440, 900);
    window.localStorage.setItem("muse.locale", "en");
    const harness = createShellHarness();

    render(
      <LocaleProvider>
        <Shell
          session={{ authenticated: true, owner: { id: 1, createdAt: NOW } }}
          onSignOut={async () => undefined}
        />
      </LocaleProvider>,
    );

    await screen.findByTestId("chat-composer");
    fireEvent.click(screen.getByTestId("rail-library"));
    fireEvent.click(await screen.findByTestId("library-filter-documents"));

    const docCard = await screen.findByTestId("library-artifact-card");
    expect(docCard.getAttribute("data-artifact-id")).toBe(DOC_ARTIFACT.id);

    // 1. Safe preview menu item opens read-only ArtifactPreviewModal, and Edit button hands off to DocumentEditor.
    fireEvent.click(within(docCard).getByTestId("library-artifact-card-more"));
    fireEvent.click(await screen.findByTestId("library-artifact-menu-preview"));
    const modal = await screen.findByTestId("artifact-preview-modal");
    await waitFor(() =>
      expect(within(modal).getByTestId("artifact-preview-markdown").textContent).toContain(
        "Ship live Markdown editor.",
      ),
    );
    fireEvent.click(within(modal).getByTestId("artifact-preview-edit"));
    await waitFor(() =>
      expect(screen.queryByTestId("artifact-preview-modal")).toBeNull(),
    );

    // 2. Fullscreen DocumentEditor opens, collapses sidebar, hides floating avatar, shows title/stats/outline.
    const editor = await screen.findByTestId("document-editor");
    expect(screen.getByTestId("document-title").textContent).toBe("Q1 Roadmap");
    expect(screen.queryByTestId("floating-assistant-avatar")).toBeNull();
    expect(screen.getByTestId("document-word-stats").textContent).toContain("words");
    await waitFor(() =>
      expect(editor.getBoundingClientRect().width).toBeGreaterThan(1250),
    );

    // Outline popover lists Markdown headings.
    fireEvent.click(screen.getByTestId("document-toggle-outline"));
    const outline = await screen.findByTestId("document-outline-popover");
    expect(outline.textContent).toContain("Q1 Roadmap");
    expect(outline.textContent).toContain("Goals");
    fireEvent.keyDown(document, { key: "Escape" });

    // 3. Edit source and save live via Cmd+S -> PUT /api/artifacts/:id/content.
    fireEvent.click(screen.getByTestId("document-more-menu"));
    fireEvent.click(await screen.findByTestId("document-menu-source"));
    const source = (await screen.findByTestId("document-source")) as HTMLTextAreaElement;
    expect(source.value).toContain("Ship live Markdown editor.");
    const nextMarkdown = "# Q1 Roadmap\n\n## Goals\n\nLive save verified via Cmd+S.\n";
    fireEvent.change(source, { target: { value: nextMarkdown } });
    expect(screen.getByTestId("document-save-status").textContent).toBe("Unsaved");

    fireEvent.keyDown(window, { key: "s", metaKey: true });
    await waitFor(() => expect(harness.savedPayloads).toHaveLength(1));
    expect(harness.savedPayloads[0]).toEqual({
      id: DOC_ARTIFACT.id,
      content: nextMarkdown,
    });
    await waitFor(() =>
      expect(screen.getByTestId("document-save-status").textContent).toBe("Saved"),
    );

    // 4. Edit again and save via explicit Save button.
    const secondMarkdown = `${nextMarkdown}\n- Added button save.\n`;
    fireEvent.change(source, { target: { value: secondMarkdown } });
    fireEvent.click(screen.getByTestId("document-save-button"));
    await waitFor(() => expect(harness.savedPayloads).toHaveLength(2));
    expect(harness.getDocMarkdown()).toBe(secondMarkdown);

    // 5. Open docked side discussion quoting this artifact.
    fireEvent.click(screen.getByTestId("document-toggle-side-chat"));
    const dockForm = await screen.findByTestId("document-dock-composer-form");
    expect(dockForm).toBeTruthy();
    expect(document.getElementById("document-dock-composer")).toBeTruthy();
    expect(screen.getByTestId("chat-dock-pane").textContent).toContain("Q1 Roadmap");

    // 6. Back button returns to Library -> Documents, and direct card click reopens DocumentEditor with persisted edits.
    fireEvent.click(screen.getByTestId("document-back"));
    await waitFor(() => expect(screen.queryByTestId("document-editor")).toBeNull());
    const cardAfterBack = await screen.findByTestId("library-artifact-card");
    fireEvent.click(within(cardAfterBack).getByTestId("library-artifact-card-open"));
    await screen.findByTestId("document-editor");
    expect(screen.getByTestId("document-editor-content").textContent).toContain(
      "Live save verified via Cmd+S.",
    );
  });

  it("keeps DocumentEditor mounted on WS artifact.updated echoes and keeps editor open with error when delete fails", async () => {
    await page.viewport(1440, 900);
    window.localStorage.setItem("muse.locale", "en");
    const harness = createShellHarness({ failDelete: true });

    render(
      <LocaleProvider>
        <Shell
          session={{ authenticated: true, owner: { id: 1, createdAt: NOW } }}
          onSignOut={async () => undefined}
        />
      </LocaleProvider>,
    );

    await screen.findByTestId("chat-composer");
    fireEvent.click(screen.getByTestId("rail-library"));
    fireEvent.click(await screen.findByTestId("library-filter-documents"));
    const docCard = await screen.findByTestId("library-artifact-card");
    fireEvent.click(within(docCard).getByTestId("library-artifact-card-open"));
    await screen.findByTestId("document-editor");

    // Switch to source mode, edit, save, then emit WS artifact.updated echo.
    fireEvent.click(screen.getByTestId("document-more-menu"));
    fireEvent.click(await screen.findByTestId("document-menu-source"));
    const source = (await screen.findByTestId("document-source")) as HTMLTextAreaElement;
    const updatedMd = "# Q1 Roadmap\n\nSilent WS echo test.\n";
    fireEvent.change(source, { target: { value: updatedMd } });
    fireEvent.click(screen.getByTestId("document-save-button"));
    await waitFor(() => expect(harness.savedPayloads).toHaveLength(1));

    // Emit realtime artifact.updated echo — DocumentEditor & source mode must stay mounted with zero loading flash.
    harness.emitWsEvent({
      type: "artifact.updated",
      artifact: harness.getDocArtifact(),
    });
    expect(screen.queryByTestId("artifact-document-loading")).toBeNull();
    expect((screen.getByTestId("document-source") as HTMLTextAreaElement).value).toBe(
      updatedMd,
    );

    // Attempt Delete when backend returns 500 — must stay in DocumentEditor and show error.
    fireEvent.click(screen.getByTestId("document-more-menu"));
    fireEvent.click(await screen.findByTestId("document-menu-delete"));
    const dialog = await screen.findByTestId("artifact-document-delete-dialog");
    fireEvent.click(within(dialog).getByRole("button", { name: "Delete" }));
    await waitFor(() =>
      expect(screen.queryByTestId("artifact-document-delete-dialog")).toBeNull(),
    );
    expect(screen.getByTestId("document-editor")).toBeTruthy();
    expect(screen.getByTestId("document-editor").textContent).toContain(
      "Delete blocked by server",
    );
  });

  it("closes active Space when opening a Markdown Artifact from Cmd+K and opens side chat when iterating a Space from a System File", async () => {
    await page.viewport(1440, 900);
    window.localStorage.setItem("muse.locale", "en");
    createShellHarness();

    render(
      <LocaleProvider>
        <Shell
          session={{ authenticated: true, owner: { id: 1, createdAt: NOW } }}
          onSignOut={async () => undefined}
        />
      </LocaleProvider>,
    );

    await screen.findByTestId("chat-composer");

    // 1. Open Space from Left Rail, then open Cmd+K and pick Q1 Roadmap -> Space closes & DocumentEditor opens.
    fireEvent.click(await screen.findByTestId("rail-pinned-space"));
    await screen.findByTestId("space-workspace");
    fireEvent.click(screen.getByTestId("rail-search"));
    const paletteInput = await screen.findByTestId("command-palette-input");
    fireEvent.change(paletteInput, { target: { value: "Q1 Roadmap" } });
    const result = await waitFor(() => {
      const items = screen.getAllByTestId("command-palette-result");
      const match = items.find((el) => el.textContent?.includes("Q1 Roadmap"));
      expect(match).toBeTruthy();
      return match!;
    });
    fireEvent.click(result);
    await waitFor(() => expect(screen.queryByTestId("space-workspace")).toBeNull());
    await screen.findByTestId("document-editor");
    expect(screen.getByTestId("document-title").textContent).toBe("Q1 Roadmap");

    // 2. Open System File (SOUL.md) in fullscreen editor, then right-click rail Space -> Edit with Muse -> side chat opens!
    fireEvent.click(screen.getByTestId("document-back"));
    fireEvent.click(await screen.findByTestId("library-system-files"));
    const fileRow = await screen.findByTestId("system-file-row");
    fireEvent.click(fileRow);
    await screen.findByTestId("document-editor");

    const pinnedBtn = await screen.findByTestId("rail-pinned-space");
    fireEvent.contextMenu(pinnedBtn, { clientX: 40, clientY: 480 });
    const railMenu = await screen.findByTestId("rail-pinned-space-menu");
    fireEvent.click(within(railMenu).getByTestId("rail-space-menu-iterate"));

    await screen.findByTestId("space-workspace");
    const sideChat = await screen.findByTestId("side-by-side-chat");
    expect(Math.abs(sideChat.getBoundingClientRect().width - 411)).toBeLessThanOrEqual(2);
    const composer = (await within(sideChat).findByTestId(
      "chat-composer",
    )) as HTMLTextAreaElement;
    await waitFor(() =>
      expect(composer.value).toBe(
        `Update the Space "${SPACE_ARTIFACT.title}" (ID: ${SPACE_ARTIFACT.id}) in my Library: `,
      ),
    );
  });
});

describe("Space Edit with Muse one-click iterate action", () => {
  it("formats buildIterateSpacePrompt cleanly for both empty and non-empty change requests", () => {
    const identity = (key: string, params?: Record<string, string | number>) =>
      key.replace(/\{(\w+)\}/g, (_, k) => String(params?.[k] ?? `{${k}}`));
    expect(
      buildIterateSpacePrompt(identity, SPACE_ARTIFACT, ""),
    ).toBe(
      `Update the Space "${SPACE_ARTIFACT.title}" (ID: ${SPACE_ARTIFACT.id}) in my Library: `,
    );
    expect(
      buildIterateSpacePrompt(identity, SPACE_ARTIFACT, "Add dark mode"),
    ).toBe(
      `Update the Space "${SPACE_ARTIFACT.title}" (ID: ${SPACE_ARTIFACT.id}) in my Library with these changes: Add dark mode`,
    );
  });

  it("wires Edit with Muse across Left Rail context menu, SpaceWorkspace topbar menu, and Library Space card menu", async () => {
    await page.viewport(1440, 900);
    window.localStorage.setItem("muse.locale", "en");
    createShellHarness();

    render(
      <LocaleProvider>
        <Shell
          session={{ authenticated: true, owner: { id: 1, createdAt: NOW } }}
          onSignOut={async () => undefined}
        />
      </LocaleProvider>,
    );

    await screen.findByTestId("chat-composer");
    const expectedPrefill = `Update the Space "${SPACE_ARTIFACT.title}" (ID: ${SPACE_ARTIFACT.id}) in my Library: `;

    // 1. Left Rail pinned Space right-click -> "Edit with Muse" opens Space + 411px prefilled side chat.
    const pinnedBtn = await screen.findByTestId("rail-pinned-space");
    fireEvent.contextMenu(pinnedBtn, { clientX: 40, clientY: 480 });
    const railMenu = await screen.findByTestId("rail-pinned-space-menu");
    const railIterate = within(railMenu).getByTestId("rail-space-menu-iterate");
    expect(railIterate.textContent).toContain("Edit with Muse");
    fireEvent.click(railIterate);

    const workspace = await screen.findByTestId("space-workspace");
    expect(workspace.getAttribute("data-artifact-id")).toBe(SPACE_ARTIFACT.id);
    const sideChat = await screen.findByTestId("side-by-side-chat");
    expect(Math.abs(sideChat.getBoundingClientRect().width - 411)).toBeLessThanOrEqual(2);
    const composer1 = (await within(sideChat).findByTestId(
      "chat-composer",
    )) as HTMLTextAreaElement;
    await waitFor(() => expect(composer1.value).toBe(expectedPrefill));

    // Close side chat while staying inside SpaceWorkspace.
    fireEvent.click(screen.getByTestId("side-chat-close"));
    await waitFor(() => expect(screen.queryByTestId("side-by-side-chat")).toBeNull());

    // 2. SpaceWorkspace topbar "..." menu -> "Edit with Muse" opens 411px prefilled side chat.
    fireEvent.click(screen.getByTestId("space-workspace-more"));
    const spaceMenu = await screen.findByTestId("space-workspace-menu");
    const spaceIterate = within(spaceMenu).getByTestId("space-menu-iterate");
    expect(spaceIterate.textContent).toContain("Edit with Muse");
    fireEvent.click(spaceIterate);

    const sideChat2 = await screen.findByTestId("side-by-side-chat");
    const composer2 = (await within(sideChat2).findByTestId(
      "chat-composer",
    )) as HTMLTextAreaElement;
    await waitFor(() => expect(composer2.value).toBe(expectedPrefill));

    // Close side chat and SpaceWorkspace to return to Library -> Spaces.
    fireEvent.click(screen.getByTestId("side-chat-close"));
    fireEvent.click(screen.getByTestId("space-workspace-close"));
    await screen.findByTestId("library-view");

    // 3. Library Space card "..." menu -> "Edit with Muse" opens Space + 411px prefilled side chat.
    const spaceCard = await screen.findByTestId("library-artifact-card");
    expect(spaceCard.getAttribute("data-artifact-id")).toBe(SPACE_ARTIFACT.id);
    fireEvent.click(within(spaceCard).getByTestId("library-artifact-card-more"));
    const cardIterate = await screen.findByTestId("library-artifact-menu-iterate");
    expect(cardIterate.textContent).toContain("Edit with Muse");
    fireEvent.click(cardIterate);

    await screen.findByTestId("space-workspace");
    const sideChat3 = await screen.findByTestId("side-by-side-chat");
    const composer3 = (await within(sideChat3).findByTestId(
      "chat-composer",
    )) as HTMLTextAreaElement;
    await waitFor(() => expect(composer3.value).toBe(expectedPrefill));
  });

  it("renders localized Chinese Edit with Muse prompt from Library list view", async () => {
    await page.viewport(1440, 900);
    window.localStorage.setItem("muse.locale", "zh-CN");
    createShellHarness();

    render(
      <LocaleProvider>
        <Shell
          session={{ authenticated: true, owner: { id: 1, createdAt: NOW } }}
          onSignOut={async () => undefined}
        />
      </LocaleProvider>,
    );

    await screen.findByTestId("chat-composer");
    fireEvent.click(screen.getByTestId("rail-library"));
    await screen.findByTestId("library-artifact-card");
    fireEvent.click(screen.getByTestId("library-sort"));
    fireEvent.click(await screen.findByTestId("library-view-list"));
    const row = await screen.findByTestId("library-artifact-list-row");
    fireEvent.click(within(row).getByTestId("library-artifact-card-more"));
    const iterateItem = await screen.findByTestId("library-artifact-menu-iterate");
    expect(iterateItem.textContent).toContain("与 Muse 迭代");
    fireEvent.click(iterateItem);

    const sideChat = await screen.findByTestId("side-by-side-chat");
    const composer = (await within(sideChat).findByTestId(
      "chat-composer",
    )) as HTMLTextAreaElement;
    await waitFor(() =>
      expect(composer.value).toBe(
        `请更新资源库中的空间「${SPACE_ARTIFACT.title}」（ID: ${SPACE_ARTIFACT.id}）：`,
      ),
    );
  });
});
