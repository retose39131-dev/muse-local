import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { AuditLogEntryDto, PolicyDto } from "@muse/shared";
import { LocaleProvider } from "../../src/lib/i18n";
import { queueRoutineEditDraft } from "../../src/lib/routine-edit-draft";
import { SettingsModal } from "../../src/components/settings/settings-modal";
import { PermissionsPolicyEditorPage } from "../../src/components/settings/permissions/permissions-policy-editor-page";
import { SentinelPoliciesPanel } from "../../src/components/sentinel/sentinel-policies-panel";
import { createRef } from "react";

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(body === null ? null : JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" },
  });
}

const SAMPLE_AUDIT_ENTRY: AuditLogEntryDto = {
  id: 1,
  threadId: "main",
  runId: "run-1",
  toolCallId: null,
  toolName: "http_fetch",
  actionKind: "http",
  target: "example.com",
  method: "GET",
  path: "/data",
  params: { query: "status" },
  decision: "allow",
  source: "rule",
  policyId: "p1",
  policyName: "Allow example",
  approvalId: null,
  approvalStatus: null,
  approvalFeedback: null,
  reason: "Matched policy",
  reasonCode: null,
  reasonParams: null,
  createdAt: "2026-12-30T09:00:00.000Z",
};

const SAMPLE_POLICY: PolicyDto = {
  id: "p1",
  name: "Allow example",
  effect: "allow",
  target: null,
  connector: null,
  action: null,
  host: "example.com",
  method: "GET",
  path: "/data",
  description: null,
  enabled: true,
  priority: 1,
  createdAt: "2026-12-30T09:00:00.000Z",
  updatedAt: "2026-12-30T09:00:00.000Z",
};

function stubPermissionsApi() {
  vi.stubGlobal(
    "fetch",
    vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url === "/api/settings/permission-presets") {
        return jsonResponse({
          presets: { connectorDefault: "partial", networkDefault: "partial" },
        });
      }
      if (url === "/api/sentinel/passthrough") {
        return jsonResponse({
          passthroughDomains: [
            {
              id: "d1",
              domain: "direct.example.com",
              description: "Local gateway",
              enabled: true,
              createdAt: "2026-12-30T09:00:00.000Z",
              updatedAt: "2026-12-30T09:00:00.000Z",
            },
          ],
        });
      }
      if (url === "/api/settings/permissions-overview") {
        return jsonResponse({
          groups: [
            { id: "connectors", count: 2, items: [] },
            { id: "tool_policies", count: 1, items: [] },
            { id: "websites", count: 2, items: [] },
            { id: "spaces", count: 0, items: [] },
            { id: "routines", count: 2, items: [] },
            { id: "direct_network", count: 1, items: [] },
          ],
        });
      }
      if (url === "/api/sentinel/policies") {
        return jsonResponse({ policies: [SAMPLE_POLICY] });
      }
      if (url.startsWith("/api/sentinel/audit")) {
        return jsonResponse({
          entries: [SAMPLE_AUDIT_ENTRY],
          total: 1,
          summary: { allow: 1, ask: 0, deny: 0, security: 0, promptInjection: 0 },
        });
      }
      if (url.startsWith("/api/approvals")) {
        return jsonResponse({ approvals: [] });
      }
      return jsonResponse({ error: { message: "not found" } }, 404);
    }),
  );
}

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  window.localStorage.clear();
});

