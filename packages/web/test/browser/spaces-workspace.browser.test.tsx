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
        return jsonResponse({ error: { message: "not found" } }, 404);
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
    expect(frame.getAttribute("sandbox")).toBe("allow-scripts");
    await waitFor(() =>
      expect(frame.getAttribute("srcdoc")).toContain("data-muse-space-bridge"),
    );

    // 5. Space state bridge persists interactive state via PUT /api/artifacts/:id/state.
    const frameWindow = frame instanceof HTMLIFrameElement ? frame.contentWindow : null;
    window.dispatchEvent(
      new MessageEvent("message", {
        source: frameWindow,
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
});
