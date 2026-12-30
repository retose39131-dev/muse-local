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
import type {
  ApprovalDto,
  ArtifactDto,
  BrowserStateDto,
  RunDetailResponse,
  SessionResponse,
} from "@muse/shared";
import { ApprovalCard } from "../../src/components/approval-card";
import { AssistantDrawer } from "../../src/components/assistant-drawer";
import { AssistantProfileHeader } from "../../src/components/assistant/assistant-profile-header";
import { DrawerSentinelTab } from "../../src/components/assistant/drawer-sentinel-tab";
import { CommandPalette } from "../../src/components/command-palette";
import { ApprovalHistoryItem } from "../../src/components/common/approval-history-item";
import { CommandPaletteDialog } from "../../src/components/common/command-palette-dialog";
import { GoalQuickStartDialog } from "../../src/components/common/goal-quick-start-dialog";
import { HelpPanel } from "../../src/components/settings/help-legal-panels";
import { PermissionsSettingsPanel } from "../../src/components/settings/permissions-settings-panel";
import { Shell } from "../../src/components/shell";
import { BrowserDetailBlock } from "../../src/components/task-detail/browser-detail-block";
import { TaskDetailStepDetail } from "../../src/components/task-detail/task-detail-step-detail";
import { TaskDetailTimeline } from "../../src/components/task-detail/task-detail-timeline";
import { FeedView } from "../../src/components/views/feed-view";
import { GoalsView } from "../../src/components/views/goals-view";
import { IdeasView } from "../../src/components/views/ideas-view";
import { LibraryView } from "../../src/components/views/library-view";
import { LiveBrowserPanel } from "../../src/components/views/live-browser-panel";
import { SentinelView } from "../../src/components/views/sentinel-view";
import { SystemFilesWorkspace } from "../../src/components/views/system-files-workspace";
import { LocaleProvider } from "../../src/lib/i18n";
import {
  clearRoutineEditDraft,
  peekRoutineEditDraft,
} from "../../src/lib/routine-edit-draft";

class FakeWebSocket {
  static OPEN = 1;
  readyState = FakeWebSocket.OPEN;
  onopen: (() => void) | null = null;
  onmessage: ((event: MessageEvent) => void) | null = null;
  onerror: (() => void) | null = null;
  onclose: (() => void) | null = null;
  addEventListener() {}
  removeEventListener() {}
  close() {}
  send() {}
}

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(body === null ? null : JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" },
  });
}

const NOW = "2026-12-30T09:00:00.000Z";

function makeApproval(overrides: Partial<ApprovalDto> = {}): ApprovalDto {
  return {
    id: "ap-1",
    runId: "run-1",
    threadId: "main",
    toolCallId: "call-1",
    toolName: "http_post",
    actionKind: "http",
    target: "api.example.com",
    method: "POST",
    path: "/v1/items",
    params: { url: "https://api.example.com/v1/items" },
    editedParams: null,
    status: "pending",
    decisionKind: "pending",
    decision: "pending",
    decisionScope: "once",
    riskLevel: "normal",
    riskCategory: null,
    canAlwaysAllow: true,
    site: "api.example.com",
    feedback: null,
    remember: false,
    policyId: null,
    policyRevoked: false,
    humanTitle: "把信息分享给 api.example.com",
    humanDescription: "Muse 想要向 api.example.com/v1/items 发送 POST 请求。",
    iconKind: "web",
    createdAt: NOW,
    expiresAt: "2026-12-31T09:00:00.000Z",
    decidedAt: null,
    ...overrides,
  };
}

const SESSION: SessionResponse = {
  authenticated: true,
  owner: { id: 1, createdAt: NOW },
  vaultUnlocked: true,
};

afterEach(async () => {
  cleanup();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  window.localStorage.clear();
  window.history.replaceState(null, "", "/");
  await page.viewport(1280, 900);
});

