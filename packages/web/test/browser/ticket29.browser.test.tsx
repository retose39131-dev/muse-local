import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { page } from "vitest/browser";
import type { MainChatStateResponse, ThreadDto } from "@muse/shared";
import { LocaleProvider } from "../../src/lib/i18n";
import {
  KEEP_PANEL_STORAGE_KEY,
  SHOW_ARCHIVED_STORAGE_KEY,
} from "../../src/hooks/use-sidebar-preferences";
import { MainChatView } from "../../src/components/views/main-chat-view";
import { Shell } from "../../src/components/shell";

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(body === null ? null : JSON.stringify(body), {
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

  emit(payload: unknown) {
    this.onmessage?.({ data: JSON.stringify(payload) });
  }
}

const BROWSER_STATE = {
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
};

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  FakeWebSocket.instances = [];
  window.localStorage.clear();
  window.history.replaceState({}, "", "/");
  void page.viewport(1280, 900);
});

describe("Ticket 29 Main Chat visual alignment in a real browser", () => {
  it("renders a 58px glass composer without mic, a Stop button, date separators and persisted quick options", async () => {
    await page.viewport(1280, 900);
    FakeWebSocket.instances = [];
    vi.stubGlobal("WebSocket", FakeWebSocket as unknown as typeof WebSocket);
    const calls: Array<{ method: string; url: string }> = [];
    const today = new Date();
    const earlier = new Date(today.getTime() - 2 * 24 * 60 * 60 * 1000);
    const state: MainChatStateResponse = {
      thread: {
        id: "main",
        kind: "main",
        title: "主聊天",
        pinned: false,
        titleManuallySet: false,
        archived: false,
        lastReadAt: null,
        unreadCount: 0,
        createdAt: earlier.toISOString(),
        updatedAt: today.toISOString(),
      },
      messages: [
        {
          id: 1,
          threadId: "main",
          role: "owner",
          content: "推荐一下链接",
          status: "complete",
          runId: "run-1",
          inputTokens: 10,
          outputTokens: 2,
          options: [],
          selectedOption: null,
          selectedOptionAt: null,
          replyToMessageId: null,
          replyTo: null,
          reactions: [],
          createdAt: earlier.toISOString(),
          updatedAt: earlier.toISOString(),
        },
        {
          id: 2,
          threadId: "main",
          role: "assistant",
          content: "你选哪个？",
          status: "complete",
          runId: "run-1",
          inputTokens: 20,
          outputTokens: 8,
          options: [
            { label: "买 RackNerd", sendText: "买 RackNerd 1GB" },
            { label: "等补货", sendText: "等 GreenCloud 补货" },
          ],
          selectedOption: "等 GreenCloud 补货",
          selectedOptionAt: today.toISOString(),
          replyToMessageId: null,
          replyTo: null,
          reactions: [{ emoji: "👍", createdAt: today.toISOString() }],
          createdAt: today.toISOString(),
          updatedAt: today.toISOString(),
        },
      ],
      activeRun: {
        id: "run-1",
        threadId: "main",
        title: "推荐链接",
        summary: null,
        status: "running",
        triggerMessageId: 1,
        routineId: null,
        error: null,
        inputTokens: 30,
        outputTokens: 10,
        createdAt: earlier.toISOString(),
        startedAt: earlier.toISOString(),
        completedAt: null,
        steps: [],
      },
      latestRun: null,
      approvals: [],
      artifacts: [],
    };
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = String(input);
        const method = init?.method ?? "GET";
        calls.push({ method, url });
        if (url === "/api/threads/main") return jsonResponse(state);
        if (url.startsWith("/api/browser/state")) return jsonResponse(BROWSER_STATE);
        if (url === "/api/runs/run-1/cancel" && method === "POST") {
          return jsonResponse({ ...state.activeRun, status: "cancelled" });
        }
        return jsonResponse({ error: { message: "not found" } }, 404);
      }),
    );
    render(
      <LocaleProvider>
        <MainChatView threadId="main" />
      </LocaleProvider>,
    );
    await screen.findByText("你选哪个？");

    const form = screen.getByTestId("chat-composer-form");
    expect(Math.round(form.getBoundingClientRect().height)).toBe(58);
    expect(screen.queryByLabelText(/语音/)).toBeNull();
    expect(screen.queryByText(/沙箱隔离执行/)).toBeNull();
    expect(screen.getByTestId("composer-stop-run")).toBeTruthy();

    const options = screen.getAllByTestId("quick-option");
    const selected = options[1]!;
    expect(selected.getAttribute("data-selected")).toBe("true");
    const selectedStyle = getComputedStyle(selected);
    expect(selectedStyle.borderTopWidth).toBe("2px");
    expect(selectedStyle.borderTopStyle).toBe("solid");
    expect((options[0] as HTMLButtonElement).disabled).toBe(true);
    fireEvent.click(options[0]!);
    expect(calls.some((call) => call.url.includes("selected-option"))).toBe(false);

    const separators = screen.getAllByTestId("date-separator");
    expect(separators.length).toBe(2);
    expect(separators[separators.length - 1]!.textContent).toContain("今天");
    expect(screen.getByTestId("message-reaction-pill").textContent).toContain("👍");
    expect(screen.queryByTestId("message-token-stats")).toBeNull();

    fireEvent.click(screen.getByTestId("composer-stop-run"));
    await waitFor(() =>
      expect(
        calls.some(
          (call) => call.method === "POST" && call.url === "/api/runs/run-1/cancel",
        ),
      ).toBe(true),
    );
  });
});