describe("Slice 1 — Tab 7 Permissions & Embedded Sentinel parity", () => {
  it("renders Muse 1:1 Permissions overview with divided radio cards, 56px management rows, and full-row danger reset", async () => {
    stubPermissionsApi();
    render(
      <LocaleProvider>
        <SettingsModal
          onClose={() => undefined}
          theme="light"
          onSetTheme={() => undefined}
          accent="blue"
          onSetAccent={() => undefined}
          initialTab="permissions"
          onSignOut={() => undefined}
        />
      </LocaleProvider>,
    );

    await waitFor(() =>
      expect(screen.getByTestId("permissions-count-connectors").textContent).toBe("3"),
    );

    const panel = screen.getByTestId("settings-permissions-panel");
    expect(panel.className).toContain("gap-6");

    const presetSection = screen.getByTestId("permission-preset-settings");
    expect(presetSection.className).toContain("gap-6");
    // Both RadioCardGroups render inset hairline separators.
    expect(within(presetSection).getAllByRole("separator")).toHaveLength(2);

    // Uniform section headings use text-subheadline-emphasized.
    for (const headingText of ["连接器默认设置", "网页访问默认设置", "管理权限"]) {
      const heading = within(panel).getByText(headingText);
      expect(heading.className).toContain("text-subheadline-emphasized");
    }

    // Manage permissions group has 4 inset hairline separators for 5 rows, each >= 56px tall.
    const overviewGroup = screen.getByTestId("permissions-overview");
    expect(within(overviewGroup).getAllByRole("separator")).toHaveLength(4);
    const connectorsRow = screen.getByTestId("permissions-group-connectors");
    expect(connectorsRow.offsetHeight).toBeGreaterThanOrEqual(56);
    expect(connectorsRow.className).not.toContain("min-h-[40px]");

    // Bottom reset action is a full-row red SettingRow (>= 56px) inside a rounded-16 group.
    const resetRow = screen.getByTestId("permissions-reset-defaults");
    expect(resetRow.offsetHeight).toBeGreaterThanOrEqual(56);
    expect(resetRow.innerHTML).toContain("text-text-destructive");

    // Drill down to direct network detail uses Muse min-h-14 rows without arbitrary text-[12px].
    fireEvent.click(screen.getByTestId("permissions-group-direct_network"));
    const directRow = await screen.findByTestId("passthrough-domain-row");
    expect(directRow.offsetHeight).toBeGreaterThanOrEqual(56);
    expect(directRow.innerHTML).not.toContain("text-[12px]");
  });

  it("strips standalone hero chrome when SentinelView is embedded in PermissionsPolicyEditorPage while preserving h1/h2 and native selects", async () => {
    window.localStorage.setItem("muse.locale", "en");
    stubPermissionsApi();

    const { unmount } = render(
      <LocaleProvider>
        <PermissionsPolicyEditorPage
          title="Edit policy"
          prefill={{ nonce: 1, mode: "new" }}
          onClose={() => undefined}
        />
      </LocaleProvider>,
    );

    const editor = await screen.findByTestId("permissions-policy-editor");
    await waitFor(() => expect(screen.getByTestId("audit-entry")).toBeTruthy());

    // Embedded Sentinel keeps <h1> Sentinel and <h2> Audit log cleanly styled.
    const h1 = within(editor).getByRole("heading", { level: 1, name: "Sentinel" });
    expect(h1.className).toContain("text-title-3-emphasized");
    const h2 = within(editor).getByRole("heading", { level: 2, name: "Audit log" });
    expect(h2.className).toContain("text-subheadline-emphasized");
    expect(h2.className).not.toContain("uppercase");

    // No standalone blur hero, max-w-5xl, shadow-sm, or cramped 2-col desktop grid.
    expect(editor.innerHTML).not.toContain("h-[300px]");
    expect(editor.innerHTML).not.toContain("max-w-5xl");
    expect(editor.innerHTML).not.toContain("lg:grid-cols-[1.1fr_0.9fr]");
    expect(editor.innerHTML).not.toContain("shadow-sm");
    expect(editor.innerHTML).not.toContain("tracking-[0.14em]");

    // Audit entry params uses shared CodeBlock (bg-fill-code-block).
    const pre = screen.getByTestId("audit-entry").querySelector("pre");
    expect(pre?.className).toContain("bg-fill-code-block");

    // Native selects remain intact for verify-muse.mjs.
    for (const id of [
      "audit-filter-source",
      "audit-filter-reason",
      "sentinel-simulate-kind",
      "sentinel-simulate-taint",
      "policy-effect-select",
    ]) {
      expect(screen.getByTestId(id).tagName).toBe("SELECT");
    }
    unmount();

    // SentinelPoliciesPanel loading uses Skeleton instead of a plain <p>.
    render(
      <LocaleProvider>
        <SentinelPoliciesPanel
          policies={[]}
          loading={true}
          form={{
            name: "",
            effect: "ask",
            target: "",
            connector: "",
            action: "",
            host: "",
            method: "",
            path: "",
            description: "",
            enabled: true,
          }}
          editingId={null}
          busy={false}
          formRef={createRef<HTMLFormElement>()}
          onFormPatch={() => undefined}
          onSubmit={(event) => event.preventDefault()}
          onResetForm={() => undefined}
          onEdit={() => undefined}
          onDelete={() => undefined}
          onMove={() => undefined}
          onToggleEnabled={() => undefined}
        />
      </LocaleProvider>,
    );
    const list = screen.getByTestId("policy-list");
    expect(list.querySelector('[aria-busy="true"]')).toBeTruthy();
    expect(list.querySelector("p")).toBeNull();
  });
});