describe("Slice 1 — Batch Deny-All UI, Drawer Tab 1 Cleanup, and Global Tray <-> Drawer Sync", () => {
  it("mounts ApprovalBatchBar in Drawer Tab 1 without calling /api/sentinel/policies, hides Deny all for 1 pending item, and denies all for >= 2 items", async () => {
    window.localStorage.setItem("muse.locale", "en");
    vi.stubGlobal("WebSocket", FakeWebSocket as unknown as typeof WebSocket);

    let approvals: ApprovalDto[] = [
      makeApproval({ id: "ap-1", target: "one.example.com" }),
      makeApproval({ id: "ap-2", target: "two.example.com", threadId: null }),
    ];
    const requestedUrls: string[] = [];
    const onOpenSettings = vi.fn();

    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = String(input);
        const method = init?.method ?? "GET";
        requestedUrls.push(`${method} ${url}`);
        if (url === "/api/assistant/status") {
          return jsonResponse({
            status: "connected",
            profile: {
              name: "Muse",
              locale: "en",
              avatar: { kind: "preset", preset: "phoenix", url: null },
              updatedAt: NOW,
            },
            activeRunCount: 0,
            pendingApprovalCount: approvals.filter((a) => a.status === "pending").length,
            updatedAt: NOW,
          });
        }
        if (url === "/api/routines") return jsonResponse({ routines: [] });
        if (url.startsWith("/api/activities")) return jsonResponse({ groups: [] });
        if (url === "/api/system-files") return jsonResponse({ files: [] });
        if (url === "/api/settings/owner") {
          return jsonResponse({ timezone: "Asia/Shanghai", updatedAt: NOW });
        }
        if (url === "/api/system/overview") {
          return jsonResponse({
            service: "muse-control",
            version: "2.1.0",
            owner: { id: 1, createdAt: NOW },
            vault: { unlocked: true, algorithm: "aes-256-gcm" },
            sandbox: { status: "online", version: "0.9", latencyMs: 5 },
            assistant: {
              status: "connected",
              profile: {
                name: "Muse",
                locale: "en",
                avatar: { kind: "preset", preset: "phoenix", url: null },
                updatedAt: NOW,
              },
            },
          });
        }
        if (url.startsWith("/api/approvals") && method === "GET") {
          return jsonResponse({ approvals });
        }
        if (url === "/api/approvals/deny-all" && method === "POST") {
          approvals = approvals.map((item) => ({
            ...item,
            status: "denied",
            decisionKind: "denied",
            decision: "denied",
            decidedAt: NOW,
          }));
          return jsonResponse({ denied: approvals, count: approvals.length });
        }
        return jsonResponse({}, 200);
      }),
    );

    render(
      <LocaleProvider>
        <AssistantDrawer
          open
          onClose={() => undefined}
          tabRequest={{ tab: 1, nonce: 1 }}
          onOpenSettings={onOpenSettings}
        />
      </LocaleProvider>,
    );

    const batchBar = await screen.findByTestId("drawer-approval-batch-bar");
    expect(within(batchBar).getByTestId("drawer-approval-batch-bar-count").textContent).toBe("2");

    // No wasted /api/sentinel/policies request from useAssistantDrawer!
    expect(requestedUrls.some((entry) => entry.includes("/api/sentinel/policies"))).toBe(false);

    // Manage permissions button opens permissions settings tab
    fireEvent.click(within(batchBar).getByTestId("drawer-approval-batch-bar-open-console"));
    expect(onOpenSettings).toHaveBeenCalledWith("permissions");

    // Empty history uses EmptyState subtle variant
    const historyEmpty = screen.getByTestId("drawer-approval-history-empty");
    expect(historyEmpty.getAttribute("data-slot")).toBe("empty-state");
    expect(historyEmpty.getAttribute("data-variant")).toBe("subtle");

    // Deny all triggers POST /api/approvals/deny-all and clears pending list
    fireEvent.click(within(batchBar).getByTestId("drawer-approval-batch-bar-deny-all"));
    await waitFor(() =>
      expect(requestedUrls).toContain("POST /api/approvals/deny-all"),
    );
    await waitFor(() =>
      expect(screen.queryByTestId("drawer-approval-batch-bar")).toBeNull(),
    );
    expect(await screen.findAllByTestId("approval-history-item")).toHaveLength(2);
  });

  it("mounts ApprovalBatchBar in SentinelView and executes batch Deny all", async () => {
    window.localStorage.setItem("muse.locale", "en");
    vi.stubGlobal("WebSocket", FakeWebSocket as unknown as typeof WebSocket);

    let approvals: ApprovalDto[] = [
      makeApproval({ id: "sp-1", target: "alpha.example.com" }),
      makeApproval({ id: "sp-2", target: "beta.example.com" }),
    ];
    let denyAllCalls = 0;

    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = String(input);
        const method = init?.method ?? "GET";
        if (url === "/api/sentinel/policies") return jsonResponse({ policies: [] });
        if (url.startsWith("/api/sentinel/audit")) {
          return jsonResponse({
            entries: [],
            total: 0,
            summary: { allow: 0, ask: 0, deny: 0, security: 0, promptInjection: 0 },
          });
        }
        if (url.startsWith("/api/approvals") && method === "GET") {
          return jsonResponse({ approvals });
        }
        if (url === "/api/approvals/deny-all" && method === "POST") {
          denyAllCalls += 1;
          approvals = approvals.map((item) => ({
            ...item,
            status: "denied",
            decisionKind: "denied",
            decision: "denied",
            decidedAt: NOW,
          }));
          return jsonResponse({ denied: approvals, count: approvals.length });
        }
        return jsonResponse({}, 200);
      }),
    );

    render(
      <LocaleProvider>
        <SentinelView embedded />
      </LocaleProvider>,
    );

    const batchBar = await screen.findByTestId("sentinel-approval-batch-bar");
    expect(within(batchBar).getByTestId("sentinel-approval-batch-bar-count").textContent).toBe("2");
    expect(
      screen.getByTestId("sentinel-approval-history-empty").getAttribute("data-variant"),
    ).toBe("dashed");
    expect(
      screen.getByTestId("sentinel-audit-empty").getAttribute("data-variant"),
    ).toBe("dashed");

    fireEvent.click(within(batchBar).getByTestId("sentinel-approval-batch-bar-deny-all"));
    await waitFor(() => expect(denyAllCalls).toBe(1));
    await waitFor(() =>
      expect(screen.queryByTestId("sentinel-approval-batch-bar")).toBeNull(),
    );
  });

  it("syncs global pending approval count (including threadId: null proxy approvals) from Shell into MainChatView ChatApprovalTray", async () => {
    window.localStorage.setItem("muse.locale", "en");
    vi.stubGlobal("WebSocket", FakeWebSocket as unknown as typeof WebSocket);

    const proxyApproval = makeApproval({
      id: "ap-proxy",
      threadId: null,
      runId: null,
      target: "proxy.example.com",
    });

    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL) => {
        const url = String(input);
        if (url === "/api/system/activity") {
          return jsonResponse({ pendingApprovals: 2, activeRuns: [] });
        }
        if (url === "/api/threads") {
          return jsonResponse({
            threads: [
              {
                id: "main",
                kind: "main",
                title: "Main Chat",
                pinned: false,
                archived: false,
                unreadCount: 0,
                lastMessagePreview: null,
                createdAt: NOW,
                updatedAt: NOW,
              },
            ],
          });
        }
        if (url === "/api/threads/main") {
          return jsonResponse({
            thread: {
              id: "main",
              kind: "main",
              title: "Main Chat",
              pinned: false,
              archived: false,
              unreadCount: 0,
              createdAt: NOW,
              updatedAt: NOW,
            },
            messages: [],
            activeRun: null,
            latestRun: null,
            // Main thread itself has 0 pending approvals — both are proxy/side-chat!
            approvals: [],
            artifacts: [],
          });
        }
        if (url === "/api/approvals" || url.startsWith("/api/approvals?")) {
          return jsonResponse({
            approvals: [
              proxyApproval,
              makeApproval({ id: "ap-side", threadId: "side-1" }),
            ],
          });
        }
        if (url === "/api/assistant/status") {
          return jsonResponse({
            status: "connected",
            profile: {
              name: "Muse",
              locale: "en",
              avatar: { kind: "preset", preset: "phoenix", url: null },
              updatedAt: NOW,
            },
            activeRunCount: 0,
            pendingApprovalCount: 2,
            updatedAt: NOW,
          });
        }
        if (url === "/api/system/overview") {
          return jsonResponse({
            service: "muse-control",
            version: "2.1.0",
            owner: { id: 1, createdAt: NOW },
            vault: { unlocked: true, algorithm: "aes-256-gcm" },
            sandbox: { status: "online", version: "0.9", latencyMs: 5 },
            assistant: {
              status: "connected",
              profile: {
                name: "Muse",
                locale: "en",
                avatar: { kind: "preset", preset: "phoenix", url: null },
                updatedAt: NOW,
              },
            },
          });
        }
        if (url === "/api/artifacts") return jsonResponse({ artifacts: [] });
        if (url === "/api/routines") return jsonResponse({ routines: [] });
        if (url.startsWith("/api/activities")) return jsonResponse({ groups: [] });
        if (url === "/api/system-files") return jsonResponse({ files: [] });
        if (url === "/api/settings/owner") {
          return jsonResponse({ timezone: "Asia/Shanghai", updatedAt: NOW });
        }
        if (url.startsWith("/api/browser/state")) {
          return jsonResponse({ browser: { available: false } });
        }
        if (url.startsWith("/api/usage")) {
          return jsonResponse({ showInChat: false });
        }
        return jsonResponse({}, 200);
      }),
    );

    render(
      <LocaleProvider>
        <Shell session={SESSION} onSignOut={async () => undefined} />
      </LocaleProvider>,
    );

    const trayLabel = await screen.findByTestId("approval-tray-label");
    expect(trayLabel.textContent).toBe("2 tasks need review");
  });

  it("hides Deny all in DrawerSentinelTab when only 1 approval is pending and renders Skeleton while loading history", () => {
    window.localStorage.setItem("muse.locale", "en");
    const onOpenSettings = vi.fn();
    render(
      <LocaleProvider>
        <DrawerSentinelTab
          approvalHistory={{
            pending: [makeApproval({ id: "ap-single" })],
            history: [],
            loading: true,
            error: null,
          }}
          approvalBusyId={null}
          revokingId={null}
          decideApproval={async () => true}
          revokeApproval={() => undefined}
          onDenyAll={() => undefined}
          onOpenSettings={onOpenSettings}
        />
      </LocaleProvider>,
    );

    const batchBar = screen.getByTestId("drawer-approval-batch-bar");
    expect(within(batchBar).getByTestId("drawer-approval-batch-bar-count").textContent).toBe("1");
    expect(within(batchBar).queryByTestId("drawer-approval-batch-bar-deny-all")).toBeNull();
    expect(within(batchBar).getByTestId("drawer-approval-batch-bar-open-console")).toBeTruthy();
    expect(screen.getByTestId("drawer-approval-history-loading")).toBeTruthy();
  });
});

