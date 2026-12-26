import { StrictMode, useState } from "react";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { page, userEvent } from "vitest/browser";
import { Clock, Pin } from "lucide-react";
import type { ChatMessageDto, MainChatStateResponse, ThreadDto } from "@muse/shared";
import { LocaleProvider } from "../../src/lib/i18n";
import { FloatingMenu } from "../../src/components/ui/floating-menu";
import { Tooltip, TooltipProvider } from "../../src/components/ui/tooltip";
import { Switch } from "../../src/components/ui/switch";
import { EmojiPicker } from "../../src/components/ui/emoji-picker";
import { ModalDialog } from "../../src/components/ui/modal-dialog";
import { StatusDrawer } from "../../src/components/common/status-drawer";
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
}

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  FakeWebSocket.instances = [];
  window.localStorage.clear();
  window.history.replaceState({}, "", "/");
  void page.viewport(1280, 900);
});

describe("Ticket 04 Radix interaction primitives in a real browser", () => {
  it("navigates FloatingMenu with the keyboard and selects an item", async () => {
    const user = userEvent.setup();
    const onSelect = vi.fn();
    const onClose = vi.fn();
    render(
      <FloatingMenu
        position={{ x: 40, y: 40 }}
        items={[
          { id: "pin", label: "置顶", testId: "menu-pin" },
          { id: "delete", label: "删除", danger: true, testId: "menu-delete" },
        ]}
        onSelect={onSelect}
        onClose={onClose}
      />,
    );
    expect(await screen.findByRole("menu")).toBeTruthy();
    await user.keyboard("{ArrowDown}");
    await waitFor(() =>
      expect(document.activeElement).toBe(screen.getByTestId("menu-pin")),
    );
    await user.keyboard("{ArrowDown}");
    await waitFor(() =>
      expect(document.activeElement).toBe(screen.getByTestId("menu-delete")),
    );
    await user.keyboard("{ArrowUp}");
    await waitFor(() =>
      expect(document.activeElement).toBe(screen.getByTestId("menu-pin")),
    );
    await user.keyboard("{Enter}");
    expect(onSelect).toHaveBeenCalledWith("pin");
    await waitFor(() => expect(onClose).toHaveBeenCalled());
  });

  it("closes FloatingMenu on Escape without leaking to global shortcuts", async () => {
    const user = userEvent.setup();
    const onClose = vi.fn();
    const globalKeydown = vi.fn();
    window.addEventListener("keydown", globalKeydown);
    try {
      render(
        <FloatingMenu
          position={{ x: 40, y: 40 }}
          items={[{ id: "pin", label: "置顶", testId: "menu-pin" }]}
          onSelect={() => undefined}
          onClose={onClose}
        />,
      );
      await screen.findByRole("menu");
      await user.keyboard("{Escape}");
      await waitFor(() => expect(onClose).toHaveBeenCalled());
      expect(globalKeydown).not.toHaveBeenCalled();
    } finally {
      window.removeEventListener("keydown", globalKeydown);
    }
  });

  it("restores focus to the trigger when FloatingMenu closes", async () => {
    const user = userEvent.setup();
    const onSelect = vi.fn();
    function Harness() {
      const [position, setPosition] = useState<{ x: number; y: number } | null>(
        null,
      );
      return (
        <div>
          <button
            type="button"
            data-testid="menu-trigger"
            onClick={(event) => {
              const rect = event.currentTarget.getBoundingClientRect();
              setPosition({ x: rect.right, y: rect.bottom + 4 });
            }}
          >
            Open menu
          </button>
          <FloatingMenu
            position={position}
            items={[{ id: "pin", label: "置顶", testId: "menu-pin" }]}
            onSelect={onSelect}
            onClose={() => setPosition(null)}
          />
        </div>
      );
    }
    render(
      <StrictMode>
        <Harness />
      </StrictMode>,
    );
    const trigger = screen.getByTestId("menu-trigger");
    await user.click(trigger);
    await screen.findByRole("menu");
    await user.keyboard("{Escape}");
    await waitFor(() => expect(screen.queryByRole("menu")).toBeNull());
    await waitFor(() => expect(document.activeElement).toBe(trigger));

    await user.click(trigger);
    await screen.findByRole("menu");
    await user.keyboard("{ArrowDown}{Enter}");
    await waitFor(() => expect(onSelect).toHaveBeenCalledWith("pin"));
    await waitFor(() => expect(screen.queryByRole("menu")).toBeNull());
    await waitFor(() => expect(document.activeElement).toBe(trigger));
  });

  it("moves StatusDrawer tabs with arrow keys using Radix Tabs semantics", async () => {
    const user = userEvent.setup();
    function Harness() {
      const [tab, setTab] = useState(0);
      return (
        <StatusDrawer
          open
          onClose={() => undefined}
          ariaLabel="Assistant"
          dataTab={tab}
          closeLabel="Close"
          header={<h2>Phoenix</h2>}
          tabs={[
            { id: 0, label: "Activity", icon: Clock, testId: "assistant-tab-0" },
            { id: 1, label: "Approvals", icon: Pin, testId: "assistant-tab-1" },
          ]}
          activeTab={tab}
          onTabChange={setTab}
        >
          <div data-testid="tab-body">{tab}</div>
        </StatusDrawer>
      );
    }
    render(<Harness />);
    const first = screen.getByTestId("assistant-tab-0");
    first.focus();
    await user.keyboard("{ArrowRight}");
    await waitFor(() =>
      expect(
        screen.getByTestId("assistant-tab-1").getAttribute("aria-selected"),
      ).toBe("true"),
    );
    expect(screen.getByTestId("tab-body").textContent).toBe("1");
  });

  it("associates a focus-visible Tooltip with its trigger", async () => {
    render(
      <TooltipProvider>
        <Tooltip content="动态" side="right" testId="tooltip">
          <button type="button">Feed</button>
        </Tooltip>
      </TooltipProvider>,
    );
    const trigger = screen.getByRole("button", { name: "Feed" });
    trigger.focus();
    await waitFor(() => expect(trigger.getAttribute("aria-describedby")).toBeTruthy());
    const tooltip = await screen.findByRole("tooltip");
    expect(tooltip.textContent).toBe("动态");
    expect(tooltip.id).toBe(trigger.getAttribute("aria-describedby"));
    expect(screen.getByTestId("tooltip").className).toContain("bg-fill-blur-thick");
  });

  it("selects an EmojiPicker reaction and closes on Escape", async () => {
    const user = userEvent.setup();
    const onSelect = vi.fn();
    const onClose = vi.fn();
    render(
      <EmojiPicker
        position={{ x: 24, y: 32 }}
        onSelect={onSelect}
        onClose={onClose}
      />,
    );
    const picker = await screen.findByTestId("emoji-picker");
    expect(picker.getAttribute("role")).toBe("dialog");
    await user.click(screen.getByLabelText("👍"));
    expect(onSelect).toHaveBeenCalledWith("👍");
    await user.keyboard("{Escape}");
    await waitFor(() => expect(onClose).toHaveBeenCalled());
  });

  it("toggles Switch with keyboard Space and Enter", async () => {
    const user = userEvent.setup();
    function Harness() {
      const [checked, setChecked] = useState(false);
      return (
        <Switch
          checked={checked}
          onCheckedChange={setChecked}
          ariaLabel="启用"
          testId="switch"
        />
      );
    }
    render(<Harness />);
    const control = screen.getByRole("switch", { name: "启用" });
    control.focus();
    await user.keyboard(" ");
    await waitFor(() => expect(control.getAttribute("aria-checked")).toBe("true"));
    await user.keyboard("{Enter}");
    await waitFor(() => expect(control.getAttribute("aria-checked")).toBe("false"));
  });

  it("traps focus, closes on Escape and restores focus for ModalDialog", async () => {
    const user = userEvent.setup();
    function Harness() {
      const [open, setOpen] = useState(false);
      return (
        <div>
          <button type="button" data-testid="launch" onClick={() => setOpen(true)}>
            Launch
          </button>
          {open ? (
            <ModalDialog
              title="焦点"
              onClose={() => setOpen(false)}
              testId="focus-modal"
            >
              <button type="button" data-testid="first">
                First
              </button>
              <button type="button" data-testid="last">
                Last
              </button>
            </ModalDialog>
          ) : null}
        </div>
      );
    }
    render(<Harness />);
    const launch = screen.getByTestId("launch");
    launch.focus();
    await user.click(launch);
    const dialog = await screen.findByRole("dialog", { name: "焦点" });
    expect(dialog.getAttribute("aria-modal")).toBe("true");
    expect(document.activeElement).toBe(screen.getByTestId("first"));
    const last = screen.getByTestId("last");
    last.focus();
    await user.tab();
    expect(document.activeElement).toBe(screen.getByTestId("first"));
    await user.tab({ shift: true });
    expect(document.activeElement).toBe(last);
    await user.keyboard("{Escape}");
    await waitFor(() => expect(screen.queryByTestId("focus-modal")).toBeNull());
    await waitFor(() => expect(document.activeElement).toBe(launch));
  });
});