describe("Ticket 29 Shell unread state and sidebar preferences in a real browser", () => {
  it("shows rail and row unread indicators, marks read on open and persists sidebar preferences", async () => {
    await page.viewport(1280, 900);
    FakeWebSocket.instances = [];
    vi.stubGlobal("WebSocket", FakeWebSocket as unknown as typeof WebSocket);
    const now = "2026-12-18T10:00:00.000Z";
    const mainThread: ThreadDto = {
      id: "main",
      kind: "main",
      title: "主聊天",
      pinned: false,
      titleManuallySet: false,
      archived: false,
      lastReadAt: null,
      unreadCount: 0,
      createdAt: now,
      updatedAt: now,
    };
    let sideThread: ThreadDto = {
      id: "side-1",
      kind: "side",
      title: "甜点计划",
      pinned: false,
      titleManuallySet: true,
      archived: false,
      lastReadAt: null,
      unreadCount: 2,
      createdAt: now,
      updatedAt: now,
    };
    const archivedThread: ThreadDto = {
      ...sideThread,
      id: "side-2",
      title: "旧话题",
      archived: true,
      unreadCount: 0,
    };
    const calls: Array<{ method: string; url: string }> = [];
    const emptyState = (thread: ThreadDto): MainChatStateResponse => ({
      thread,
      messages: [
        {
          id: 1,
          threadId: thread.id,
          role: "owner",
          content: "你好",
          status: "complete",
          runId: null,
          inputTokens: 0,
          outputTokens: 0,
          options: [],
          selectedOption: null,
          selectedOptionAt: null,
          replyToMessageId: null,
          replyTo: null,
          reactions: [],
          createdAt: now,
          updatedAt: now,
        },
      ],
      activeRun: null,
      latestRun: null,
      approvals: [],
      artifacts: [],
    });
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = String(input);
        const method = init?.method ?? "GET";
        calls.push({ method, url });
        if (url.startsWith("/api/threads?archived=all")) {
          return jsonResponse({ threads: [mainThread, sideThread, archivedThread] });
        }
        if (url === "/api/threads/main") return jsonResponse(emptyState(mainThread));
        if (url === "/api/threads/side-1") return jsonResponse(emptyState(sideThread));
        if (url === "/api/threads/side-1/read" && method === "POST") {
          sideThread = {
            ...sideThread,
            unreadCount: 0,
            lastReadAt: "2026-12-18T12:00:00.000Z",
          };
          return jsonResponse({ thread: sideThread });
        }
        if (url.startsWith("/api/browser/state")) return jsonResponse(BROWSER_STATE);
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
        if (url === "/api/assistant/profile") {
          return jsonResponse({
            profile: {
              name: "Phoenix",
              locale: "zh-CN",
              avatar: { kind: "preset", preset: "phoenix", url: null },
              updatedAt: now,
            },
          });
        }
        if (url === "/api/assistant/status") {
          return jsonResponse({
            status: "connected",
            profile: {
              name: "Phoenix",
              locale: "zh-CN",
              avatar: { kind: "preset", preset: "phoenix", url: null },
              updatedAt: now,
            },
            activeRunCount: 0,
            pendingApprovalCount: 0,
            updatedAt: now,
          });
        }
        if (url === "/api/artifacts" || url.startsWith("/api/artifacts?")) {
          return jsonResponse({ artifacts: [] });
        }
        if (url === "/api/approvals" || url.startsWith("/api/approvals?")) {
          return jsonResponse({ approvals: [] });
        }
        if (url === "/api/system-files") return jsonResponse({ files: [] });
        if (url === "/api/routines") return jsonResponse({ routines: [] });
        return jsonResponse({ error: { message: "not found" } }, 404);
      }),
    );
    render(
      <LocaleProvider>
        <Shell
          session={{
            authenticated: true,
            owner: { id: 1, createdAt: now },
          }}
          onSignOut={async () => undefined}
        />
      </LocaleProvider>,
    );

    await waitFor(() => expect(screen.getByTestId("rail-chat-badge")).toBeTruthy());
    const sideRow = screen
      .getByText("甜点计划")
      .closest('[data-testid="side-chat-item"]') as HTMLElement;
    expect(sideRow.getAttribute("data-unread")).toBe("true");
    expect(within(sideRow).getByTestId("side-chat-unread-dot")).toBeTruthy();
    expect(
      Number(getComputedStyle(within(sideRow).getByTestId("side-chat-title")).fontWeight),
    ).toBeGreaterThanOrEqual(600);

    fireEvent.click(within(sideRow).getByTestId("side-chat-select"));
    await waitFor(() =>
      expect(
        calls.some(
          (call) =>
            call.method === "POST" && call.url === "/api/threads/side-1/read",
        ),
      ).toBe(true),
    );
    await waitFor(() => expect(screen.queryByTestId("rail-chat-badge")).toBeNull());
    expect(screen.queryByTestId("side-chat-unread-dot")).toBeNull();

    // Persisted keep-panel and show-archived preferences.
    fireEvent.click(screen.getByTestId("side-chat-options"));
    fireEvent.click(await screen.findByTestId("side-chat-options-keep"));
    expect(window.localStorage.getItem(KEEP_PANEL_STORAGE_KEY)).toBe("true");
    fireEvent.click(screen.getByTestId("side-chat-options"));
    fireEvent.click(await screen.findByTestId("side-chat-options-archived"));
    expect(window.localStorage.getItem(SHOW_ARCHIVED_STORAGE_KEY)).toBe("true");
    expect(screen.getByTestId("sidebar").getAttribute("data-collapsed")).toBe(
      "false",
    );
  });
});