const CJK_RE = /[\u3400-\u9fff\uf900-\ufaff]/;

describe("Slice 2 — ApprovalCard + AssistantProfileHeader + approval-display.ts shadcn & bilingual cleanup", () => {
  it("renders clean English with zero CJK leak in compact & full ApprovalCard and ApprovalHistoryItem when backend provides Chinese humanTitle/humanDescription", () => {
    window.localStorage.setItem("muse.locale", "en");
    const httpApproval = makeApproval({
      id: "ap-cjk-http",
      humanTitle: "把信息分享给 api.example.com",
      humanDescription: "Muse 想要向 api.example.com/v1/items 发送 POST 请求。",
      params: {},
    });
    const sensitiveApproval = makeApproval({
      id: "ap-cjk-sensitive",
      actionKind: "tool",
      toolName: "browser_fill_credential",
      target: "browser",
      method: "browser_fill_credential",
      path: null,
      site: "accounts.example.com",
      params: { credentialHost: "accounts.example.com", username: "alice" },
      riskLevel: "sensitive_write",
      riskCategory: "credential_fill",
      canAlwaysAllow: false,
      feedback: "Need manual verification",
      humanTitle: "使用安全凭证填写登录表单",
      humanDescription:
        "Muse 想要使用安全存储中的网站凭证（accounts.example.com）自动填写账号与密码。",
    });

    const { container } = render(
      <LocaleProvider>
        <div>
          <ApprovalCard
            approval={httpApproval}
            pending={false}
            density="compact"
            onDecide={async () => true}
          />
          <ApprovalCard
            approval={sensitiveApproval}
            pending={false}
            density="full"
            onDecide={async () => true}
          />
          <ApprovalHistoryItem
            approval={{
              ...httpApproval,
              status: "approved",
              decisionKind: "approved_once",
              decision: "approved_once",
              decidedAt: NOW,
            }}
          />
        </div>
      </LocaleProvider>,
    );

    // Expand compact card so description renders too
    fireEvent.click(screen.getByTestId("approval-compact-expand"));
    expect(container.textContent ?? "").not.toMatch(CJK_RE);

    // Verify shadcn semantic styling on ApprovalCard
    const cards = screen.getAllByTestId("approval-card");
    const compactCard = cards[0]!;
    const fullCard = cards[1]!;
    expect(compactCard.className).toContain("ring-fill-divider");
    expect(compactCard.className).not.toContain("ring-black");
    expect(fullCard.className).toContain("ring-fill-divider");
    expect(fullCard.className).toContain("shadow-elevation-2");
    expect(fullCard.className).not.toContain("shadow-[0_18px");

    // Status uses Badge (framed), Risk ShieldAlert has no manual size-3 class
    const statusBadge = within(fullCard).getByTestId("approval-status");
    expect(statusBadge.className).toContain("whitespace-nowrap");
    const riskBadge = within(fullCard).getByTestId("approval-risk-badge");
    const riskIcon = riskBadge.querySelector("svg");
    expect(riskIcon?.getAttribute("class") ?? "").not.toContain("size-3");

    // Feedback error uses AlertBanner (role="alert")
    expect(within(fullCard).getByRole("alert").textContent).toContain("Need manual verification");
  });

  it("preserves Chinese approval copy when locale is zh-CN", () => {
    window.localStorage.setItem("muse.locale", "zh-CN");
    const zhApproval = makeApproval({
      id: "ap-zh",
      humanTitle: "把信息分享给 api.example.com",
      humanDescription: "Muse 想要向 api.example.com/v1/items 发送 POST 请求。",
    });
    render(
      <LocaleProvider>
        <ApprovalCard
          approval={zhApproval}
          pending={false}
          density="compact"
          onDecide={async () => true}
        />
      </LocaleProvider>,
    );
    expect(screen.getByTestId("approval-card").textContent).toContain(
      "把信息分享给 api.example.com",
    );
    fireEvent.click(screen.getByTestId("approval-compact-expand"));
    expect(screen.getByTestId("approval-card").textContent).toContain(
      "Muse 想要向 api.example.com/v1/items 发送 POST 请求。",
    );
  });

  it("uses text-primary-foreground instead of text-white on AssistantProfileHeader connected indicator", () => {
    window.localStorage.setItem("muse.locale", "en");
    const { container } = render(
      <LocaleProvider>
        <AssistantProfileHeader
          profile={{
            name: "Muse",
            locale: "en",
            avatar: { kind: "preset", preset: "phoenix", url: null },
            updatedAt: NOW,
          }}
          runningActivity={null}
          statusKind="connected"
          statusLabel="Connected"
          sandboxOnline={{ label: "Online", dot: "bg-text-success" }}
          editingProfile={false}
          setEditingProfile={() => undefined}
          nameDraft="Muse"
          setNameDraft={() => undefined}
          profileBusy={false}
          profileNotice={null}
          avatarInputRef={{ current: null }}
          handleNameSubmit={() => undefined}
          handleAvatarFile={() => undefined}
          saveProfile={() => undefined}
        />
      </LocaleProvider>,
    );
    const statusEl = screen.getByTestId("assistant-status");
    const badge = statusEl.querySelector("span[aria-hidden='true']");
    expect(badge?.className).toContain("text-primary-foreground");
    expect(badge?.className).not.toContain("text-white");
    expect(container.innerHTML).not.toContain("text-white");
  });
});