const THREAD: ThreadDto = {
  id: "main",
  kind: "main",
  title: "主聊天",
  pinned: false,
  titleManuallySet: false,
  archived: false,
  lastReadAt: null,
  unreadCount: 0,
  createdAt: "2026-12-18T10:00:00.000Z",
  updatedAt: "2026-12-18T10:00:00.000Z",
};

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

describe("Ticket 04 MainChatView core interaction in a real browser", () => {
  it("sends a message with Enter from the composer", async () => {
    const user = userEvent.setup();
    FakeWebSocket.instances = [];
    vi.stubGlobal("WebSocket", FakeWebSocket as unknown as typeof WebSocket);
    const calls: Array<{ method: string; url: string; body?: string }> = [];
    const state: MainChatStateResponse = {
      thread: THREAD,
      messages: [],
      activeRun: null,
      latestRun: null,
      approvals: [],
      artifacts: [],
    };
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = String(input);
        const method = init?.method ?? "GET";
        const body = typeof init?.body === "string" ? init.body : undefined;
        calls.push({ method, url, body });
        if (url === "/api/threads/main" && method === "GET") {
          return jsonResponse(state);
        }
        if (url.startsWith("/api/browser/state")) {
          return jsonResponse(BROWSER_STATE);
        }
        if (url === "/api/threads/main/messages" && method === "POST") {
          const sent: ChatMessageDto = {
            id: 1,
            threadId: "main",
            role: "owner",
            content: JSON.parse(body ?? "{}").content,
            status: "complete",
            runId: "run-1",
            inputTokens: 0,
            outputTokens: 0,
            options: [],
            selectedOption: null,
            selectedOptionAt: null,
            replyToMessageId: null,
            replyTo: null,
            reactions: [],
            createdAt: "2026-12-18T10:01:00.000Z",
            updatedAt: "2026-12-18T10:01:00.000Z",
          };
          return jsonResponse({
            message: sent,
            run: {
              id: "run-1",
              threadId: "main",
              title: "回复",
              summary: null,
              status: "queued",
              triggerMessageId: 1,
              routineId: null,
              error: null,
              inputTokens: 0,
              outputTokens: 0,
              createdAt: "2026-12-18T10:01:00.000Z",
              startedAt: null,
              completedAt: null,
              steps: [],
            },
            steering: false,
          });
        }
        return jsonResponse({ error: { message: "not found" } }, 404);
      }),
    );
    render(
      <LocaleProvider>
        <MainChatView threadId="main" />
      </LocaleProvider>,
    );
    const composer = await screen.findByTestId("chat-composer");
    await user.click(composer);
    await user.keyboard("你好{Enter}");
    await waitFor(() =>
      expect(
        calls.some(
          (call) =>
            call.method === "POST" &&
            call.url === "/api/threads/main/messages" &&
            call.body?.includes("你好"),
        ),
      ).toBe(true),
    );
  });
});

