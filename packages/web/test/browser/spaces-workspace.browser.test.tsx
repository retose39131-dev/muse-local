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
import type { ArtifactDto, SpaceStateResponse, ThreadDto } from "@muse/shared";
import { Shell } from "../../src/components/shell";
import { LocaleProvider } from "../../src/lib/i18n";

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" },
  });
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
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
  title: "主聊天",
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
  locale: "zh-CN",
  avatar: { kind: "preset" as const, preset: "phoenix", url: null },
  updatedAt: NOW,
};

const INITIAL_SPACE: ArtifactDto = {
  id: "space-pg-ha-1",
  title: "pg-ha 切换演练检查表",
  fileName: "pg-ha-switchover-checklist.html",
  kind: "code",
  mimeType: "text/html",
  size: 2048,
  threadId: "main",
  runId: "run-1",
  pinned: false,
  icon: "checklist",
  createdAt: NOW,
  updatedAt: NOW,
  lastOpenedAt: NOW,
};

const SAMPLE_HTML = `<!doctype html>
<html>
<head><title>pg-ha 切换演练检查表</title></head>
<body style="min-height:1800px;background:#0f172a;color:#fff;padding:24px;">
  <h1>pg-ha 主备切换演练检查表</h1>
  <label><input id="step-1" type="checkbox" /> 确认备库复制延迟为 0</label>
</body>
</html>`;