describe("Slice 2 — Tab 8 Channels / Notifications & Routines parity", () => {
  function stubNotificationsAndRoutinesApi() {
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL) => {
        const url = String(input);
        if (url === "/api/notifications/settings") {
          return jsonResponse({
            settings: {
              enabled: true,
              webPushEnabled: true,
              webhookEnabled: true,
              events: {
                approvalCreated: true,
                waitingTakeover: true,
                budgetExceeded: true,
                runCompleted: true,
                routinePaused: true,
              },
              quietHoursEnabled: false,
              quietStart: "23:00",
              quietEnd: "08:00",
              dedupWindowMinutes: 5,
              updatedAt: "2026-12-30T09:00:00.000Z",
            },
            vapidPublicKey: "BOrKey-123456789012345678901234",
          });
        }
        if (url === "/api/notifications/webhooks") {
          return jsonResponse({ webhooks: [] });
        }
        if (url.startsWith("/api/notifications/logs")) {
          return jsonResponse({ logs: [] });
        }
        if (url === "/api/heartbeat/settings") {
          return jsonResponse({
            enabled: true,
            intervalMinutes: 30,
            nextCheckAt: null,
            lastCheckedAt: null,
            updatedAt: "2026-12-30T09:00:00.000Z",
          });
        }
        if (url === "/api/settings/owner") {
          return jsonResponse({
            timezone: "Asia/Shanghai",
            updatedAt: "2026-12-30T09:00:00.000Z",
          });
        }
        if (url === "/api/routines") {
          return jsonResponse({
            routines: [
              {
                id: "r1",
                name: "Morning brief",
                scheduleType: "cron",
                cronExpression: "0 8 * * *",
                runAt: null,
                timezone: null,
                instruction: "Summarize today.",
                threadId: "main",
                enabled: true,
                consecutiveFailures: 0,
                failureThreshold: 3,
                pausedReason: null,
                lastRunId: null,
                lastRunAt: null,
                lastStatus: null,
                lastError: null,
                nextRunAt: "2026-12-31T00:00:00.000Z",
                completedAt: null,
                createdAt: "2026-12-30T09:00:00.000Z",
                updatedAt: "2026-12-30T09:00:00.000Z",
              },
            ],
          });
        }
        if (url.startsWith("/api/threads")) {
          return jsonResponse({
            threads: [
              {
                id: "main",
                kind: "main",
                title: "Main Chat",
                pinned: true,
                titleManuallySet: false,
                archived: false,
                createdAt: "2026-12-30T09:00:00.000Z",
                updatedAt: "2026-12-30T09:00:00.000Z",
              },
            ],
          });
        }
        return jsonResponse({ error: { message: "not found" } }, 404);
      }),
    );
  }

  it("renders calm Cloud Meta Muse 1:1 Channels drill-down root and opens each notification & routine subview cleanly", async () => {
    stubNotificationsAndRoutinesApi();
    render(
      <LocaleProvider>
        <SettingsModal
          onClose={() => undefined}
          theme="light"
          onSetTheme={() => undefined}
          accent="blue"
          onSetAccent={() => undefined}
          initialTab="notifications"
          onSignOut={() => undefined}
        />
      </LocaleProvider>,
    );

    const panel = await screen.findByTestId("settings-notifications-panel");
    expect(panel.textContent).toContain("在其他消息渠道中接收主动提醒并与你的 Muse 互动。");
    expect(within(panel).getByText("可用")).toBeTruthy();
    expect(within(panel).getByText("通知与主动巡检")).toBeTruthy();

    // Calm root shows drill-down rows with live summaries and zero stacked forms.
    const webPushRow = await screen.findByTestId("channels-open-web-push");
    const webhooksRow = screen.getByTestId("channels-open-webhooks");
    const deliveryRow = screen.getByTestId("channels-open-delivery");
    const antiNoiseRow = screen.getByTestId("channels-open-anti-noise");
    const heartbeatRow = screen.getByTestId("channels-open-heartbeat");
    const routinesRow = screen.getByTestId("channels-open-routines");
    const logsRow = screen.getByTestId("channels-open-logs");
    expect(screen.queryByTestId("webhook-form")).toBeNull();
    expect(screen.queryByTestId("anti-noise-settings-card")).toBeNull();
    expect(screen.queryByTestId("heartbeat-settings-card")).toBeNull();
    expect(screen.queryByTestId("routine-card")).toBeNull();
    expect(webPushRow.querySelector("span.size-8.rounded-8")).toBeTruthy();
    expect(webhooksRow.querySelector("span.size-8.rounded-8")).toBeTruthy();
    await waitFor(() => {
      expect(webPushRow.textContent).toContain("未订阅");
      expect(webhooksRow.textContent).toContain("已配置 0 个");
      expect(deliveryRow.textContent).toContain("开启");
      expect(antiNoiseRow.textContent).toContain("关闭");
      expect(heartbeatRow.textContent).toContain("每 30 分钟");
      expect(logsRow.textContent).toContain("0");
    });

    // Drill into Web Push subview and verify notifications-panel + web-push-status.
    fireEvent.click(webPushRow);
    await screen.findByTestId("notifications-panel");
    const pushStatus = await screen.findByTestId("web-push-status");
    expect(pushStatus.tagName).toBe("SPAN");
    expect(pushStatus.className).toContain("text-caption-");
    expect(screen.queryByTestId("webhook-form")).toBeNull();
    fireEvent.click(screen.getByTestId("channels-subpage-back"));
    await screen.findByTestId("channels-open-webhooks");

    // Drill into Webhooks subview.
    fireEvent.click(screen.getByTestId("channels-open-webhooks"));
    await screen.findByTestId("notifications-panel");
    await screen.findByTestId("webhook-form");
    expect(screen.queryByTestId("anti-noise-settings-card")).toBeNull();
    fireEvent.click(screen.getByTestId("channels-subpage-back"));

    // Drill into Delivery preferences subview (real Radix Switch).
    fireEvent.click(await screen.findByTestId("channels-open-delivery"));
    const webPushSwitch = await screen.findByTestId("notification-toggle-webPushEnabled");
    expect(webPushSwitch.getAttribute("role")).toBe("switch");
    expect(webPushSwitch.getAttribute("aria-checked")).toBe("true");
    fireEvent.click(screen.getByTestId("channels-subpage-back"));

    // Drill into Anti-noise gating subview.
    fireEvent.click(await screen.findByTestId("channels-open-anti-noise"));
    await screen.findByTestId("anti-noise-settings-card");
    fireEvent.click(screen.getByTestId("channels-subpage-back"));

    // Drill into Heartbeat check-ins subview.
    fireEvent.click(await screen.findByTestId("channels-open-heartbeat"));
    await screen.findByTestId("heartbeat-settings-card");
    fireEvent.click(screen.getByTestId("channels-subpage-back"));

    // Drill into Scheduled Routines subview.
    fireEvent.click(await screen.findByTestId("channels-open-routines"));
    const routineCard = await screen.findByTestId("routine-card");
    expect(routineCard.className).toContain("bg-fill-secondary-elevated");
    expect(routineCard.className).toContain("rounded-16");
    expect(within(panel).queryByRole("heading", { level: 1 })).toBeNull();
    fireEvent.click(screen.getByTestId("channels-subpage-back"));

    // Drill into Recent deliveries subview.
    fireEvent.click(await screen.findByTestId("channels-open-logs"));
    await screen.findByTestId("notification-logs-refresh");
    expect(panel.innerHTML).not.toContain("uppercase");
    expect(panel.innerHTML).not.toContain("mt-10");
    fireEvent.click(screen.getByTestId("channels-subpage-back"));
    await screen.findByTestId("channels-open-web-push");
  });
});

