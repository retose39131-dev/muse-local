import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { page } from "vitest/browser";
import type { BrowserStateDto, MainChatStateResponse, RunDto } from "@muse/shared";
import { LocaleProvider } from "../../src/lib/i18n";
import { MainChatView } from "../../src/components/views/main-chat-view";
import { Shell } from "../../src/components/shell";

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

  emit(payload: unknown) {
    this.onmessage?.({ data: JSON.stringify(payload) });
  }
}

class FakeRfb {
  static instances: FakeRfb[] = [];
  viewOnly = true;
  listeners = new Map<string, () => void>();
  constructor(
    public target: HTMLElement,
    public url: string,
  ) {
    FakeRfb.instances.push(this);
  }
  addEventListener(name: string, callback: () => void) {
    this.listeners.set(name, callback);
  }
  clipboardPasteFrom() {
    // Not needed for browser UI rendering assertions.
  }
  disconnect() {
    // No-op in browser tests.
  }
}

vi.mock("@novnc/novnc", () => ({ default: FakeRfb }));

const NOW = "2026-12-18T10:00:00.000Z";

function browserState(overrides: Partial<BrowserStateDto> = {}): BrowserStateDto {
  return {
    available: true,
    availability: "ready",
    activeRunId: "run-1",
    activeThreadId: "main",
    url: "https://nodeseek.com/t/1",
    title: "NodeSeek",
    takeoverLocked: false,
    takeoverThreadId: null,
    takeoverRunId: null,
    tabs: [
      {
        runId: "run-1",
        threadId: "main",
        url: "https://nodeseek.com/t/1",
        title: "NodeSeek",
      },
    ],
    vncPath: "/api/browser/vnc",
    ...overrides,
  };
}

function activeRun(): RunDto {
  return {
    id: "run-1",
    threadId: "main",
    title: "提交抽奖搜索",
    activitySummary: null,
    statusPhrase: "正在浏览网页",
    summary: null,
    status: "running",
    triggerMessageId: 1,
    routineId: null,
    runKind: "chat",
    error: null,
    inputTokens: 10,
    outputTokens: 5,
    createdAt: NOW,
    startedAt: NOW,
    completedAt: null,
    steps: [
      {
        id: 1,
        runId: "run-1",
        stepIndex: 0,
        kind: "tool",
        status: "running",
        toolName: "browser_navigate",
        toolCallId: "call-1",
        detail: null,
        output: null,
        error: null,
        iconKind: "browser",
        subagentIndex: null,
        subagentLabel: null,
        browserSnapshot: null,
        startedAt: NOW,
        completedAt: null,
        durationMs: null,
      },
    ],
  };
}

function threadState(run: RunDto | null): MainChatStateResponse {
  return {
    thread: {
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
    },
    messages: [
      {
        id: 1,
        threadId: "main",
        role: "owner",
        content: "提交抽奖搜索",
        status: "complete",
        runId: run?.id ?? null,
        inputTokens: 0,
        outputTokens: 0,
        options: [],
        selectedOption: null,
        selectedOptionAt: null,
        replyToMessageId: null,
        replyTo: null,
        reactions: [],
        createdAt: NOW,
        updatedAt: NOW,
      },
    ],
    activeRun: run,
    latestRun: run,
    approvals: [],
    artifacts: [],
  };
}

function stubChat(
  run: RunDto | null,
  browser: BrowserStateDto,
  calls: Array<{ method: string; url: string }> = [],
) {
  vi.stubGlobal("WebSocket", FakeWebSocket as unknown as typeof WebSocket);
  vi.stubGlobal(
    "fetch",
    vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      const method = init?.method ?? "GET";
      calls.push({ method, url });
      if (url === "/api/threads/main") return jsonResponse(threadState(run));
      if (url.startsWith("/api/browser/state")) return jsonResponse({ browser });
      if (url === "/api/runs/run-1/cancel" && method === "POST") {
        return jsonResponse({ ...activeRun(), status: "cancelled" });
      }
      return jsonResponse({ error: { message: "not found" } }, 404);
    }),
  );
}

function renderChat(
  overrides: {
    browserOpenNonce?: number;
    onBrowserOpenNonceConsumed?: () => void;
  } = {},
) {
  return render(
    <LocaleProvider>
      <MainChatView threadId="main" {...overrides} />
    </LocaleProvider>,
  );
}

afterEach(async () => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  FakeWebSocket.instances = [];
  FakeRfb.instances = [];
  window.localStorage.clear();
  await page.viewport(1280, 900);
});