function commonShellRouteResponse(url: string): Response | null {
  if (url.startsWith("/api/threads?archived=all")) {
    return jsonResponse({ threads: [THREAD] });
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
  if (url === "/api/system-files") return jsonResponse({ files: [] });
  if (url === "/api/routines") return jsonResponse({ routines: [] });
  if (url.startsWith("/api/activities")) return jsonResponse({ groups: [] });
  if (url.startsWith("/api/approvals")) return jsonResponse({ approvals: [] });
  if (url === "/api/sentinel/policies") return jsonResponse({ policies: [] });
  if (url === "/api/connectors") return jsonResponse({ connectors: [], permissions: {} });
  if (url === "/api/connectors/mcp") return jsonResponse({ servers: [] });
  return null;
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

describe("Meta Muse Spaces workspace and side-by-side chat", () => {
  it("supports full-canvas Space, state persistence, 411px side chat, Rail pinning, prefill and single avatar", async () => {
    await page.viewport(1440, 900);
    let space: ArtifactDto = { ...INITIAL_SPACE };
    let persistedState: Record<string, unknown> = {};
    let saveCalls = 0;
    let openCalls = 0;

    vi.stubGlobal("WebSocket", FakeWebSocket as unknown as typeof WebSocket);
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = String(input);
        const method = (init?.method ?? "GET").toUpperCase();
        if (url === "/api/artifacts" || url.startsWith("/api/artifacts?")) {
          return jsonResponse({ artifacts: [space] });
        }
        if (url === `/api/artifacts/${space.id}/content`) {
          return new Response(SAMPLE_HTML, {
            status: 200,
            headers: { "content-type": "text/html; charset=utf-8" },
          });
        }
        if (url === `/api/artifacts/${space.id}/open` && method === "POST") {
          openCalls += 1;
          space = { ...space, lastOpenedAt: "2026-12-30T11:00:00.000Z" };
          return jsonResponse({ artifact: space });
        }
        if (url === `/api/artifacts/${space.id}` && method === "PATCH") {
          const parsed: unknown =
            typeof init?.body === "string" ? JSON.parse(init.body) : null;
          if (isRecord(parsed)) {
            if (typeof parsed.title === "string") space = { ...space, title: parsed.title };
            if (typeof parsed.pinned === "boolean") space = { ...space, pinned: parsed.pinned };
            if (typeof parsed.icon === "string") {
              space = { ...space, icon: parsed.icon as ArtifactDto["icon"] };
            }
          }
          return jsonResponse({ artifact: space });
        }
        if (url === `/api/artifacts/${space.id}/state` && method === "GET") {
          const body: SpaceStateResponse = {
            artifactId: space.id,
            state: persistedState,
            updatedAt: saveCalls > 0 ? NOW : null,
          };
          return jsonResponse(body);
        }
        if (url === `/api/artifacts/${space.id}/state` && method === "PUT") {
          const parsed: unknown =
            typeof init?.body === "string" ? JSON.parse(init.body) : null;
          if (isRecord(parsed) && isRecord(parsed.state)) {
            persistedState = parsed.state;
            saveCalls += 1;
          }
          return jsonResponse({
            artifactId: space.id,
            state: persistedState,
            updatedAt: NOW,
          });
        }
        return (
          commonShellRouteResponse(url) ??
          jsonResponse({ error: { message: "not found" } }, 404)
        );
      }),
    );

    render(
      <LocaleProvider>
        <Shell
          session={{ authenticated: true, owner: { id: 1, createdAt: NOW } }}
          onSignOut={async () => undefined}
        />
      </LocaleProvider>,
    );

    // 1. On Main Chat with drawer closed: floating avatar visible, Rail top avatar hidden (no duplicate avatar!).
    await screen.findByTestId("chat-composer");
    expect(screen.queryByTestId("rail-assistant-avatar")).toBeNull();
    expect(screen.getByTestId("floating-assistant-avatar")).toBeTruthy();

    // 2. Navigate to Library -> Spaces: Rail top avatar appears, main floating avatar is unmounted (no ghost click target!).
    fireEvent.click(screen.getByTestId("rail-library"));
    await screen.findByTestId("library-artifact-card-iframe");
    expect(screen.getByTestId("rail-assistant-avatar")).toBeTruthy();
    expect(screen.queryByTestId("floating-assistant-avatar")).toBeNull();
    expect(screen.getByTestId("space-icon")).toBeTruthy();

    // 3. Pin Space via card "..." menu -> pinned icon appears in left Rail.
    const card = screen.getByTestId("library-artifact-card");
    fireEvent.click(within(card).getByTestId("library-artifact-card-more"));
    fireEvent.click(await screen.findByTestId("library-artifact-menu-pin"));
    await waitFor(() =>
      expect(screen.getByTestId("rail-pinned-space")).toBeTruthy(),
    );

    // 4. Open Space -> renders full-canvas SpaceWorkspace (NOT a modal!), hides Library sidebar.
    fireEvent.click(within(card).getByTestId("library-artifact-card-open"));
    const workspace = await screen.findByTestId("space-workspace");
    await waitFor(() =>
      expect(workspace.getBoundingClientRect().width).toBeGreaterThan(1350),
    );
    expect(screen.queryByTestId("artifact-preview-modal")).toBeNull();
    expect(openCalls).toBeGreaterThanOrEqual(1);
    const frame = await screen.findByTestId("artifact-preview-html");
    expect(frame.getAttribute("sandbox")).toBe("allow-scripts allow-forms");
    await waitFor(() =>
      expect(frame.getAttribute("srcdoc")).toContain("data-muse-space-bridge"),
    );

    // 5. Space state bridge persists interactive state via PUT /api/artifacts/:id/state.
    const frameWindow = frame instanceof HTMLIFrameElement ? frame.contentWindow : null;
    window.dispatchEvent(
      new MessageEvent("message", {
        source: frameWindow,
        origin: "null",
        data: {
          type: "muse:space-state",
          spaceId: space.id,
          state: { __controls: { "id:step-1": true } },
        },
      }),
    );
    await waitFor(() => expect(saveCalls).toBe(1));

    // 6. Toggle 411px side-by-side chat from Space header: Rail avatar hides (side chat shows its floating avatar).
    fireEvent.click(screen.getByTestId("space-toggle-side-chat"));
    const sideChat = await screen.findByTestId("side-by-side-chat");
    expect(Math.abs(sideChat.getBoundingClientRect().width - 411)).toBeLessThanOrEqual(2);
    expect(screen.queryByTestId("rail-assistant-avatar")).toBeNull();
    expect(screen.getByTestId("side-chat-floating-avatar")).toBeTruthy();

    // 7. Close Space -> returns to Spaces list. Clicking "+ 创建空间" slides out 411px side chat & prefills prompt (no modal!).
    fireEvent.click(screen.getByTestId("space-workspace-close"));
    await screen.findByTestId("library-view");
    fireEvent.click(screen.getByTestId("library-create-button"));
    expect(screen.queryByTestId("create-space-dialog")).toBeNull();
    const composer = (await screen.findByTestId("chat-composer")) as HTMLTextAreaElement;
    await waitFor(() => expect(composer.value).toBe("我想创建一个空间，关于"));

    // 8. Closing side-by-side chat returns cleanly to Library with single Rail avatar restored.
    fireEvent.click(screen.getByTestId("side-chat-close"));
    await waitFor(() => expect(screen.queryByTestId("side-by-side-chat")).toBeNull());
    expect(screen.getByTestId("rail-assistant-avatar")).toBeTruthy();
  });

  it("pins HTML Spaces by default, places the Rail divider below Library, aligns card menu copy, and scrolls many pinned Spaces", async () => {
    await page.viewport(1440, 710);
    const spaces: ArtifactDto[] = [
      {
        ...INITIAL_SPACE,
        id: "space-default-omitted",
        title: "默认展示空间",
        pinned: undefined,
      },
      {
        ...INITIAL_SPACE,
        id: "space-explicit-unpinned",
        title: "仅资源库空间",
        pinned: false,
      },
      ...Array.from({ length: 10 }, (_, idx) => ({
        ...INITIAL_SPACE,
        id: `space-extra-${idx + 1}`,
        title: `置顶空间 ${idx + 1}`,
        pinned: true,
      })),
    ];

    vi.stubGlobal("WebSocket", FakeWebSocket as unknown as typeof WebSocket);
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL) => {
        const url = String(input);
        if (url === "/api/artifacts" || url.startsWith("/api/artifacts?")) {
          return jsonResponse({ artifacts: spaces });
        }
        if (url.endsWith("/content")) {
          return new Response(SAMPLE_HTML, {
            status: 200,
            headers: { "content-type": "text/html; charset=utf-8" },
          });
        }
        return (
          commonShellRouteResponse(url) ??
          jsonResponse({ error: { message: "not found" } }, 404)
        );
      }),
    );

    render(
      <LocaleProvider>
        <Shell
          session={{ authenticated: true, owner: { id: 1, createdAt: NOW } }}
          onSignOut={async () => undefined}
        />
      </LocaleProvider>,
    );

    await screen.findByTestId("chat-composer");

    // 1. Default-pinned & omitted-pinned HTML Spaces appear on the Left Rail; explicit pinned: false stays hidden.
    await waitFor(() =>
      expect(screen.getAllByTestId("rail-pinned-space")).toHaveLength(11),
    );
    const pinnedIds = screen
      .getAllByTestId("rail-pinned-space")
      .map((el) => el.getAttribute("data-space-id"));
    expect(pinnedIds).toContain("space-default-omitted");
    expect(pinnedIds).not.toContain("space-explicit-unpinned");

    // 2. Divider sits BELOW Library (not between Goals and Library) and ABOVE pinned Spaces + "+ Create space".
    const rail = screen.getByTestId("icon-rail");
    const goalsRect = within(rail).getByTestId("rail-goals").getBoundingClientRect();
    const libraryRect = within(rail).getByTestId("rail-library").getBoundingClientRect();
    const divider = within(rail).getByTestId("rail-spaces-divider");
    const dividerRect = divider.getBoundingClientRect();
    const firstPinnedRect = within(rail)
      .getAllByTestId("rail-pinned-space")[0]!
      .getBoundingClientRect();
    const createRect = within(rail).getByTestId("rail-create-space").getBoundingClientRect();
    const menuRect = within(rail).getByTestId("rail-menu").getBoundingClientRect();

    expect(Math.abs(libraryRect.top - goalsRect.bottom)).toBeLessThanOrEqual(2);
    expect(dividerRect.top).toBeGreaterThanOrEqual(libraryRect.bottom - 1);
    expect(dividerRect.bottom).toBeLessThanOrEqual(firstPinnedRect.top + 1);
    expect(dividerRect.bottom).toBeLessThanOrEqual(createRect.top + 1);

    // 3. Pinned Spaces list scrolls vertically without pushing "+ Create space" or "=" menu off-screen.
    const pinnedList = within(rail).getByTestId("rail-pinned-spaces-list");
    expect(pinnedList.scrollHeight).toBeGreaterThan(pinnedList.clientHeight);
    expect(createRect.bottom).toBeLessThanOrEqual(window.innerHeight);
    expect(menuRect.bottom).toBeLessThanOrEqual(window.innerHeight);

    // 4. Library card menu uses cloud Muse copy ("Move to Library" / "Pin to sidebar").
    fireEvent.click(screen.getByTestId("rail-library"));
    await waitFor(() =>
      expect(screen.getAllByTestId("library-artifact-card").length).toBeGreaterThanOrEqual(2),
    );
    const cards = screen.getAllByTestId("library-artifact-card");
    const pinnedCard = cards.find((card) => card.textContent?.includes("默认展示空间"))!;
    fireEvent.click(within(pinnedCard).getByTestId("library-artifact-card-more"));
    expect((await screen.findByTestId("library-artifact-menu-pin")).textContent).toContain(
      "移到资源库",
    );
    fireEvent.keyDown(document, { key: "Escape" });

    const unpinnedCard = cards.find((card) => card.textContent?.includes("仅资源库空间"))!;
    fireEvent.click(within(unpinnedCard).getByTestId("library-artifact-card-more"));
    expect((await screen.findByTestId("library-artifact-menu-pin")).textContent).toContain(
      "置顶到侧边栏",
    );
  });

  it("supports right-click context menu on pinned Rail Spaces (Open, Rename, Change icon, Move to Library, Delete)", async () => {
    await page.viewport(1440, 900);
    let spaces: ArtifactDto[] = [
      {
        ...INITIAL_SPACE,
        id: "space-alpha",
        title: "Alpha 看板",
        pinned: true,
        icon: "checklist",
      },
      {
        ...INITIAL_SPACE,
        id: "space-beta",
        title: "Beta 日程",
        pinned: true,
        icon: "calendar",
      },
    ];
    const patchCalls: Array<{ id: string; body: Record<string, unknown> }> = [];
    const deleteCalls: string[] = [];

    vi.stubGlobal("WebSocket", FakeWebSocket as unknown as typeof WebSocket);
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = String(input);
        const method = (init?.method ?? "GET").toUpperCase();
        if (url === "/api/artifacts" || url.startsWith("/api/artifacts?")) {
          return jsonResponse({ artifacts: spaces });
        }
        const contentMatch = url.match(/^\/api\/artifacts\/([^/]+)\/content$/);
        if (contentMatch) {
          return new Response(SAMPLE_HTML, {
            status: 200,
            headers: { "content-type": "text/html; charset=utf-8" },
          });
        }
        const openMatch = url.match(/^\/api\/artifacts\/([^/]+)\/open$/);
        if (openMatch && method === "POST") {
          const id = openMatch[1]!;
          spaces = spaces.map((item) =>
            item.id === id ? { ...item, lastOpenedAt: "2026-12-30T11:00:00.000Z" } : item,
          );
          return jsonResponse({ artifact: spaces.find((item) => item.id === id) });
        }
        const stateMatch = url.match(/^\/api\/artifacts\/([^/]+)\/state$/);
        if (stateMatch && method === "GET") {
          return jsonResponse({ artifactId: stateMatch[1], state: {}, updatedAt: null });
        }
        const itemMatch = url.match(/^\/api\/artifacts\/([^/]+)$/);
        if (itemMatch && method === "PATCH") {
          const id = itemMatch[1]!;
          const parsed: unknown =
            typeof init?.body === "string" ? JSON.parse(init.body) : null;
          if (isRecord(parsed)) {
            patchCalls.push({ id, body: parsed });
            spaces = spaces.map((item) =>
              item.id === id
                ? {
                    ...item,
                    ...(typeof parsed.title === "string" ? { title: parsed.title } : {}),
                    ...(typeof parsed.pinned === "boolean" ? { pinned: parsed.pinned } : {}),
                    ...(typeof parsed.icon === "string"
                      ? { icon: parsed.icon as ArtifactDto["icon"] }
                      : {}),
                  }
                : item,
            );
          }
          return jsonResponse({ artifact: spaces.find((item) => item.id === id) });
        }
        if (itemMatch && method === "DELETE") {
          const id = itemMatch[1]!;
          deleteCalls.push(id);
          spaces = spaces.filter((item) => item.id !== id);
          return new Response(null, { status: 204 });
        }
        return (
          commonShellRouteResponse(url) ??
          jsonResponse({ error: { message: "not found" } }, 404)
        );
      }),
    );

    render(
      <LocaleProvider>
        <Shell
          session={{ authenticated: true, owner: { id: 1, createdAt: NOW } }}
          onSignOut={async () => undefined}
        />
      </LocaleProvider>,
    );

    await screen.findByTestId("chat-composer");
    await waitFor(() =>
      expect(screen.getAllByTestId("rail-pinned-space")).toHaveLength(2),
    );

    const getPinnedById = (id: string) =>
      screen
        .getAllByTestId("rail-pinned-space")
        .find((el) => el.getAttribute("data-space-id") === id)!;

    // 1. Right-click Alpha -> Open opens the full-canvas SpaceWorkspace.
    fireEvent.contextMenu(getPinnedById("space-alpha"), { clientX: 40, clientY: 480 });
    const menu = await screen.findByTestId("rail-pinned-space-menu");
    expect(within(menu).getByTestId("rail-space-menu-open").textContent).toContain("打开");
    expect(within(menu).getByTestId("rail-space-menu-rename").textContent).toContain("重命名");
    expect(within(menu).getByTestId("rail-space-menu-icon").textContent).toContain("更改图标");
    expect(within(menu).getByTestId("rail-space-menu-pin").textContent).toContain("移到资源库");
    expect(within(menu).getByTestId("rail-space-menu-delete").textContent).toContain("删除");

    fireEvent.click(within(menu).getByTestId("rail-space-menu-open"));
    const workspace = await screen.findByTestId("space-workspace");
    expect(workspace.getAttribute("data-artifact-id")).toBe("space-alpha");

    // 2. Right-click Alpha -> Rename updates title via PATCH.
    fireEvent.contextMenu(getPinnedById("space-alpha"), { clientX: 40, clientY: 480 });
    fireEvent.click(await screen.findByTestId("rail-space-menu-rename"));
    const renameInput = (await screen.findByTestId("rename-space-input")) as HTMLInputElement;
    fireEvent.change(renameInput, { target: { value: "Alpha 总览" } });
    fireEvent.click(screen.getByTestId("rename-space-submit"));
    await waitFor(() =>
      expect(patchCalls).toContainEqual({
        id: "space-alpha",
        body: { title: "Alpha 总览" },
      }),
    );
    await waitFor(() =>
      expect(screen.getByTestId("space-workspace-title").textContent).toBe("Alpha 总览"),
    );

    // 3. Right-click Alpha -> Change icon updates icon via PATCH.
    fireEvent.contextMenu(getPinnedById("space-alpha"), { clientX: 40, clientY: 480 });
    fireEvent.click(await screen.findByTestId("rail-space-menu-icon"));
    fireEvent.click(await screen.findByTestId("space-icon-option-rocket"));
    fireEvent.click(screen.getByTestId("change-space-icon-submit"));
    await waitFor(() =>
      expect(patchCalls).toContainEqual({
        id: "space-alpha",
        body: { icon: "rocket" },
      }),
    );

    // 4. Right-click Alpha -> Move to Library unpins it from Rail (keeping Beta).
    fireEvent.contextMenu(getPinnedById("space-alpha"), { clientX: 40, clientY: 480 });
    fireEvent.click(await screen.findByTestId("rail-space-menu-pin"));
    await waitFor(() =>
      expect(patchCalls).toContainEqual({
        id: "space-alpha",
        body: { pinned: false },
      }),
    );
    await waitFor(() => {
      const remaining = screen
        .getAllByTestId("rail-pinned-space")
        .map((el) => el.getAttribute("data-space-id"));
      expect(remaining).toEqual(["space-beta"]);
    });

    // 5. Right-click Beta -> Delete prompts confirmation and deletes via DELETE.
    fireEvent.contextMenu(getPinnedById("space-beta"), { clientX: 40, clientY: 480 });
    fireEvent.click(await screen.findByTestId("rail-space-menu-delete"));
    fireEvent.click(await screen.findByTestId("rail-space-delete-dialog-confirm"));
    await waitFor(() => expect(deleteCalls).toEqual(["space-beta"]));
    await waitFor(() => expect(screen.queryAllByTestId("rail-pinned-space")).toHaveLength(0));
  });
});