describe("Slice 3 — Tab 9 Devices parity", () => {
  it("renders Cloud Meta Muse 1:1 Devices drill-down list, concise metadata, detail subview, and current-session ConfirmBar", async () => {
    let resolveSessions!: (response: Response) => void;
    const pendingSessions = new Promise<Response>((resolve) => {
      resolveSessions = resolve;
    });
    const deletedUrls: string[] = [];

    vi.stubGlobal(
      "fetch",
      vi.fn((input: RequestInfo | URL, init: RequestInit = {}) => {
        const url = String(input);
        const method = init.method ?? "GET";
        if (url === "/api/auth/sessions" && method === "GET") {
          return pendingSessions;
        }
        if (url.startsWith("/api/auth/sessions/") && method === "DELETE") {
          deletedUrls.push(url);
          return Promise.resolve(new Response(null, { status: 204 }));
        }
        return Promise.resolve(jsonResponse({}));
      }),
    );

    render(
      <LocaleProvider>
        <SettingsModal
          onClose={() => undefined}
          theme="light"
          onSetTheme={() => undefined}
          accent="blue"
          onSetAccent={() => undefined}
          initialTab="devices"
          onSignOut={() => undefined}
        />
      </LocaleProvider>,
    );

    // Loading skeleton uses rounded-10 square icon placeholder matching the real row.
    const loading = await screen.findByTestId("sessions-loading");
    expect(loading.innerHTML).toContain("rounded-10");
    expect(loading.innerHTML).not.toContain("rounded-full");

    resolveSessions(
      jsonResponse({
        sessions: [
          {
            id: "s-mobile",
            createdAt: "2026-11-27T08:00:00.000Z",
            lastSeenAt: "2026-11-27T09:00:00.000Z",
            expiresAt: "2027-01-27T08:00:00.000Z",
            current: true,
            userAgent: "Mozilla/5.0 (Linux; Android 14; SM-G996U1) Chrome/131.0 Mobile",
          },
          {
            id: "s-desktop",
            createdAt: "2026-11-26T08:00:00.000Z",
            lastSeenAt: "2026-11-27T07:00:00.000Z",
            expiresAt: "2027-01-26T08:00:00.000Z",
            current: false,
            userAgent: "Mozilla/5.0 (Macintosh; Intel Mac OS X) Firefox/133.0",
          },
        ],
      }),
    );

    const list = await screen.findByTestId("owner-sessions-list");
    await waitFor(() => expect(within(list).getAllByTestId("session-row")).toHaveLength(2));

    // Inset hairline divider between rows; zero inline Revoke buttons cluttering root rows.
    expect(within(list).getAllByRole("separator")).toHaveLength(1);
    expect(screen.queryByTestId("session-revoke")).toBeNull();

    const rows = within(list).getAllByTestId("session-row");
    // Mobile row gets Smartphone tile, chevron disclosure, and concise subtitle (not verbose 2-timestamp string).
    const mobileTile = within(rows[0]!).getByTestId("session-device-icon");
    expect(mobileTile.getAttribute("data-device-kind")).toBe("mobile");
    expect(mobileTile.className).toContain("size-9");
    expect(mobileTile.className).toContain("rounded-10");
    expect(mobileTile.className).toContain("bg-fill-primary");
    expect(mobileTile.querySelector("svg")?.getAttribute("class")).toContain("lucide-smartphone");
    expect(rows[0]!.textContent).toContain("Chrome · Android");
    expect(rows[0]!.textContent).not.toContain("最近活跃");
    expect(rows[0]!.querySelector("svg.lucide-chevron-right")).toBeTruthy();

    // Desktop row gets Monitor tile and concise macOS subtitle.
    const desktopTile = within(rows[1]!).getByTestId("session-device-icon");
    expect(desktopTile.getAttribute("data-device-kind")).toBe("desktop");
    expect(desktopTile.className).toContain("size-9");
    expect(desktopTile.className).toContain("rounded-10");
    expect(desktopTile.querySelector("svg")?.getAttribute("class")).toContain("lucide-monitor");
    expect(rows[1]!.textContent).toContain("Firefox · macOS");
    expect(rows[1]!.textContent).not.toContain("最近活跃");
    expect(rows[1]!.querySelector("svg.lucide-chevron-right")).toBeTruthy();

    // Separate red sign-out-other-devices card is rendered below the list.
    expect(screen.getByTestId("sessions-revoke-others")).toBeTruthy();

    // Drill into current device detail -> clicking Revoke opens ConfirmBar instead of immediately revoking.
    fireEvent.click(rows[0]!);
    await screen.findByTestId("devices-subpage-back");
    expect(screen.getByTestId("settings-devices-panel").textContent).toContain("登录时间");
    expect(screen.getByTestId("settings-devices-panel").textContent).toContain("最近活跃");
    fireEvent.click(screen.getByTestId("session-revoke"));
    const confirmBar = await screen.findByTestId("session-revoke-current-confirm");
    expect(deletedUrls).toHaveLength(0);
    fireEvent.click(within(confirmBar).getByRole("button", { name: "取消" }));
    expect(screen.queryByTestId("session-revoke-current-confirm")).toBeNull();

    // Back to root, drill into non-current desktop device, and revoke directly -> returns to root with notice.
    fireEvent.click(screen.getByTestId("devices-subpage-back"));
    const rootRows = await screen.findAllByTestId("session-row");
    fireEvent.click(rootRows[1]!);
    await screen.findByTestId("devices-subpage-back");
    fireEvent.click(screen.getByTestId("session-revoke"));
    await waitFor(() => expect(deletedUrls).toEqual(["/api/auth/sessions/s-desktop"]));
    await waitFor(() => expect(screen.getAllByTestId("session-row")).toHaveLength(1));
    expect(screen.getByTestId("sessions-notice")).toBeTruthy();
  });
});