describe("Slice 3 — Drawer Tab 0, Permissions Drill-Downs, and Help Feedback Parity", () => {
  it("opens exact target routine when clicking a top-3 routine row in Drawer Tab 0 and renders EmptyState subtle when empty", async () => {
    window.localStorage.setItem("muse.locale", "en");
    clearRoutineEditDraft();
    vi.stubGlobal("WebSocket", FakeWebSocket as unknown as typeof WebSocket);
    const onOpenSettings = vi.fn();

    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL) => {
        const url = String(input);
        if (url === "/api/assistant/status") {
          return jsonResponse({
            status: "connected",
            profile: {
              name: "Muse",
              locale: "en",
              avatar: { kind: "preset", preset: "phoenix", url: null },
              updatedAt: NOW,
            },
            activeRunCount: 0,
            pendingApprovalCount: 0,
            updatedAt: NOW,
          });
        }
        if (url === "/api/routines") {
          return jsonResponse({
            routines: [
              {
                id: "rt-morning",
                name: "Morning brief",
                description: "Daily news",
                prompt: "Summarize news",
                scheduleType: "cron",
                cronExpression: "0 9 * * *",
                runAt: null,
                nextRunAt: NOW,
                timezone: "Asia/Shanghai",
                enabled: true,
                completedAt: null,
                lastRunAt: null,
                lastStatus: null,
                consecutiveFailures: 0,
                createdAt: NOW,
                updatedAt: NOW,
              },
            ],
          });
        }
        if (url.startsWith("/api/activities")) return jsonResponse({ groups: [] });
        if (url === "/api/system-files") return jsonResponse({ files: [] });
        if (url === "/api/settings/owner") {
          return jsonResponse({ timezone: "Asia/Shanghai", updatedAt: NOW });
        }
        if (url.startsWith("/api/approvals")) return jsonResponse({ approvals: [] });
        if (url === "/api/system/overview") {
          return jsonResponse({
            service: "muse-control",
            version: "2.1.0",
            owner: { id: 1, createdAt: NOW },
            vault: { unlocked: true, algorithm: "aes-256-gcm" },
            sandbox: { status: "online", version: "0.9", latencyMs: 5 },
            assistant: {
              status: "connected",
              profile: {
                name: "Muse",
                locale: "en",
                avatar: { kind: "preset", preset: "phoenix", url: null },
                updatedAt: NOW,
              },
            },
          });
        }
        return jsonResponse({}, 200);
      }),
    );

    render(
      <LocaleProvider>
        <AssistantDrawer
          open
          onClose={() => undefined}
          tabRequest={{ tab: 0, nonce: 1 }}
          onOpenSettings={onOpenSettings}
        />
      </LocaleProvider>,
    );

    const row = await screen.findByTestId("drawer-routine-item");
    // Empty activity section renders EmptyState subtle variant
    const emptyAct = screen.getByTestId("drawer-activity-empty");
    expect(emptyAct.querySelector('[data-slot="empty-state"][data-variant="subtle"]')).toBeTruthy();

    fireEvent.click(row);
    expect(peekRoutineEditDraft()).toBe("rt-morning");
    expect(onOpenSettings).toHaveBeenCalledWith("notifications");
  });

  it("drills down from Permissions Routines and Spaces rows to exact routine draft and exact space id", async () => {
    window.localStorage.setItem("muse.locale", "en");
    clearRoutineEditDraft();
    const onOpenTab = vi.fn();
    const onOpenLibrary = vi.fn();
    const onOpenSpaceById = vi.fn();

    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL) => {
        const url = String(input);
        if (url === "/api/settings/permission-presets") {
          return jsonResponse({
            presets: { connectorDefault: "partial", networkDefault: "partial" },
          });
        }
        if (url === "/api/settings/permissions-overview") {
          return jsonResponse({
            groups: [
              { id: "connectors", count: 0, items: [] },
              { id: "tool_policies", count: 0, items: [] },
              { id: "websites", count: 0, items: [] },
              {
                id: "spaces",
                count: 1,
                items: [
                  {
                    id: "space-row-1",
                    referenceId: "art-space-42",
                    title: "Q4 Tracker",
                    subtitle: "Space",
                    status: "active",
                  },
                ],
              },
              {
                id: "routines",
                count: 1,
                items: [
                  {
                    id: "routine-row-1",
                    referenceId: "rt-weekly-9",
                    title: "Weekly digest",
                    subtitle: "Cron",
                    status: "active",
                  },
                ],
              },
              { id: "direct_network", count: 0, items: [] },
            ],
          });
        }
        if (url === "/api/sentinel/passthrough") return jsonResponse({ passthroughDomains: [] });
        return jsonResponse({}, 200);
      }),
    );

    render(
      <LocaleProvider>
        <PermissionsSettingsPanel
          onOpenTab={onOpenTab}
          onOpenLibrary={onOpenLibrary}
          onOpenSpaceById={onOpenSpaceById}
        />
      </LocaleProvider>,
    );

    fireEvent.click(await screen.findByTestId("permissions-group-routines"));
    fireEvent.click(await screen.findByTestId("permissions-open-routine-row-1"));
    expect(peekRoutineEditDraft()).toBe("rt-weekly-9");
    expect(onOpenTab).toHaveBeenCalledWith("notifications");

    fireEvent.click(screen.getByTestId("permissions-detail-back"));
    fireEvent.click(screen.getByTestId("permissions-group-spaces"));
    fireEvent.click(await screen.findByTestId("permissions-open-space-row-1"));
    expect(onOpenSpaceById).toHaveBeenCalledWith("art-space-42");
    expect(onOpenLibrary).not.toHaveBeenCalled();
  });

  it("opens specific Space directly from Shell Settings Permissions Spaces drill-down", async () => {
    window.localStorage.setItem("muse.locale", "en");
    vi.stubGlobal("WebSocket", FakeWebSocket as unknown as typeof WebSocket);
    const spaceArtifact: ArtifactDto = {
      id: "art-space-99",
      threadId: "main",
      runId: "run-1",
      messageId: null,
      title: "Launch Board",
      fileName: "launch-board.html",
      kind: "html",
      mimeType: "text/html",
      size: 64,
      icon: "rocket",
      pinned: true,
      createdAt: NOW,
      updatedAt: NOW,
      lastOpenedAt: NOW,
    };

    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL) => {
        const url = String(input);
        if (url === "/api/system/activity") return jsonResponse({ pendingApprovals: 0, activeRuns: [] });
        if (url === "/api/threads") {
          return jsonResponse({
            threads: [
              {
                id: "main",
                kind: "main",
                title: "Main Chat",
                pinned: false,
                archived: false,
                unreadCount: 0,
                lastMessagePreview: null,
                createdAt: NOW,
                updatedAt: NOW,
              },
            ],
          });
        }
        if (url === "/api/threads/main") {
          return jsonResponse({
            thread: {
              id: "main",
              kind: "main",
              title: "Main Chat",
              pinned: false,
              archived: false,
              unreadCount: 0,
              createdAt: NOW,
              updatedAt: NOW,
            },
            messages: [],
            activeRun: null,
            latestRun: null,
            approvals: [],
            artifacts: [],
          });
        }
        if (url === "/api/artifacts") return jsonResponse({ artifacts: [spaceArtifact] });
        if (url.endsWith("/content")) {
          return new Response("<html><body><h1>Launch Board</h1></body></html>", {
            status: 200,
            headers: { "content-type": "text/html" },
          });
        }
        if (url.endsWith("/open")) return jsonResponse({ artifact: spaceArtifact });
        if (url.endsWith("/state")) {
          return jsonResponse({ artifactId: spaceArtifact.id, state: {}, updatedAt: null });
        }
        if (url === "/api/settings/permission-presets") {
          return jsonResponse({
            presets: { connectorDefault: "partial", networkDefault: "partial" },
          });
        }
        if (url === "/api/settings/permissions-overview") {
          return jsonResponse({
            groups: [
              { id: "connectors", count: 0, items: [] },
              { id: "tool_policies", count: 0, items: [] },
              { id: "websites", count: 0, items: [] },
              {
                id: "spaces",
                count: 1,
                items: [
                  {
                    id: "space-99",
                    referenceId: spaceArtifact.id,
                    title: spaceArtifact.title,
                    subtitle: "Space",
                    status: "active",
                  },
                ],
              },
              { id: "routines", count: 0, items: [] },
              { id: "direct_network", count: 0, items: [] },
            ],
          });
        }
        if (url === "/api/sentinel/passthrough") return jsonResponse({ passthroughDomains: [] });
        if (url === "/api/assistant/status") {
          return jsonResponse({
            status: "connected",
            profile: {
              name: "Muse",
              locale: "en",
              avatar: { kind: "preset", preset: "phoenix", url: null },
              updatedAt: NOW,
            },
            activeRunCount: 0,
            pendingApprovalCount: 0,
            updatedAt: NOW,
          });
        }
        if (url === "/api/system/overview") {
          return jsonResponse({
            service: "muse-control",
            version: "2.1.0",
            owner: { id: 1, createdAt: NOW },
            vault: { unlocked: true, algorithm: "aes-256-gcm" },
            sandbox: { status: "online", version: "0.9", latencyMs: 5 },
            assistant: {
              status: "connected",
              profile: {
                name: "Muse",
                locale: "en",
                avatar: { kind: "preset", preset: "phoenix", url: null },
                updatedAt: NOW,
              },
            },
          });
        }
        if (url === "/api/routines") return jsonResponse({ routines: [] });
        if (url.startsWith("/api/activities")) return jsonResponse({ groups: [] });
        if (url === "/api/system-files") return jsonResponse({ files: [] });
        if (url === "/api/settings/owner") return jsonResponse({ timezone: "Asia/Shanghai", updatedAt: NOW });
        if (url.startsWith("/api/approvals")) return jsonResponse({ approvals: [] });
        if (url.startsWith("/api/browser/state")) return jsonResponse({ browser: { available: false } });
        if (url === "/api/usage/overview") return jsonResponse({ error: { message: "not found" } }, 404);
        if (url.startsWith("/api/usage")) return jsonResponse({ showInChat: false });
        return jsonResponse({}, 200);
      }),
    );

    render(
      <LocaleProvider>
        <Shell session={SESSION} onSignOut={async () => undefined} />
      </LocaleProvider>,
    );

    // Open Settings via ⌘, shortcut, go to Permissions -> Spaces -> Open
    fireEvent.keyDown(window, { key: ",", metaKey: true });
    await screen.findByTestId("settings-modal");
    fireEvent.click(screen.getByTestId("settings-nav-permissions"));
    fireEvent.click(await screen.findByTestId("permissions-group-spaces"));
    fireEvent.click(await screen.findByTestId("permissions-open-space-99"));

    await waitFor(() => expect(screen.queryByTestId("settings-modal")).toBeNull());
    await screen.findByTestId("artifact-preview-html");
    expect(screen.getByTestId("view-title").textContent).toBe("Launch Board");
  });

  it("keeps Send feedback distinct from Copy system diagnostics in HelpPanel", async () => {
    window.localStorage.setItem("muse.locale", "en");
    const writeText = vi.fn(async () => undefined);
    Object.defineProperty(navigator, "clipboard", {
      value: { writeText },
      configurable: true,
    });
    vi.stubGlobal(
      "fetch",
      vi.fn(async () =>
        jsonResponse({
          service: "muse-control",
          version: "2.4.0",
          owner: { id: 1, createdAt: NOW },
          vault: { unlocked: true, algorithm: "aes-256-gcm" },
          sandbox: { status: "online", version: "0.9", latencyMs: 5 },
          assistant: {
            status: "connected",
            profile: {
              name: "Muse",
              locale: "en",
              avatar: { kind: "preset", preset: "phoenix", url: null },
              updatedAt: NOW,
            },
          },
        }),
      ),
    );

    render(
      <LocaleProvider>
        <HelpPanel />
      </LocaleProvider>,
    );

    await waitFor(() =>
      expect(screen.getByTestId("help-copy-diagnostics").textContent).toContain("2.4.0"),
    );

    fireEvent.click(screen.getByTestId("help-feedback"));
    await waitFor(() => expect(writeText).toHaveBeenCalledTimes(1));
    const feedbackPayload = String(writeText.mock.calls[0]?.[0] ?? "");
    expect(feedbackPayload).toContain("Feedback");
    expect(feedbackPayload).toContain('"version": "2.4.0"');
    expect(screen.getByTestId("help-notice").textContent).toBe(
      "Feedback template copied with system diagnostics.",
    );

    fireEvent.click(screen.getByTestId("help-copy-diagnostics"));
    await waitFor(() => expect(writeText).toHaveBeenCalledTimes(2));
    const diagPayload = String(writeText.mock.calls[1]?.[0] ?? "");
    expect(diagPayload).not.toBe(feedbackPayload);
    expect(screen.getByTestId("help-notice").textContent).toBe(
      "System diagnostics copied to clipboard.",
    );
  });
});