describe("Browser task UI in a real browser", () => {
  it("shows only the compact chat card until opened, then docks the Live Browser and reopens from the card", async () => {
    await page.viewport(1440, 710);
    const calls: Array<{ method: string; url: string }> = [];
    stubChat(activeRun(), browserState(), calls);
    renderChat();

    const card = await screen.findByTestId("browser-task-card");
    expect(card.textContent).toContain("浏览器");
    expect(card.textContent).toContain("正在工作 · nodeseek.com");
    expect(screen.getByTestId("browser-task-card-open").textContent).toContain(
      "打开浏览器",
    );
    expect(screen.getByTestId("browser-task-card-thumbnail")).toBeTruthy();
    const cardRect = card.getBoundingClientRect();
    expect(cardRect.width).toBeLessThanOrEqual(340);
    expect(cardRect.width).toBeGreaterThan(200);
    // A live browser session never auto-opens the docked panel.
    expect(screen.queryByTestId("browser-panel")).toBeNull();

    fireEvent.click(screen.getByTestId("browser-task-card-open"));
    const panel = await screen.findByTestId("browser-panel");
    expect(panel.getAttribute("data-mode")).toBe("docked");
    expect(screen.getAllByTestId("browser-panel")).toHaveLength(1);
    expect(screen.getByTestId("browser-run-context").textContent).toBe("提交抽奖搜索");
    expect(screen.getByTestId("browser-run-subtitle").textContent).toBe(
      "正在工作 · nodeseek.com",
    );
    expect(panel.textContent).not.toContain("实时浏览器");
    expect(panel.textContent).not.toContain("仅查看");
    expect(screen.getByTestId("browser-takeover").textContent).toContain(
      "控制浏览器",
    );
    expect(screen.queryByTestId("browser-control-hint")).toBeNull();
    expect(screen.queryByTestId("browser-mode-badge")).toBeNull();
    expect(screen.getByTestId("browser-stop-run")).toBeTruthy();
    const rect = panel.getBoundingClientRect();
    expect(rect.width).toBeGreaterThanOrEqual(480);
    expect(rect.width).toBeLessThanOrEqual(721);
    expect(Math.abs(rect.right - window.innerWidth)).toBeLessThan(2);

    fireEvent.click(screen.getByTestId("browser-panel-close"));
    await waitFor(() => expect(screen.queryByTestId("browser-panel")).toBeNull());
    expect(screen.getByTestId("browser-task-card")).toBeTruthy();

    // Desktop card click reopens the docked panel, not a modal.
    fireEvent.click(screen.getByTestId("browser-task-card-open"));
    await waitFor(() =>
      expect(screen.getByTestId("browser-panel").getAttribute("data-mode")).toBe(
        "docked",
      ),
    );
    expect(screen.getAllByTestId("browser-panel")).toHaveLength(1);

    // The expand action still switches the docked panel into a modal.
    fireEvent.click(screen.getByTestId("browser-toggle-modal"));
    await waitFor(() =>
      expect(screen.getByTestId("browser-panel").getAttribute("data-mode")).toBe(
        "modal",
      ),
    );
    fireEvent.click(screen.getByTestId("browser-panel-close"));
    await waitFor(() =>
      expect(screen.getByTestId("browser-panel").getAttribute("data-mode")).toBe(
        "docked",
      ),
    );

    fireEvent.click(screen.getByTestId("browser-stop-run"));
    await waitFor(() =>
      expect(
        calls.some(
          (call) =>
            call.method === "POST" && call.url === "/api/runs/run-1/cancel",
        ),
      ).toBe(true),
    );
    // The Browser Session outlives the Run: the idle card and panel remain.
    await waitFor(() =>
      expect(screen.getByTestId("browser-task-card").textContent).toContain(
        "提交抽奖搜索",
      ),
    );
    expect(screen.getByTestId("browser-panel").getAttribute("data-mode")).toBe(
      "docked",
    );
    expect(screen.getByTestId("browser-run-subtitle").textContent).toBe(
      "已就绪 · nodeseek.com",
    );

    // When idle destruction makes the browser unavailable, both disappear.
    FakeWebSocket.instances.at(-1)?.emit({
      type: "browser.updated",
      threadId: "main",
      browser: browserState({
        available: false,
        availability: "browser_error",
        activeRunId: null,
        activeThreadId: null,
        tabs: [],
      }),
    });
    await waitFor(() =>
      expect(screen.queryByTestId("browser-task-card")).toBeNull(),
    );
    await waitFor(() => expect(screen.queryByTestId("browser-panel")).toBeNull());

    // A new session starts closed again: the previous open state must not linger.
    FakeWebSocket.instances.at(-1)?.emit({
      type: "browser.updated",
      threadId: "main",
      browser: browserState(),
    });
    await screen.findByTestId("browser-task-card");
    expect(screen.queryByTestId("browser-panel")).toBeNull();
    fireEvent.click(screen.getByTestId("browser-task-card-open"));
    await waitFor(() =>
      expect(screen.getByTestId("browser-panel").getAttribute("data-mode")).toBe(
        "docked",
      ),
    );
  });

  it("shows the idle Browser Session card after a completed Run and only opens the panel on click", async () => {
    await page.viewport(1440, 710);
    const completed: RunDto = {
      ...activeRun(),
      id: "run-1",
      status: "completed",
      statusPhrase: null,
      completedAt: NOW,
    };
    stubChat(completed, browserState());
    renderChat();

    const card = await screen.findByTestId("browser-task-card");
    expect(card.textContent).toContain("提交抽奖搜索");
    expect(screen.getByTestId("browser-task-card-subtitle").textContent).toBe(
      "提交抽奖搜索",
    );
    expect(screen.queryByTestId("browser-panel")).toBeNull();

    fireEvent.click(screen.getByTestId("browser-task-card-open"));
    const panel = await screen.findByTestId("browser-panel");
    expect(panel.getAttribute("data-mode")).toBe("docked");
    expect(screen.getByTestId("browser-run-context").textContent).toBe("提交抽奖搜索");
    expect(screen.getByTestId("browser-run-subtitle").textContent).toBe(
      "已就绪 · nodeseek.com",
    );
  });

  it("defers a settings Open Live Browser request until browser state loads and docks on desktop", async () => {
    await page.viewport(1440, 710);
    stubChat(activeRun(), browserState());
    const onConsumed = vi.fn();
    renderChat({ browserOpenNonce: 1, onBrowserOpenNonceConsumed: onConsumed });

    await screen.findByTestId("browser-task-card");
    const panel = await screen.findByTestId("browser-panel");
    expect(panel.getAttribute("data-mode")).toBe("docked");
    expect(onConsumed).toHaveBeenCalledTimes(1);
  });

  it("opens the modal unavailable view from the settings request when no browser session exists", async () => {
    await page.viewport(1440, 710);
    stubChat(
      null,
      browserState({
        available: false,
        availability: "sandbox_not_configured",
        detail: "Sandbox URL is not configured.",
        activeRunId: null,
        activeThreadId: null,
        tabs: [],
        url: "",
        title: "",
      }),
    );
    renderChat({ browserOpenNonce: 1 });

    await screen.findByText("提交抽奖搜索");
    const panel = await screen.findByTestId("browser-panel");
    expect(panel.getAttribute("data-mode")).toBe("modal");
    expect(screen.getByTestId("browser-unavailable-reason").textContent).toContain(
      "沙箱浏览器未配置",
    );
  });

  it("does not render the browser card or docked panel on an idle thread", async () => {
    await page.viewport(1440, 710);
    stubChat(
      null,
      browserState({ activeRunId: null, activeThreadId: null, tabs: [] }),
    );
    renderChat();

    await screen.findByText("提交抽奖搜索");
    await new Promise((resolve) => setTimeout(resolve, 120));
    expect(screen.queryByTestId("browser-panel")).toBeNull();
    expect(screen.queryByTestId("browser-task-card")).toBeNull();
  });

  it("opens the modal panel from the card on mobile without mounting a docked panel", async () => {
    await page.viewport(390, 844);
    stubChat(activeRun(), browserState());
    renderChat();

    await screen.findByTestId("browser-task-card");
    expect(screen.queryByTestId("browser-panel")).toBeNull();

    fireEvent.click(screen.getByTestId("browser-task-card-open"));
    await waitFor(() =>
      expect(screen.getByTestId("browser-panel").getAttribute("data-mode")).toBe(
        "modal",
      ),
    );
    expect(screen.getAllByTestId("browser-panel")).toHaveLength(1);

    fireEvent.click(screen.getByTestId("browser-panel-close"));
    await waitFor(() => expect(screen.queryByTestId("browser-panel")).toBeNull());
  });

  it("shows the unavailable reason when opening the panel from the card on mobile", async () => {
    await page.viewport(390, 844);
    stubChat(
      activeRun(),
      browserState({
        available: false,
        availability: "sandbox_not_configured",
        detail: "Sandbox URL is not configured.",
        activeRunId: null,
        activeThreadId: null,
        tabs: [],
        url: "",
        title: "",
      }),
    );
    renderChat();

    const card = await screen.findByTestId("browser-task-card");
    expect(card.getAttribute("data-unavailable")).toBe("true");
    expect(card.textContent).toContain("浏览器不可用");
    expect(screen.queryByTestId("browser-panel")).toBeNull();

    fireEvent.click(screen.getByTestId("browser-task-card-open"));
    const unavailable = await screen.findByTestId("browser-unavailable");
    expect(unavailable.getAttribute("data-availability")).toBe(
      "sandbox_not_configured",
    );
    expect(screen.getByTestId("browser-panel").getAttribute("data-mode")).toBe(
      "modal",
    );
    expect(screen.getByTestId("browser-unavailable-reason").textContent).toContain(
      "沙箱浏览器未配置",
    );
    expect(screen.queryByTestId("browser-vnc-viewport")).toBeNull();
  });
});

