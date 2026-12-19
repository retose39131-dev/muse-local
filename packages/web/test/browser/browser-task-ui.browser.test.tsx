import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { page } from "vitest/browser";
import type { BrowserStateDto, MainChatStateResponse, RunDto } from "@muse/shared";
import { LocaleProvider } from "../../src/lib/i18n";
import { MainChatView } from "../../src/components/views/main-chat-view";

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

function renderChat() {
  return render(
    <LocaleProvider>
      <MainChatView threadId="main" />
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
  it("shows the chat card and docked Live Browser while a browser Run is active, and reopens from the card", async () => {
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

    const panel = await screen.findByTestId("browser-panel");
    expect(panel.getAttribute("data-mode")).toBe("docked");
    expect(screen.getAllByTestId("browser-panel")).toHaveLength(1);
    expect(panel.textContent).toContain("提交抽奖搜索");
    expect(panel.textContent).toContain("nodeseek.com");
    expect(screen.getByTestId("browser-stop-run")).toBeTruthy();
    const rect = panel.getBoundingClientRect();
    expect(rect.width).toBeGreaterThan(250);
    expect(Math.abs(rect.right - window.innerWidth)).toBeLessThan(2);

    fireEvent.click(screen.getByTestId("browser-panel-close"));
    await waitFor(() => expect(screen.queryByTestId("browser-panel")).toBeNull());
    expect(screen.getByTestId("browser-task-card")).toBeTruthy();

    fireEvent.click(screen.getByTestId("browser-task-card-open"));
    await waitFor(() =>
      expect(screen.getByTestId("browser-panel").getAttribute("data-mode")).toBe(
        "modal",
      ),
    );
    expect(screen.getAllByTestId("browser-panel")).toHaveLength(1);

    fireEvent.click(screen.getByTestId("browser-panel-close"));
    await waitFor(() => expect(screen.queryByTestId("browser-panel")).toBeNull());
    expect(screen.getByTestId("browser-task-card")).toBeTruthy();

    fireEvent.click(screen.getByTestId("browser-task-card-open"));
    await waitFor(() =>
      expect(screen.getByTestId("browser-panel").getAttribute("data-mode")).toBe(
        "modal",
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
    await waitFor(() =>
      expect(screen.queryByTestId("browser-task-card")).toBeNull(),
    );
    await waitFor(() => expect(screen.queryByTestId("browser-panel")).toBeNull());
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