describe("Slice 4 — Views, Live Browser, ⌘K, Task Detail, and Library Rename Parity", () => {
  it("renders visible Ideas refresh button, Goals Plus icon, Skeleton loading, and DockedDiscussionLayout across Goals, Ideas, Feed, and SystemFiles", async () => {
    window.localStorage.setItem("muse.locale", "en");
    vi.stubGlobal("WebSocket", FakeWebSocket as unknown as typeof WebSocket);

    let resolveIdeas!: (r: Response) => void;
    let resolveGoals!: (r: Response) => void;
    vi.stubGlobal(
      "fetch",
      vi.fn((input: RequestInfo | URL) => {
        const url = String(input);
        if (url === "/api/ideas") {
          return new Promise<Response>((resolve) => {
            resolveIdeas = resolve;
          });
        }
        if (url === "/api/goals") {
          return new Promise<Response>((resolve) => {
            resolveGoals = resolve;
          });
        }
        if (url === "/api/routines") return Promise.resolve(jsonResponse({ routines: [] }));
        if (url === "/api/feed" || url.startsWith("/api/feed?")) {
          return Promise.resolve(jsonResponse({ posts: [], prompt: "" }));
        }
        if (url === "/api/system-files") {
          return Promise.resolve(
            jsonResponse({
              files: [
                {
                  name: "SOUL.md",
                  path: "SOUL.md",
                  kind: "file",
                  size: 16,
                  updatedAt: NOW,
                  description: "Identity",
                  editable: true,
                  isCore: true,
                },
              ],
            }),
          );
        }
        if (url.startsWith("/api/system-files/")) {
          return Promise.resolve(
            jsonResponse({
              name: "SOUL.md",
              path: "SOUL.md",
              kind: "file",
              size: 16,
              content: "# Soul\n",
              description: "Identity",
              editable: true,
              isCore: true,
              isBinary: false,
              updatedAt: NOW,
            }),
          );
        }
        return Promise.resolve(jsonResponse({}, 200));
      }),
    );

    const { unmount: unmountIdeas } = render(
      <LocaleProvider>
        <IdeasView onSendPrompt={() => undefined} />
      </LocaleProvider>,
    );
    const ideasRefresh = screen.getByTestId("ideas-refresh");
    expect(ideasRefresh.className).not.toContain("opacity-0");
    expect(parseFloat(getComputedStyle(ideasRefresh).opacity)).toBeGreaterThan(0.5);
    expect(screen.getByTestId("ideas-loading")).toBeTruthy();
    expect(
      document.querySelector('[data-slot="docked-discussion-layout"]'),
    ).toBeTruthy();
    resolveIdeas(jsonResponse({ ideas: [] }));
    await screen.findByTestId("ideas-empty");
    unmountIdeas();

    const { unmount: unmountGoals } = render(
      <LocaleProvider>
        <GoalsView />
      </LocaleProvider>,
    );
    const newGoalBtn = screen.getByTestId("goal-new");
    expect(newGoalBtn.querySelector("svg")?.getAttribute("class")).toContain(
      "lucide-plus",
    );
    expect(newGoalBtn.querySelector("svg")?.getAttribute("class")).not.toContain(
      "lucide-more-horizontal",
    );
    expect(screen.getByTestId("goals-loading")).toBeTruthy();
    expect(
      document.querySelector('[data-slot="docked-discussion-layout"]'),
    ).toBeTruthy();
    resolveGoals(jsonResponse({ goals: [] }));
    await waitFor(() => expect(screen.queryByTestId("goals-loading")).toBeNull());
    unmountGoals();

    const { unmount: unmountFeed } = render(
      <LocaleProvider>
        <FeedView />
      </LocaleProvider>,
    );
    expect(
      screen.getByTestId("feed-view").getAttribute("data-slot"),
    ).toBe("docked-discussion-layout");
    unmountFeed();

    render(
      <LocaleProvider>
        <SystemFilesWorkspace openFilePath="SOUL.md" />
      </LocaleProvider>,
    );
    await waitFor(() =>
      expect(
        document.querySelector('[data-slot="docked-discussion-layout"]'),
      ).toBeTruthy(),
    );
  });

  it("renders Minimize2 exit fullscreen button, header host badge, AlertBanner error, and clean icon-only buttons in LiveBrowserPanel", () => {
    window.localStorage.setItem("muse.locale", "en");
    const onToggleModal = vi.fn();
    const browser: BrowserStateDto = {
      available: true,
      availability: "ready",
      url: "https://docs.example.com/guide/security",
      title: "Security Guide",
      takeoverLocked: false,
      activeRunId: "run-1",
      activeThreadId: "main",
      detail: null,
      tabs: [],
      vncPort: null,
      vncPath: null,
    };

    render(
      <LocaleProvider>
        <LiveBrowserPanel
          browser={browser}
          modal
          actionPending={false}
          error="Connection dropped"
          onToggleModal={onToggleModal}
          onClose={() => undefined}
          onTakeover={async () => true}
          onRelease={async () => true}
        />
      </LocaleProvider>,
    );

    const exitBtn = screen.getByTestId("browser-exit-fullscreen");
    expect(exitBtn.getAttribute("aria-label")).toBe("Exit fullscreen");
    expect(exitBtn.querySelector("svg")?.getAttribute("class")).toContain(
      "lucide-minimize-2",
    );
    expect(exitBtn.querySelector("svg")?.hasAttribute("data-icon")).toBe(false);
    expect(
      screen.getByTestId("browser-panel-close").querySelector("svg")?.hasAttribute("data-icon"),
    ).toBe(false);

    fireEvent.click(exitBtn);
    expect(onToggleModal).toHaveBeenCalledTimes(1);

    // Header host badge visible while sr-only page url/title remain intact
    expect(screen.getByTestId("browser-header-host").textContent).toContain(
      "docs.example.com",
    );
    expect(screen.getByTestId("browser-page-url").textContent).toBe(
      "https://docs.example.com/guide/security",
    );
    expect(screen.getByTestId("browser-page-title").textContent).toBe(
      "Security Guide",
    );

    // Error uses AlertBanner (role="alert" with icon)
    const errBanner = screen.getByTestId("browser-error");
    expect(errBanner.getAttribute("role")).toBe("alert");
    expect(errBanner.querySelector("svg")).toBeTruthy();
  });

  it("updates CommandPalette placeholder for Feed & Ideas and uses EmptyState + AlertBanner in CommandPaletteDialog", async () => {
    window.localStorage.setItem("muse.locale", "en");
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => jsonResponse({ artifacts: [], goals: [], files: [], routines: [], posts: [], ideas: [], memories: [] })),
    );

    const { unmount } = render(
      <LocaleProvider>
        <CommandPalette
          open
          onClose={() => undefined}
          threads={[]}
          onSelectThread={() => undefined}
          onOpenSystemFile={() => undefined}
          onOpenArtifact={() => undefined}
          onOpenGoal={() => undefined}
          onOpenRoutine={() => undefined}
          onOpenMemory={() => undefined}
          onOpenFeed={() => undefined}
          onOpenIdeas={() => undefined}
        />
      </LocaleProvider>,
    );

    const input = screen.getByTestId("command-palette-input") as HTMLInputElement;
    expect(input.placeholder).toContain("Feed");
    expect(input.placeholder).toContain("Ideas");

    const empty = screen.getByTestId("command-palette-empty");
    expect(empty.getAttribute("data-slot")).toBe("empty-state");
    expect(empty.getAttribute("data-variant")).toBe("subtle");
    unmount();

    render(
      <CommandPaletteDialog
        open
        title="Search"
        placeholder="Search"
        closeLabel="Close"
        query="abc"
        onQueryChange={() => undefined}
        onClose={() => undefined}
        groups={[]}
        emptyText="No results"
        error="Search backend offline"
      />,
    );
    const err = screen.getByTestId("command-palette-error");
    expect(err.getAttribute("role")).toBe("alert");
    expect(err.textContent).toContain("Search backend offline");
  });

  it("migrates TaskDetail panels and GoalQuickStartDialog to AlertBanner, EmptyState subtle, and Separator", () => {
    window.localStorage.setItem("muse.locale", "en");
    const detail: RunDetailResponse = {
      id: "run-1",
      threadId: "main",
      title: "Inspect run",
      status: "failed",
      statusPhrase: null,
      summary: null,
      activitySummary: null,
      runKind: "chat",
      triggerMessageId: null,
      routineId: null,
      createdAt: NOW,
      updatedAt: NOW,
      startedAt: NOW,
      completedAt: NOW,
      inputTokens: 10,
      outputTokens: 5,
      estimatedCostUsd: 0,
      steps: [],
      subagents: [
        {
          index: 0,
          number: 1,
          label: "Worker 1",
          task: "Fetch docs",
          status: "completed",
          statusPhrase: null,
          summary: "Done",
          steps: [],
        },
      ],
      artifacts: [],
      browser: null,
    };

    const { container } = render(
      <LocaleProvider>
        <div>
          <TaskDetailStepDetail
            detail={detail}
            detailStep={{
              id: "step-1",
              kind: "model",
              iconKind: "tool",
              toolName: null,
              title: "Model turn",
              status: "failed",
              detail: null,
              output: null,
              error: "Rate limited",
              reasoning: null,
              summaryText: null,
              toolCalls: [],
              toolCallSummary: null,
              isEmptyModelTurn: false,
              durationMs: 120,
              inputTokens: 10,
              outputTokens: 0,
              artifacts: [],
              browserSnapshot: null,
              createdAt: NOW,
            }}
            browserFocused={false}
            browserBusy={false}
            browserError={null}
            onTakeover={() => undefined}
            onRelease={() => undefined}
          />
          <BrowserDetailBlock
            detail={detail}
            detailStep={null}
            browserBusy={false}
            browserError="Takeover timeout"
            onTakeover={() => undefined}
            onRelease={() => undefined}
            t={(s) => s}
          />
          <TaskDetailTimeline
            detail={detail}
            visibleMainSteps={[]}
            selectedId="summary"
            onSelectId={() => undefined}
            showModelTurns={false}
            onShowModelTurnsChange={() => undefined}
          />
          <GoalQuickStartDialog
            open
            title="New goal"
            values={{ title: "", description: "", checkInCron: "" }}
            onChange={() => undefined}
            onSubmit={(e) => e.preventDefault()}
            onCancel={() => undefined}
            error="Title is required"
            labels={{
              close: "Close",
              prompt: "Describe your goal",
              goalTitle: "Title",
              goalTitlePlaceholder: "Run 5k",
              description: "Plan",
              descriptionPlaceholder: "Notes",
              checkInCron: "Cron",
              checkInCronPlaceholder: "0 9 * * 1",
              advanced: "More",
              advancedHide: "Less",
              start: "Start",
              cancel: "Cancel",
            }}
          />
        </div>
      </LocaleProvider>,
    );

    expect(screen.getByTestId("task-step-empty").getAttribute("data-slot")).toBe("empty-state");
    expect(screen.getByTestId("task-step-empty").getAttribute("data-variant")).toBe("subtle");
    expect(screen.getByTestId("goal-quick-error").getAttribute("role")).toBe("alert");
    expect(screen.getByTestId("goal-quick-error").querySelector("svg")).toBeTruthy();
    expect(container.querySelector('[role="separator"]')).toBeTruthy();
    expect(
      screen
        .getAllByRole("alert", { hidden: true })
        .some((el) => el.textContent?.includes("Rate limited")),
    ).toBe(true);
  });

  it("enables artifact rename cleanly for non-HTML Markdown artifacts in LibraryView", async () => {
    window.localStorage.setItem("muse.locale", "en");
    vi.stubGlobal("WebSocket", FakeWebSocket as unknown as typeof WebSocket);

    const mdArtifact: ArtifactDto = {
      id: "art-md-1",
      threadId: "main",
      runId: "run-1",
      messageId: null,
      title: "Draft Notes",
      fileName: "draft-notes.md",
      kind: "markdown",
      mimeType: "text/markdown",
      size: 48,
      icon: null,
      pinned: false,
      createdAt: NOW,
      updatedAt: NOW,
      lastOpenedAt: NOW,
    };

    const renamedCalls: Array<{ id: string; title: string }> = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = String(input);
        if (url === "/api/artifacts") return jsonResponse({ artifacts: [mdArtifact] });
        if (url.endsWith("/content")) return new Response("# Draft\n", { status: 200 });
        if (url === `/api/artifacts/${mdArtifact.id}` && init?.method === "PATCH") {
          const body = JSON.parse(String(init.body ?? "{}")) as { title: string };
          renamedCalls.push({ id: mdArtifact.id, title: body.title });
          return jsonResponse({ artifact: { ...mdArtifact, title: body.title } });
        }
        return jsonResponse({}, 200);
      }),
    );

    render(
      <LocaleProvider>
        <LibraryView filter="documents" />
      </LocaleProvider>,
    );

    await screen.findByTestId("library-artifact-card");
    fireEvent.click(screen.getByTestId("library-artifact-card-more"));
    fireEvent.click(await screen.findByTestId("library-artifact-menu-rename"));
    const input = await screen.findByTestId("rename-space-input");
    fireEvent.change(input, { target: { value: "Final Notes" } });
    fireEvent.click(screen.getByTestId("rename-space-submit"));

    await waitFor(() =>
      expect(renamedCalls).toContainEqual({ id: "art-md-1", title: "Final Notes" }),
    );
    await waitFor(() =>
      expect(screen.getByTestId("library-artifact-card-title").textContent).toBe("Final Notes"),
    );
  });
});