describe("Slice 4 — Tab 10 Data Controls, Embedded Memory & Sandbox Reset parity", () => {
  it("renders Cloud Meta Muse 1:1 4-block Data Controls root with real auto-extract Switch, privacy modal, and Memory/Reset drill-down subviews", async () => {
    let autoExtract = true;
    const memoryUpdates: Array<Record<string, unknown>> = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = String(input);
        const method = init?.method ?? "GET";
        if (url.startsWith("/api/memories")) {
          return jsonResponse({
            memories: [
              {
                id: 1,
                content: "Prefers concise summaries.",
                category: "preference",
                pinned: true,
                sourceThreadId: null,
                sourceRunId: null,
                hasEmbedding: false,
                createdAt: "2026-12-30T09:00:00.000Z",
                updatedAt: "2026-12-30T09:00:00.000Z",
              },
            ],
          });
        }
        if (url === "/api/settings/memory" && method === "GET") {
          return jsonResponse({
            autoExtract,
            embedding: { provider: null, model: null, configured: false },
          });
        }
        if (url === "/api/settings/memory" && method === "PUT") {
          const patch = JSON.parse(String(init?.body ?? "{}")) as { autoExtract?: boolean };
          memoryUpdates.push(patch);
          if (typeof patch.autoExtract === "boolean") autoExtract = patch.autoExtract;
          return jsonResponse({
            autoExtract,
            embedding: { provider: null, model: null, configured: false },
          });
        }
        if (url === "/api/settings/models") {
          return jsonResponse({ providers: [], routes: {} });
        }
        return jsonResponse({ error: { message: "not found" } }, 404);
      }),
    );

    render(
      <LocaleProvider>
        <SettingsModal
          onClose={() => undefined}
          theme="light"
          onSetTheme={() => undefined}
          accent="blue"
          onSetAccent={() => undefined}
          initialTab="data"
          onSignOut={() => undefined}
        />
      </LocaleProvider>,
    );

    const panel = await screen.findByTestId("settings-data-panel");

    // Zero always-visible Type RESET box on root.
    expect(screen.queryByTestId("data-reset-confirmation")).toBeNull();
    expect(screen.queryByTestId("data-memory-import-form")).toBeNull();

    // Block 1: privacy card has bare ShieldCheck, no size-10 box, no green badge, and blue Learn more opening local ModalDialog with DialogHeader.
    const privacy = screen.getByTestId("data-privacy-card");
    expect(privacy.textContent).toContain("我们重视你的隐私");
    expect(privacy.innerHTML).not.toContain("size-10");
    expect(privacy.innerHTML).not.toContain("bg-status-success-tint");
    const learnMore = within(privacy).getByTestId("data-privacy-learn-more");
    expect(learnMore.className).toContain("text-accent");
    fireEvent.click(learnMore);
    const privacyDialog = await screen.findByTestId("data-privacy-dialog");
    expect(within(privacyDialog).getByTestId("data-privacy-detail")).toBeTruthy();
    fireEvent.click(within(privacyDialog).getByRole("button", { name: "关闭" }));
    expect(screen.queryByTestId("data-privacy-dialog")).toBeNull();

    // Block 2: real Automatic memory distillation Switch wired to useMemorySettings() + footer caption.
    const autoExtractCard = screen.getByTestId("data-auto-extract-card");
    const autoToggle = within(autoExtractCard).getByTestId("data-auto-extract-toggle");
    expect(autoToggle.getAttribute("role")).toBe("switch");
    await waitFor(() => expect(autoToggle.hasAttribute("disabled")).toBe(false));
    expect(autoToggle.getAttribute("aria-checked")).toBe("true");
    fireEvent.click(autoToggle);
    await waitFor(() => expect(memoryUpdates).toEqual([{ autoExtract: false }]));
    await waitFor(() => expect(autoToggle.getAttribute("aria-checked")).toBe("false"));

    // Block 3: single divided 2-row action card with data-memory-open & data-export-all (导出你的信息).
    const memoryCard = screen.getByTestId("data-memory-card");
    const exportCard = screen.getByTestId("data-export-card");
    expect(memoryCard.innerHTML).not.toContain("size-10");
    expect(exportCard.innerHTML).not.toContain("size-10");
    expect(screen.getByTestId("data-memory-open").textContent).toContain("导入和管理记忆");
    expect(screen.getByTestId("data-export-all").textContent).toContain("导出你的信息");

    // Block 4: single-row red Reset Muse trigger with footer caption.
    const resetCard = screen.getByTestId("data-reset-card");
    expect(resetCard.innerHTML).toContain("text-text-destructive");
    expect(screen.getByTestId("data-reset-open").textContent).toContain("重置 Muse");

    // Drill into Memory & Import subview -> open Memory manager dialog -> return to root.
    fireEvent.click(screen.getByTestId("data-memory-open"));
    await screen.findByTestId("data-subpage-back");
    fireEvent.click(await screen.findByTestId("memory-manage-open"));
    const dialog = await screen.findByTestId("memory-manager-dialog");
    await waitFor(() => expect(within(dialog).getByTestId("memory-card")).toBeTruthy());
    expect(dialog.innerHTML).not.toContain("h-[300px]");
    expect(dialog.innerHTML).not.toContain("max-w-4xl");
    expect(dialog.innerHTML).not.toContain("uppercase");
    expect(dialog.innerHTML).not.toContain("mt-10");
    expect(dialog.innerHTML).not.toContain("shadow-sm");
    const dialogSwitch = await within(dialog).findByTestId("memory-auto-extract-toggle");
    expect(dialogSwitch.getAttribute("role")).toBe("switch");
    expect(dialogSwitch.getAttribute("aria-checked")).toBe("false");
    fireEvent.click(screen.getByTestId("memory-manager-close"));
    fireEvent.click(screen.getByTestId("data-subpage-back"));
    await screen.findByTestId("data-reset-open");

    // Drill into Reset Muse subview -> verify DataResetCard & embedded SandboxResetPanel -> return to root.
    fireEvent.click(screen.getByTestId("data-reset-open"));
    await screen.findByTestId("data-subpage-back");
    expect(await screen.findByTestId("data-reset-confirmation")).toBeTruthy();
    fireEvent.click(screen.getByTestId("sandbox-reset-toggle"));
    const sandboxPanel = await screen.findByTestId("sandbox-reset-panel");
    expect(sandboxPanel.className).not.toContain("mt-10");
    expect(sandboxPanel.innerHTML).not.toContain("uppercase");
    fireEvent.click(screen.getByTestId("data-subpage-back"));
    await screen.findByTestId("data-privacy-card");
    expect(panel).toBeTruthy();
  });
});

