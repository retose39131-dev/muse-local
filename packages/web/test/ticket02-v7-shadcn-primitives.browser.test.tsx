import { useState } from "react";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { page, userEvent } from "vitest/browser";
import type { ApprovalDto, PolicyDto, ThreadDto } from "@muse/shared";
import { LocaleProvider, setCurrentLocale, useI18n } from "../src/lib/i18n";
import type { Theme } from "../src/lib/theme";
import { SettingsView } from "../src/components/views/settings-view";
import { ModelSettingsAppearancePanel } from "../src/components/settings/model-settings-appearance-panel";
import { ApprovalCard } from "../src/components/approval-card";
import { DrawerSentinelTab } from "../src/components/assistant/drawer-sentinel-tab";
import { Shell } from "../src/components/shell";
import { Sidebar } from "../src/components/sidebar";

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(body === null ? null : JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" },
  });
}

const NOW = "2026-12-18T10:00:00.000Z";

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

function stubShellFetch() {
  vi.stubGlobal(
    "fetch",
    vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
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
      if (url === "/api/threads/main/read") {
        return jsonResponse({ thread: THREAD });
      }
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
      if (url === "/api/assistant/profile") {
        return jsonResponse({
          profile: {
            name: "Phoenix",
            locale: "zh-CN",
            avatar: { kind: "preset", preset: "phoenix", url: null },
            updatedAt: NOW,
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
            updatedAt: NOW,
          },
          activeRunCount: 0,
          pendingApprovalCount: 0,
          updatedAt: NOW,
        });
      }
      if (url.startsWith("/api/artifacts")) return jsonResponse({ artifacts: [] });
      if (url.startsWith("/api/approvals")) return jsonResponse({ approvals: [] });
      if (url === "/api/system-files") return jsonResponse({ files: [] });
      if (url === "/api/routines") return jsonResponse({ routines: [] });
      if (url.startsWith("/api/activities")) return jsonResponse({ groups: [] });
      if (url === "/api/sentinel/policies") return jsonResponse({ policies: [] });
      if (url === "/api/connectors") {
        return jsonResponse({ connectors: [], permissions: {} });
      }
      if (url === "/api/connectors/mcp") return jsonResponse({ servers: [] });
      if (url === "/api/assistant/soul") {
        return jsonResponse({ soulMarkdown: "# SOUL", updatedAt: NOW });
      }
      return jsonResponse({ error: { message: "not found" } }, 404);
    }),
  );
}

function approvalFixture(overrides: Partial<ApprovalDto> = {}): ApprovalDto {
  return {
    id: "approval-1",
    runId: "run-1",
    threadId: "main",
    toolCallId: "call-1",
    toolName: "gmail_send_email",
    actionKind: "connector",
    target: "gmail",
    method: "send_email",
    path: null,
    params: { to: "friend@example.com", subject: "Weekend plan", body: "Hello" },
    editedParams: null,
    status: "pending",
    decisionKind: "pending",
    decision: "pending",
    decisionScope: "once",
    riskLevel: "normal",
    riskCategory: null,
    canAlwaysAllow: true,
    site: null,
    feedback: null,
    remember: false,
    policyId: null,
    policyRevoked: false,
    humanTitle: "Send email with Muse",
    humanDescription: "Muse wants to send an email.",
    iconKind: "gmail",
    createdAt: NOW,
    expiresAt: "2026-12-19T10:00:00.000Z",
    decidedAt: null,
    ...overrides,
  };
}

function policyFixture(
  id: string,
  effect: PolicyDto["effect"],
): PolicyDto {
  return {
    id,
    name: `policy-${id}`,
    effect,
    target: null,
    connector: null,
    action: null,
    host: "example.com",
    method: null,
    path: null,
    description: null,
    enabled: true,
    priority: 100,
    createdAt: NOW,
    updatedAt: NOW,
  };
}

function renderSidebar() {
  return render(
    <LocaleProvider>
      <Sidebar
        collapsed={false}
        activeView="main"
        activeThreadId="main"
        threads={[THREAD]}
        activeRuns={[]}
        keepPanelOpen={false}
        showArchived={false}
        onKeepPanelOpenChange={() => undefined}
        onShowArchivedChange={() => undefined}
        libraryFilter="all"
        onLibraryFilterChange={() => undefined}
        onClose={() => undefined}
        onSelect={() => undefined}
        onSelectThread={() => undefined}
        onCreateSideThread={() => undefined}
        onRenameThread={() => undefined}
        onTogglePinThread={() => undefined}
        onArchiveThread={() => undefined}
        onDeleteThread={() => undefined}
      />
    </LocaleProvider>,
  );
}