const SHELL_NOW = "2026-12-18T10:00:00.000Z";
const SHELL_PROFILE = {
  name: "Phoenix",
  locale: "zh-CN",
  avatar: { kind: "preset", preset: "phoenix", url: null },
  updatedAt: SHELL_NOW,
};
const ACTIVE_RUN: NonNullable<MainChatStateResponse["activeRun"]> = {
  id: "run-1",
  threadId: "main",
  title: "执行中",
  summary: null,
  status: "running",
  triggerMessageId: 1,
  routineId: null,
  error: null,
  inputTokens: 0,
  outputTokens: 0,
  createdAt: SHELL_NOW,
  startedAt: SHELL_NOW,
  completedAt: null,
  steps: [],
};

function stubShellApi(options: {
  state?: MainChatStateResponse;
  calls?: Array<{ method: string; url: string; body?: string }>;
} = {}) {
  const state: MainChatStateResponse = options.state ?? {
    thread: THREAD,
    messages: [],
    activeRun: null,
    latestRun: null,
    approvals: [],
    artifacts: [],
  };
  vi.stubGlobal(
    "fetch",
    vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      const method = init?.method ?? "GET";
      options.calls?.push({
        method,
        url,
        ...(typeof init?.body === "string" ? { body: init.body } : {}),
      });
      if (url.startsWith("/api/threads?archived=all")) {
        return jsonResponse({ threads: [THREAD] });
      }
      if (url === "/api/threads/main" && method === "GET") {
        return jsonResponse(state);
      }
      if (url === "/api/threads/main/read" && method === "POST") {
        return jsonResponse({ thread: THREAD });
      }
      if (url === "/api/runs/run-1/cancel" && method === "POST") {
        return jsonResponse({ ...state.activeRun, status: "cancelled" });
      }
      if (url.startsWith("/api/browser/state")) {
        return jsonResponse(BROWSER_STATE);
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
        return jsonResponse({ profile: SHELL_PROFILE });
      }
      if (url === "/api/assistant/status") {
        return jsonResponse({
          status: "connected",
          profile: SHELL_PROFILE,
          activeRunCount: 0,
          pendingApprovalCount: 0,
          updatedAt: SHELL_NOW,
        });
      }
      if (url.startsWith("/api/artifacts")) {
        return jsonResponse({ artifacts: [] });
      }
      if (url.startsWith("/api/approvals")) {
        return jsonResponse({ approvals: [] });
      }
      if (url === "/api/system-files") {
        return jsonResponse({ files: [] });
      }
      if (url === "/api/routines") {
        return jsonResponse({ routines: [] });
      }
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
}

function renderShell() {
  return render(
    <LocaleProvider>
      <Shell
        session={{ authenticated: true, owner: { id: 1, createdAt: SHELL_NOW } }}
        onSignOut={async () => undefined}
      />
    </LocaleProvider>,
  );
}

describe("Ticket 04 Shell shortcuts and view routing in a real browser", () => {
  it("toggles the sidebar, opens and closes global search, and routes rails to views", async () => {
    const user = userEvent.setup();
    FakeWebSocket.instances = [];
    vi.stubGlobal("WebSocket", FakeWebSocket as unknown as typeof WebSocket);
    stubShellApi();
    renderShell();
    await screen.findByTestId("chat-composer");
    const sidebar = screen.getByTestId("sidebar");
    expect(sidebar.getAttribute("data-collapsed")).toBe("false");

    fireEvent.keyDown(window, { key: "b", metaKey: true });
    await waitFor(() =>
      expect(sidebar.getAttribute("data-collapsed")).toBe("true"),
    );
    fireEvent.keyDown(window, { key: "b", metaKey: true });
    await waitFor(() =>
      expect(sidebar.getAttribute("data-collapsed")).toBe("false"),
    );

    fireEvent.keyDown(window, { key: "k", metaKey: true });
    expect(await screen.findByTestId("command-palette")).toBeTruthy();
    await user.keyboard("{Escape}");
    await waitFor(() =>
      expect(screen.queryByTestId("command-palette")).toBeNull(),
    );

    await user.click(screen.getByTestId("rail-library"));
    expect(await screen.findByTestId("library-view")).toBeTruthy();
    expect(screen.getByTestId("view-title").textContent).toBeTruthy();
  });

  it("stops the active Run on Escape when no overlay is open", async () => {
    FakeWebSocket.instances = [];
    vi.stubGlobal("WebSocket", FakeWebSocket as unknown as typeof WebSocket);
    const calls: Array<{ method: string; url: string; body?: string }> = [];
    stubShellApi({
      calls,
      state: {
        thread: THREAD,
        messages: [],
        activeRun: ACTIVE_RUN,
        latestRun: null,
        approvals: [],
        artifacts: [],
      },
    });
    renderShell();
    await screen.findByTestId("composer-stop-run");
    await act(async () => undefined);
    fireEvent.keyDown(window, { key: "Escape" });
    await waitFor(() =>
      expect(
        calls.some(
          (call) =>
            call.method === "POST" && call.url === "/api/runs/run-1/cancel",
        ),
      ).toBe(true),
    );
  });

  it("closes TaskDetailModal on Escape without cancelling the active Run", async () => {
    const user = userEvent.setup();
    FakeWebSocket.instances = [];
    vi.stubGlobal("WebSocket", FakeWebSocket as unknown as typeof WebSocket);
    const calls: Array<{ method: string; url: string; body?: string }> = [];
    stubShellApi({
      calls,
      state: {
        thread: THREAD,
        messages: [],
        activeRun: ACTIVE_RUN,
        latestRun: null,
        approvals: [],
        artifacts: [],
      },
    });
    renderShell();
    await screen.findByTestId("composer-stop-run");
    await user.click(screen.getByTestId("open-task-detail"));
    await screen.findByTestId("task-detail-modal");
    await user.keyboard("{Escape}");
    await waitFor(() =>
      expect(screen.queryByTestId("task-detail-modal")).toBeNull(),
    );
    await new Promise((resolve) => setTimeout(resolve, 25));
    expect(
      calls.some((call) => call.url === "/api/runs/run-1/cancel"),
    ).toBe(false);
  });

  it("closes nested Settings dialogs one Escape layer at a time", async () => {
    const user = userEvent.setup();
    FakeWebSocket.instances = [];
    vi.stubGlobal("WebSocket", FakeWebSocket as unknown as typeof WebSocket);
    stubShellApi();
    renderShell();
    await screen.findByTestId("chat-composer");
    fireEvent.keyDown(window, { key: ",", metaKey: true });
    await screen.findByTestId("settings-modal");
    await user.click(screen.getByTestId("settings-nav-help"));
    await user.click(await screen.findByTestId("help-security-architecture"));
    await screen.findByTestId("settings-info-modal");
    await user.keyboard("{Escape}");
    await waitFor(() =>
      expect(screen.queryByTestId("settings-info-modal")).toBeNull(),
    );
    expect(screen.getByTestId("settings-modal")).toBeTruthy();
    await user.keyboard("{Escape}");
    await waitFor(() =>
      expect(screen.queryByTestId("settings-modal")).toBeNull(),
    );
  });
});