describe("Slice 5 — Tabs 11 & 12 Help & Support + Legal parity", () => {
  it("renders Muse 1:1 3-card Help panel with ArrowUpRight, Bug icon, DialogHeader InfoModal, and no redundant section label", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL) => {
        if (String(input) === "/api/system/overview") {
          return jsonResponse({
            service: "muse-control",
            version: "2.1.0",
            owner: { id: 1, createdAt: "2026-01-01T00:00:00.000Z" },
            vault: { unlocked: true, algorithm: "aes-256-gcm" },
            sandbox: { status: "online", version: "0.9", latencyMs: 5 },
            assistant: {
              status: "connected",
              profile: {
                name: "Muse",
                locale: "zh-CN",
                avatar: { kind: "preset", preset: "phoenix", url: null },
                updatedAt: "2026-01-01T00:00:00.000Z",
              },
            },
          });
        }
        return jsonResponse({});
      }),
    );

    render(
      <LocaleProvider>
        <SettingsModal
          onClose={() => undefined}
          theme="light"
          onSetTheme={() => undefined}
          accent="blue"
          onSetAccent={() => undefined}
          initialTab="help"
          onSignOut={() => undefined}
        />
      </LocaleProvider>,
    );

    const panel = await screen.findByTestId("settings-help-panel");
    // No redundant "帮助与支持" section heading inside the panel body (header owns it).
    expect(within(panel).queryByRole("heading", { name: "帮助与支持" })).toBeNull();
    // Self-hosted instance section heading exists.
    expect(within(panel).getByText("本机实例")).toBeTruthy();

    // Card 1: Muse Help Center uses ArrowUpRight (not boxed ExternalLink) and has no leading icon.
    const docsLink = screen.getByTestId("help-docs-link");
    expect(docsLink.tagName).toBe("A");
    expect(docsLink.querySelectorAll("svg")).toHaveLength(1);
    expect(docsLink.querySelector("svg")?.getAttribute("class")).toContain("lucide-arrow-up-right");

    const feedbackBtn = screen.getByTestId("help-feedback");
    expect(feedbackBtn.querySelectorAll("svg")).toHaveLength(1);
    expect(feedbackBtn.querySelector("svg")?.getAttribute("class")).toContain("lucide-chevron-right");

    // Card 2: Report an issue has trailing Bug icon and no leading icon.
    const reportLink = screen.getByTestId("help-report-issue");
    expect(reportLink.tagName).toBe("A");
    expect(reportLink.querySelectorAll("svg")).toHaveLength(1);
    expect(reportLink.querySelector("svg")?.getAttribute("class")).toContain("lucide-bug");

    // Card 3: Diagnostics shows version cleanly; security modal uses DialogHeader with top-right X.
    await waitFor(() =>
      expect(screen.getByTestId("help-copy-diagnostics").textContent).toContain("2.1.0"),
    );
    fireEvent.click(screen.getByTestId("help-security-architecture"));
    const modal = screen.getByTestId("settings-info-modal");
    const closeBtn = within(modal).getByRole("button", { name: "关闭" });
    expect(closeBtn.querySelector("svg")?.getAttribute("class")).toContain("lucide-x");
    fireEvent.click(closeBtn);
    expect(screen.queryByTestId("settings-info-modal")).toBeNull();
  });

  it("renders Muse 1:1 Legal panel with dark disclaimer + blue Learn more modal and 5 clean ArrowUpRight rows", async () => {
    render(
      <LocaleProvider>
        <SettingsModal
          onClose={() => undefined}
          theme="light"
          onSetTheme={() => undefined}
          accent="blue"
          onSetAccent={() => undefined}
          initialTab="legal"
          onSignOut={() => undefined}
        />
      </LocaleProvider>,
    );

    const panel = await screen.findByTestId("settings-legal-panel");
    // No redundant "法律信息" heading inside panel body.
    expect(within(panel).queryByRole("heading", { name: "法律信息" })).toBeNull();

    // Disclaimer paragraph uses primary text color + inline blue Learn more trigger.
    const learnMore = within(panel).getByTestId("legal-learn-more");
    expect(learnMore.className).toContain("text-accent");
    expect(learnMore.parentElement?.className).toContain("text-text-primary");
    fireEvent.click(learnMore);
    const disclaimerModal = screen.getByTestId("settings-info-modal");
    expect(disclaimerModal).toBeTruthy();
    fireEvent.click(within(disclaimerModal).getByRole("button", { name: "关闭" }));
    expect(screen.queryByTestId("settings-info-modal")).toBeNull();

    // Single divided card with 5 rows (4 buttons + 1 link), 4 separators, zero leading icons, zero "查看本地条款" subtitles.
    expect(within(panel).getAllByRole("separator")).toHaveLength(4);
    expect(panel.textContent).not.toContain("查看本地条款");
    const policyButtons = within(panel).getAllByTestId(/^legal-row-/);
    expect(policyButtons).toHaveLength(4);
    for (const row of policyButtons) {
      expect(row.tagName).toBe("BUTTON");
      expect(row.querySelectorAll("svg")).toHaveLength(1);
      expect(row.querySelector("svg")?.getAttribute("class")).toContain("lucide-arrow-up-right");
    }
    const docsLink = screen.getByTestId("legal-docs-link");
    expect(docsLink.tagName).toBe("A");
    expect(docsLink.querySelectorAll("svg")).toHaveLength(1);
    expect(docsLink.querySelector("svg")?.getAttribute("class")).toContain("lucide-arrow-up-right");
  });

  it("drills directly into Channels -> Scheduled Routines when a Routine edit draft is queued from ⌘K or Drawer", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL) => {
        const url = String(input);
        if (url === "/api/routines") {
          return jsonResponse({
            routines: [
              {
                id: "r-deep",
                name: "Morning briefing",
                description: "Daily digest",
                prompt: "Summarize news",
                schedule: "0 9 * * *",
                scheduleKind: "cron",
                timezone: "Asia/Shanghai",
                enabled: true,
                nextRunAt: "2026-12-31T01:00:00.000Z",
                lastRunAt: null,
                createdAt: "2026-12-30T00:00:00.000Z",
                updatedAt: "2026-12-30T00:00:00.000Z",
              },
            ],
          });
        }
        if (url.startsWith("/api/threads")) {
          return jsonResponse({
            threads: [{ id: "main", title: "Main chat", archived: false }],
          });
        }
        if (url === "/api/settings/owner") {
          return jsonResponse({ timezone: "Asia/Shanghai" });
        }
        return jsonResponse({});
      }),
    );

    queueRoutineEditDraft("r-deep");
    render(
      <LocaleProvider>
        <SettingsModal
          onClose={() => undefined}
          theme="light"
          onSetTheme={() => undefined}
          accent="blue"
          onSetAccent={() => undefined}
          initialTab="notifications"
          onSignOut={() => undefined}
        />
      </LocaleProvider>,
    );

    await screen.findByTestId("channels-subpage-back");
    await screen.findByTestId("routines-view");
    expect(screen.queryByTestId("channels-open-routines")).toBeNull();
  });
});