describe("Assistant drawer over docked Live Browser in a real browser", () => {
  it("overlays the drawer on top of the docked browser panel and restores it on close", async () => {
    await page.viewport(1440, 900);
    FakeWebSocket.instances = [];
    vi.stubGlobal("WebSocket", FakeWebSocket as unknown as typeof WebSocket);
    const now = "2026-12-18T10:00:00.000Z";
    const thread = {
      id: "main",
      kind: "main" as const,
      title: "主聊天",
      pinned: false,
      titleManuallySet: false,
      archived: false,
      lastReadAt: null,
      unreadCount: 0,
      createdAt: now,
      updatedAt: now,
    };
    const profile = {
      name: "Phoenix",
      locale: "zh-CN",
      avatar: { kind: "preset" as const, preset: "phoenix", url: null },
      updatedAt: now,
    };
    const run = activeRun();
    const state: MainChatStateResponse = {
      thread,
      messages: [],
      activeRun: run,
      latestRun: run,
      approvals: [],
      artifacts: [],
    };
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL) => {
        const url = String(input);
        if (url.startsWith("/api/threads?archived=all")) {
          return jsonResponse({ threads: [thread] });
        }
        if (url === "/api/threads/main") return jsonResponse(state);
        if (url.startsWith("/api/browser/state")) {
          return jsonResponse({ browser: browserState() });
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
        if (url === "/api/assistant/profile") {
          return jsonResponse({ profile });
        }
        if (url === "/api/assistant/status") {
          return jsonResponse({
            status: "connected",
            profile,
            activeRunCount: 1,
            pendingApprovalCount: 0,
            updatedAt: now,
          });
        }
        if (url === "/api/assistant/soul") {
          return jsonResponse({ soulMarkdown: "# SOUL", updatedAt: now });
        }
        if (url === "/api/artifacts" || url.startsWith("/api/artifacts?")) {
          return jsonResponse({ artifacts: [] });
        }
        if (url === "/api/approvals" || url.startsWith("/api/approvals?")) {
          return jsonResponse({ approvals: [] });
        }
        if (url === "/api/system-files") return jsonResponse({ files: [] });
        if (url === "/api/routines") return jsonResponse({ routines: [] });
        if (url.startsWith("/api/activities")) {
          return jsonResponse({ groups: [] });
        }
        if (url === "/api/sentinel/policies") {
          return jsonResponse({ policies: [] });
        }
        if (url === "/api/connectors") {
          return jsonResponse({ connectors: [], permissions: {} });
        }
        if (url === "/api/connectors/mcp") {
          return jsonResponse({ servers: [] });
        }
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
    await screen.findByTestId("browser-task-card");
    expect(screen.queryByTestId("browser-panel")).toBeNull();
    window.dispatchEvent(new CustomEvent("muse-open-browser"));
    const panel = await screen.findByTestId("browser-panel");
    expect(panel.getAttribute("data-mode")).toBe("docked");
    const dockedWidth = panel.getBoundingClientRect().width;

    fireEvent.click(await screen.findByTestId("floating-assistant-avatar"));
    const drawer = await screen.findByTestId("assistant-drawer");
    await waitFor(() =>
      expect(drawer.getAttribute("data-open")).toBe("true"),
    );
    expect(drawer.getAttribute("data-overlay")).toBe("true");
    expect(getComputedStyle(drawer).position).toBe("fixed");
    await waitFor(() =>
      expect(
        Math.abs(drawer.getBoundingClientRect().right - window.innerWidth),
      ).toBeLessThan(2),
    );
    await waitFor(() =>
      expect(
        Math.abs(panel.getBoundingClientRect().width - dockedWidth),
      ).toBeLessThan(2),
    );

    fireEvent.click(screen.getByTestId("assistant-drawer-close"));
    await waitFor(() =>
      expect(drawer.getAttribute("data-open")).toBe("false"),
    );
    expect(screen.getByTestId("browser-panel").getAttribute("data-mode")).toBe(
      "docked",
    );
  });
});