afterEach(async () => {
  cleanup();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  window.localStorage.clear();
  setCurrentLocale("zh-CN");
  document.documentElement.classList.remove("dark");
  await page.viewport(1280, 900);
});

describe("Ticket 02 v7 shadcn/ui primitives in a real browser", () => {
  it("renders shared Spinner primitives in loading states", async () => {
    vi.stubGlobal("fetch", vi.fn(() => new Promise<Response>(() => undefined)));
    const { container } = render(
      <LocaleProvider>
        <SettingsView />
      </LocaleProvider>,
    );
    const loadingRow = await screen.findByText(
      /Loading model settings…|正在加载模型设置…/,
    );
    const spinner = loadingRow.parentElement?.querySelector("svg.animate-spin");
    expect(spinner).toBeTruthy();
    expect(spinner?.getAttribute("aria-hidden")).toBe("true");
    expect(container.querySelector("span.animate-spin")).toBeNull();
  });

  it("renders semantic scrims for the Shell and Sidebar mobile overlays", async () => {
    await page.viewport(390, 844);
    const rootScrim = getComputedStyle(document.documentElement)
      .getPropertyValue("--bg-scrim")
      .trim();
    expect(rootScrim).not.toBe("");

    renderSidebar();
    const sidebarOverlay = screen.getByRole("button", {
      name: /Close navigation|关闭导航/,
    });
    expect(sidebarOverlay.className).toContain("bg-bg-scrim");
    expect(sidebarOverlay.className).not.toMatch(/bg-(?:black|white)\//);
    expect(getComputedStyle(sidebarOverlay).backgroundColor).not.toBe(
      "rgba(0, 0, 0, 0)",
    );
    cleanup();

    const user = userEvent.setup();
    FakeWebSocket.instances = [];
    vi.stubGlobal("WebSocket", FakeWebSocket as unknown as typeof WebSocket);
    stubShellFetch();
    render(
      <LocaleProvider>
        <Shell
          session={{ authenticated: true, owner: { id: 1, createdAt: NOW } }}
          onSignOut={async () => undefined}
        />
      </LocaleProvider>,
    );
    await screen.findByTestId("chat-composer");
    await user.click(
      screen.getByRole("button", { name: /Open navigation|打开导航/ }),
    );
    const overlays = await screen.findAllByRole("button", {
      name: /Close navigation|关闭导航/,
    });
    expect(overlays.length).toBeGreaterThanOrEqual(1);
    for (const overlay of overlays) {
      expect(overlay.className).toContain("bg-bg-scrim");
      expect(overlay.className).not.toMatch(/bg-(?:black|white)\//);
    }
  });

  it("switches appearance and language with SegmentedControl aria-pressed semantics", async () => {
    const user = userEvent.setup();
    const onTheme = vi.fn();
    function Harness() {
      const [theme, setTheme] = useState<Theme>("light");
      const { setLocale } = useI18n();
      return (
        <ModelSettingsAppearancePanel
          theme={theme}
          onSetTheme={(next) => {
            onTheme(next);
            setTheme(next);
          }}
          onSelectLocale={setLocale}
        />
      );
    }
    render(
      <LocaleProvider>
        <Harness />
      </LocaleProvider>,
    );
    const light = screen.getByTestId("settings-theme-light");
    const dark = screen.getByTestId("settings-theme-dark");
    expect(light.getAttribute("aria-pressed")).toBe("true");
    expect(dark.getAttribute("aria-pressed")).toBe("false");
    expect(light.closest('[role="tablist"]')).toBeTruthy();
    expect(dark.closest('[role="tablist"]')).toBeTruthy();
    await user.click(dark);
    await waitFor(() => expect(dark.getAttribute("aria-pressed")).toBe("true"));
    expect(light.getAttribute("aria-pressed")).toBe("false");
    expect(onTheme).toHaveBeenCalledWith("dark");

    const zh = screen.getByTestId("settings-language-zh");
    const en = screen.getByTestId("settings-language-en");
    expect(zh.getAttribute("aria-pressed")).toBe("true");
    expect(zh.closest('[role="tablist"]')).toBeTruthy();
    await user.click(en);
    await waitFor(() => expect(en.getAttribute("aria-pressed")).toBe("true"));
    expect(zh.getAttribute("aria-pressed")).toBe("false");
  });

  it("renders shared Input editors for email and calendar approvals", async () => {
    const user = userEvent.setup();
    const onDecide = vi.fn(async () => true);
    render(
      <LocaleProvider>
        <ApprovalCard
          approval={approvalFixture()}
          pending={false}
          onDecide={onDecide}
        />
      </LocaleProvider>,
    );
    await user.click(screen.getByTestId("approval-edit-toggle"));
    const to = screen.getByTestId("approval-edit-email-to") as HTMLInputElement;
    const subject = screen.getByTestId(
      "approval-edit-email-subject",
    ) as HTMLInputElement;
    expect(to.tagName).toBe("INPUT");
    expect(to.className).toContain("rounded-12");
    expect(to.className).toContain("bg-fill-secondary-elevated");
    expect(to.value).toBe("friend@example.com");
    fireEvent.change(to, { target: { value: "new@example.com" } });
    fireEvent.change(subject, { target: { value: "Updated plan" } });
    await user.click(screen.getByTestId("approval-edit-submit"));
    await waitFor(() =>
      expect(onDecide).toHaveBeenCalledWith("approval-1", {
        action: "edit_approve",
        params: {
          to: "new@example.com",
          subject: "Updated plan",
          body: "Hello",
        },
        scope: "once",
      }),
    );
    cleanup();

    const calendarDecide = vi.fn(async () => true);
    render(
      <LocaleProvider>
        <ApprovalCard
          approval={approvalFixture({
            toolName: "calendar_create_event",
            target: "calendar",
            method: "create_event",
            params: {
              summary: "Weekend plan",
              start: "2026-12-20T10:00:00.000Z",
              end: "2026-12-20T11:00:00.000Z",
            },
            iconKind: "calendar",
          })}
          pending={false}
          onDecide={calendarDecide}
        />
      </LocaleProvider>,
    );
    await user.click(screen.getByTestId("approval-edit-toggle"));
    const summary = screen.getByTestId(
      "approval-edit-calendar-summary",
    ) as HTMLInputElement;
    const start = screen.getByTestId(
      "approval-edit-calendar-start",
    ) as HTMLInputElement;
    expect(summary.tagName).toBe("INPUT");
    expect(summary.className).toContain("rounded-12");
    expect(summary.className).toContain("bg-fill-secondary-elevated");
    expect(start.getAttribute("type")).toBe("datetime-local");
    expect(start.className).toContain("bg-fill-secondary-elevated");
    fireEvent.change(summary, { target: { value: "Updated event" } });
    await user.click(screen.getByTestId("approval-edit-submit"));
    await waitFor(() =>
      expect(calendarDecide).toHaveBeenCalledWith("approval-1", {
        action: "edit_approve",
        params: {
          summary: "Updated event",
          start: "2026-12-20T10:00:00.000Z",
          end: "2026-12-20T11:00:00.000Z",
        },
        scope: "once",
      }),
    );
  });

  it("routes drawer Sentinel approve, deny and detail expansion actions", async () => {
    const user = userEvent.setup();
    const pending = approvalFixture();
    const decideApproval = vi.fn(async () => true);
    render(
      <LocaleProvider>
        <DrawerSentinelTab
          approvalHistory={{
            pending: [pending],
            history: [],
            loading: false,
            error: null,
          }}
          approvalBusyId={null}
          revokingId={null}
          policies={[
            policyFixture("allow-1", "allow"),
            policyFixture("ask-1", "ask"),
          ]}
          decideApproval={decideApproval}
          revokeApproval={() => undefined}
        />
      </LocaleProvider>,
    );
    expect(screen.getByTestId("assistant-sentinel-panel").textContent).toContain(
      "Send email with Muse",
    );
    expect(screen.getByTestId("drawer-approval-item")).toBeTruthy();
    expect(screen.getByTestId("approval-card").getAttribute("data-density")).toBe(
      "compact",
    );
    expect(screen.queryByTestId("drawer-open-sentinel")).toBeNull();
    await user.click(screen.getByTestId("approval-approve"));
    await waitFor(() =>
      expect(decideApproval).toHaveBeenLastCalledWith(pending.id, {
        action: "approve",
        scope: "once",
      }),
    );
    await user.click(screen.getByTestId("approval-quick-always"));
    await waitFor(() =>
      expect(decideApproval).toHaveBeenLastCalledWith(pending.id, {
        action: "approve",
        scope: "always",
      }),
    );
    await user.click(screen.getByTestId("approval-deny-toggle"));
    expect(screen.getByTestId("approval-compact-details")).toBeTruthy();
    fireEvent.change(screen.getByTestId("approval-deny-feedback"), {
      target: { value: "Not now" },
    });
    await user.click(screen.getByTestId("approval-deny-submit"));
    await waitFor(() =>
      expect(decideApproval).toHaveBeenLastCalledWith(pending.id, {
        action: "deny",
        feedback: "Not now",
      }),
    );
  });
});
