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
  ApprovalDecisionRequest,
  ApprovalDto,
  AuditLogEntryDto,
  PolicyDto,
} from "@muse/shared";
import { LocaleProvider } from "../../src/lib/i18n";
import { AssistantDrawer } from "../../src/components/assistant-drawer";
import { SettingsModal } from "../../src/components/settings/settings-modal";

class FakeWebSocket {
  static OPEN = 1;
  readyState = FakeWebSocket.OPEN;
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
    id: "approval-http-1",
    runId: "run-1",
    threadId: "main",
    toolCallId: "call-1",
    toolName: "http_post",
    actionKind: "http",
    target: "api.example.com",
    method: "POST",
    path: "/v1/webhooks/unbrokenendpointtoken1234567890abcdefghijklmnopqrstuvwxyz",
    params: {
      url: "https://api.example.com/v1/webhooks/unbrokenendpointtoken1234567890abcdefghijklmnopqrstuvwxyz",
      payload: { event: "deploy", tag: "v1.2.3" },
    },
    editedParams: null,
    status: "pending",
    decisionKind: "pending",
    decision: "pending",
    decisionScope: "once",
    riskLevel: "write",
    riskCategory: null,
    canAlwaysAllow: true,
    site: "api.example.com",
    feedback: null,
    remember: false,
    policyId: null,
    policyRevoked: false,
    humanTitle: "POST request to api.example.com",
    humanDescription: "Muse wants to POST a deployment payload to api.example.com.",
    iconKind: "web",
    createdAt: NOW,
    expiresAt: "2026-12-31T09:00:00.000Z",
    decidedAt: null,
    ...overrides,
  };
}

function stubDrawerApi(initialApprovals: ApprovalDto[]) {
  let approvals = [...initialApprovals];
  const decisions: Array<{ id: string; body: ApprovalDecisionRequest }> = [];

  vi.stubGlobal("WebSocket", FakeWebSocket as unknown as typeof WebSocket);
  vi.stubGlobal(
    "fetch",
    vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      const method = init?.method ?? "GET";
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
      if (url === "/api/sentinel/policies") return jsonResponse({ policies: [] });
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
      const decideMatch = /^\/api\/approvals\/([^/]+)\/decision$/.exec(url);
      if (decideMatch && method === "POST") {
        const id = decodeURIComponent(decideMatch[1]!);
        const body = JSON.parse(String(init?.body ?? "{}")) as ApprovalDecisionRequest;
        decisions.push({ id, body });
        const existing = approvals.find((item) => item.id === id) ?? approvals[0]!;
        const updated: ApprovalDto = {
          ...existing,
          status:
            body.action === "deny"
              ? "denied"
              : body.action === "edit_approve"
                ? "edited"
                : "approved",
          decisionKind:
            body.action === "deny"
              ? "denied"
              : body.scope === "always"
                ? "approved_always"
                : body.scope === "site"
                  ? "approved_site"
                  : body.scope === "task"
                    ? "approved_task"
                    : "approved_once",
          decision: body.action === "deny" ? "denied" : "approved_once",
          decisionScope: body.scope ?? "once",
          editedParams: body.action === "edit_approve" ? (body.params ?? null) : null,
          feedback: body.action === "deny" ? (body.feedback ?? null) : null,
          decidedAt: NOW,
        };
        approvals = approvals.map((item) => (item.id === id ? updated : item));
        return jsonResponse({ approval: updated });
      }
      return jsonResponse({ error: { message: "not found" } }, 404);
    }),
  );

  return { decisions };
}

function assertNoDrawerHorizontalOverflow(card: HTMLElement) {
  const drawer = screen.getByTestId("assistant-drawer-inner");
  const panel = screen.getByTestId("assistant-sentinel-panel");
  const scrollHost = panel.parentElement!;
  const drawerRect = drawer.getBoundingClientRect();
  const cardRect = card.getBoundingClientRect();
  expect(drawerRect.width).toBeLessThanOrEqual(362);
  expect(cardRect.right).toBeLessThanOrEqual(drawerRect.right + 1);
  expect(card.scrollWidth).toBeLessThanOrEqual(card.clientWidth + 1);
  expect(scrollHost.scrollWidth).toBeLessThanOrEqual(scrollHost.clientWidth + 1);
}

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  window.localStorage.clear();
});

describe("Gap 1 — Right Drawer Tab 1 full ApprovalCard parity", () => {
  it("supports all 5-tier HITL decisions in the 360px drawer without horizontal overflow", async () => {
    await page.viewport(1280, 860);
    window.localStorage.setItem("muse.locale", "en");

    const httpApprovalOnce = makeApproval({ id: "ap-once" });
    const httpApprovalTask = makeApproval({ id: "ap-task" });
    const httpApprovalSite = makeApproval({ id: "ap-site" });
    const httpApprovalAlways = makeApproval({ id: "ap-always" });

    const { decisions } = stubDrawerApi([
      httpApprovalOnce,
      httpApprovalTask,
      httpApprovalSite,
      httpApprovalAlways,
    ]);

    render(
      <LocaleProvider>
        <AssistantDrawer
          open
          onClose={() => undefined}
          tabRequest={{ tab: 1, nonce: 1 }}
        />
      </LocaleProvider>,
    );

    const items = await screen.findAllByTestId("drawer-approval-item");
    expect(items).toHaveLength(4);

    // Every pending drawer item mounts compact ApprovalCard and stays inside 360px width.
    const firstCard = within(items[0]!).getByTestId("approval-card");
    expect(firstCard.getAttribute("data-density")).toBe("compact");
    assertNoDrawerHorizontalOverflow(firstCard);

    // Tier 1: Allow once
    fireEvent.click(within(items[0]!).getByTestId("approval-approve"));
    await waitFor(() =>
      expect(decisions).toContainEqual({
        id: "ap-once",
        body: { action: "approve", scope: "once" },
      }),
    );

    // Tier 2: Expand & Allow for this task (run)
    const taskItem = screen
      .getAllByTestId("drawer-approval-item")
      .find((el) => el.querySelector('[data-approval-id="ap-task"]'))!;
    fireEvent.click(within(taskItem).getByTestId("approval-compact-expand"));
    const taskCard = within(taskItem).getByTestId("approval-card");
    expect(within(taskItem).getByTestId("approval-compact-details")).toBeTruthy();
    assertNoDrawerHorizontalOverflow(taskCard);
    fireEvent.click(within(taskItem).getByTestId("approval-allow-task"));
    await waitFor(() =>
      expect(decisions).toContainEqual({
        id: "ap-task",
        body: { action: "approve", scope: "task" },
      }),
    );

    // Tier 3: Expand & Allow for this site (HTTP)
    const siteItem = screen
      .getAllByTestId("drawer-approval-item")
      .find((el) => el.querySelector('[data-approval-id="ap-site"]'))!;
    fireEvent.click(within(siteItem).getByTestId("approval-compact-expand"));
    fireEvent.click(within(siteItem).getByTestId("approval-allow-site"));
    await waitFor(() =>
      expect(decisions).toContainEqual({
        id: "ap-site",
        body: { action: "approve", scope: "site" },
      }),
    );

    // Tier 4: Expand & Always allow
    const alwaysItem = screen
      .getAllByTestId("drawer-approval-item")
      .find((el) => el.querySelector('[data-approval-id="ap-always"]'))!;
    fireEvent.click(within(alwaysItem).getByTestId("approval-compact-expand"));
    fireEvent.click(within(alwaysItem).getByTestId("approval-allow-always"));
    await waitFor(() =>
      expect(decisions).toContainEqual({
        id: "ap-always",
        body: { action: "approve", scope: "always" },
      }),
    );
  });

  it("renders structured RiskPreview, disables Always allow on Sensitive Write, and supports Deny with feedback in the 360px drawer", async () => {
    await page.viewport(1280, 860);
    window.localStorage.setItem("muse.locale", "en");

    const sensitive = makeApproval({
      id: "ap-sensitive",
      actionKind: "tool",
      toolName: "browser_fill_credential",
      target: "browser",
      method: "browser_fill_credential",
      path: null,
      site: null,
      params: { credentialId: "cred-1", host: "accounts.example.com" },
      riskLevel: "sensitive_write",
      riskCategory: "credential_fill",
      canAlwaysAllow: false,
      humanTitle: "Fill saved login credentials",
      humanDescription:
        "Muse wants to fill your saved password for accounts.example.com.",
    });

    const { decisions } = stubDrawerApi([sensitive]);

    render(
      <LocaleProvider>
        <AssistantDrawer
          open
          onClose={() => undefined}
          tabRequest={{ tab: 1, nonce: 1 }}
        />
      </LocaleProvider>,
    );

    const item = await screen.findByTestId("drawer-approval-item");
    const card = within(item).getByTestId("approval-card");
    expect(within(item).queryByTestId("approval-quick-always")).toBeNull();

    // Expand to verify structured RiskPreview and disabled Always allow note.
    fireEvent.click(within(item).getByTestId("approval-compact-expand"));
    expect(within(item).getByTestId("approval-risk-preview")).toBeTruthy();
    expect(within(item).getByTestId("approval-risk-badge")).toBeTruthy();
    expect(within(item).queryByTestId("approval-allow-always")).toBeNull();
    expect(within(item).getByTestId("approval-always-disabled-note")).toBeTruthy();
    assertNoDrawerHorizontalOverflow(card);

    // Deny with feedback
    fireEvent.click(within(item).getByTestId("approval-deny-toggle"));
    const feedbackInput = within(item).getByTestId("approval-deny-feedback");
    assertNoDrawerHorizontalOverflow(card);
    fireEvent.change(feedbackInput, {
      target: { value: "I will log in manually via Takeover." },
    });
    fireEvent.click(within(item).getByTestId("approval-deny-submit"));
    await waitFor(() =>
      expect(decisions).toContainEqual({
        id: "ap-sensitive",
        body: {
          action: "deny",
          feedback: "I will log in manually via Takeover.",
        },
      }),
    );
  });

  it("supports Edit & Approve for email, calendar, and JSON params inside the 360px drawer without overflow", async () => {
    await page.viewport(1280, 860);
    window.localStorage.setItem("muse.locale", "en");

    const emailApproval = makeApproval({
      id: "ap-email",
      actionKind: "connector",
      toolName: "gmail_send_email",
      target: "gmail",
      method: "send_email",
      path: null,
      site: null,
      params: {
        to: "alice@example.com",
        subject: "Status",
        body: "Draft body",
      },
      humanTitle: "Send Gmail message",
      humanDescription: "Muse wants to send an email to alice@example.com.",
    });

    const calendarApproval = makeApproval({
      id: "ap-calendar",
      actionKind: "connector",
      toolName: "calendar_create_event",
      target: "calendar",
      method: "create_event",
      path: null,
      site: null,
      params: {
        summary: "Sync",
        start: "2026-12-30T10:00:00.000Z",
        end: "2026-12-30T11:00:00.000Z",
      },
      humanTitle: "Create calendar event",
      humanDescription: "Muse wants to schedule Sync.",
    });

    const jsonApproval = makeApproval({
      id: "ap-json",
      params: { mode: "dry_run", retries: 1 },
    });

    const { decisions } = stubDrawerApi([
      emailApproval,
      calendarApproval,
      jsonApproval,
    ]);

    render(
      <LocaleProvider>
        <AssistantDrawer
          open
          onClose={() => undefined}
          tabRequest={{ tab: 1, nonce: 1 }}
        />
      </LocaleProvider>,
    );

    const items = await screen.findAllByTestId("drawer-approval-item");
    expect(items).toHaveLength(3);

    // Email structured editor
    const emailItem = items.find((el) =>
      el.querySelector('[data-approval-id="ap-email"]'),
    )!;
    fireEvent.click(within(emailItem).getByTestId("approval-compact-expand"));
    fireEvent.click(within(emailItem).getByTestId("approval-edit-toggle"));
    const emailEditor = within(emailItem).getByTestId("approval-email-editor");
    expect(emailEditor.scrollWidth).toBeLessThanOrEqual(emailEditor.clientWidth + 1);
    assertNoDrawerHorizontalOverflow(within(emailItem).getByTestId("approval-card"));
    fireEvent.change(within(emailItem).getByTestId("approval-edit-email-subject"), {
      target: { value: "Final status" },
    });
    fireEvent.click(within(emailItem).getByTestId("approval-edit-submit"));
    await waitFor(() =>
      expect(decisions).toContainEqual({
        id: "ap-email",
        body: {
          action: "edit_approve",
          params: {
            to: "alice@example.com",
            subject: "Final status",
            body: "Draft body",
          },
          scope: "once",
        },
      }),
    );

    // Calendar structured editor
    const calItem = screen
      .getAllByTestId("drawer-approval-item")
      .find((el) => el.querySelector('[data-approval-id="ap-calendar"]'))!;
    fireEvent.click(within(calItem).getByTestId("approval-compact-expand"));
    fireEvent.click(within(calItem).getByTestId("approval-edit-toggle"));
    const calEditor = within(calItem).getByTestId("approval-calendar-editor");
    const calCard = within(calItem).getByTestId("approval-card");
    expect(calEditor.scrollWidth).toBeLessThanOrEqual(calEditor.clientWidth + 1);
    expect(
      within(calItem).getByTestId("approval-edit-calendar-end").getBoundingClientRect().right,
    ).toBeLessThanOrEqual(calCard.getBoundingClientRect().right + 1);
    assertNoDrawerHorizontalOverflow(calCard);
    fireEvent.change(within(calItem).getByTestId("approval-edit-calendar-summary"), {
      target: { value: "Team sync" },
    });
    fireEvent.click(within(calItem).getByTestId("approval-edit-submit"));
    await waitFor(() =>
      expect(decisions).toContainEqual({
        id: "ap-calendar",
        body: {
          action: "edit_approve",
          params: {
            summary: "Team sync",
            start: "2026-12-30T10:00:00.000Z",
            end: "2026-12-30T11:00:00.000Z",
          },
          scope: "once",
        },
      }),
    );

    // Raw JSON params editor
    const jsonItem = screen
      .getAllByTestId("drawer-approval-item")
      .find((el) => el.querySelector('[data-approval-id="ap-json"]'))!;
    fireEvent.click(within(jsonItem).getByTestId("approval-compact-expand"));
    fireEvent.click(within(jsonItem).getByTestId("approval-edit-toggle"));
    assertNoDrawerHorizontalOverflow(within(jsonItem).getByTestId("approval-card"));
    fireEvent.change(within(jsonItem).getByTestId("approval-edit-params"), {
      target: { value: '{"mode":"live","retries":3}' },
    });
    fireEvent.click(within(jsonItem).getByTestId("approval-edit-submit"));
    await waitFor(() =>
      expect(decisions).toContainEqual({
        id: "ap-json",
        body: {
          action: "edit_approve",
          params: { mode: "live", retries: 3 },
          scope: "once",
        },
      }),
    );
  });
});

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
  createdAt: NOW,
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
  createdAt: NOW,
  updatedAt: NOW,
};

function stubPermissionsWithSentinelApi() {
  let overviewCalls = 0;
  vi.stubGlobal(
    "fetch",
    vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      const method = init?.method ?? "GET";
      if (url === "/api/settings/permission-presets") {
        return jsonResponse({
          presets: { connectorDefault: "partial", networkDefault: "partial" },
        });
      }
      if (url === "/api/sentinel/passthrough") {
        return jsonResponse({ passthroughDomains: [] });
      }
      if (url === "/api/settings/permissions-overview") {
        overviewCalls += 1;
        return jsonResponse({
          groups: [
            { id: "connectors", count: 1, items: [] },
            { id: "tool_policies", count: 0, items: [] },
            { id: "websites", count: 1, items: [] },
            { id: "spaces", count: 0, items: [] },
            { id: "routines", count: 0, items: [] },
            { id: "direct_network", count: 0, items: [] },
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
      if (url === "/api/sentinel/simulate" && method === "POST") {
        return jsonResponse({
          result: {
            decision: "allow",
            source: "rule",
            policyId: "p1",
            policyName: "Allow example",
            reason: "Matched policy",
            reasonCode: null,
            reasonParams: null,
            tainted: false,
            trace: [],
          },
        });
      }
      if (url.startsWith("/api/approvals")) {
        return jsonResponse({ approvals: [] });
      }
      return jsonResponse({ error: { message: "not found" } }, 404);
    }),
  );
  return { getOverviewCalls: () => overviewCalls };
}

describe("Gap 1 — Settings → Permissions direct Sentinel Audit Log & Policy Simulator entry", () => {
  it("renders a calm Sentinel SettingsGroup between Manage permissions and Reset, drills inline into embedded SentinelView, and returns cleanly", async () => {
    await page.viewport(1280, 860);
    window.localStorage.setItem("muse.locale", "zh-CN");
    const { getOverviewCalls } = stubPermissionsWithSentinelApi();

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

    const manageGroup = await screen.findByTestId("permissions-overview");
    const sentinelGroup = screen.getByTestId("permissions-sentinel-group");
    const sentinelRow = screen.getByTestId("permissions-open-sentinel");
    const resetRow = screen.getByTestId("permissions-reset-defaults");

    // Positioned between Manage permissions and Reset approval grants to defaults.
    expect(
      Boolean(
        manageGroup.compareDocumentPosition(sentinelGroup) &
          Node.DOCUMENT_POSITION_FOLLOWING,
      ),
    ).toBe(true);
    expect(
      Boolean(
        sentinelGroup.compareDocumentPosition(resetRow) &
          Node.DOCUMENT_POSITION_FOLLOWING,
      ),
    ).toBe(true);

    // Calm cloud-Muse row: heading "哨兵", ShieldCheck icon, Chinese copy, chevron disclosure.
    expect(within(sentinelGroup).getByText("哨兵").className).toContain(
      "text-subheadline-emphasized",
    );
    expect(sentinelRow.textContent).toContain("审计日志与策略模拟器");
    expect(sentinelRow.textContent).toContain("查看哨兵决策、导出日志并模拟策略");
    expect(sentinelRow.querySelector("svg.lucide-shield-check")).toBeTruthy();
    expect(sentinelRow.querySelector("svg.lucide-chevron-right")).toBeTruthy();
    expect(sentinelRow.offsetHeight).toBeGreaterThanOrEqual(56);

    const overviewCallsBefore = getOverviewCalls();

    // Drill inline into embedded SentinelView (NO nested dialog).
    fireEvent.click(sentinelRow);
    const sentinelPage = await screen.findByTestId("permissions-sentinel-page");
    expect(screen.getAllByRole("dialog")).toHaveLength(1);
    expect(sentinelPage.getAttribute("role")).not.toBe("dialog");
    expect(screen.getByTestId("permissions-sentinel-page-title").textContent).toBe(
      "审计日志与策略模拟器",
    );

    // Embedded Sentinel exposes Policy Simulator and Audit Log directly without hijacking focus to policy-name-input.
    await waitFor(() => expect(screen.getByTestId("audit-entry")).toBeTruthy());
    expect(screen.getByTestId("sentinel-simulate-kind")).toBeTruthy();
    expect(document.activeElement).not.toBe(screen.getByTestId("policy-name-input"));

    // Back button returns to Permissions overview and refreshes counts.
    fireEvent.click(screen.getByTestId("permissions-sentinel-back"));
    await screen.findByTestId("permissions-open-sentinel");
    await waitFor(() =>
      expect(getOverviewCalls()).toBeGreaterThan(overviewCallsBefore),
    );
  });

  it("renders English labels for the Sentinel entry in en locale", async () => {
    window.localStorage.setItem("muse.locale", "en");
    stubPermissionsWithSentinelApi();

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

    const sentinelRow = await screen.findByTestId("permissions-open-sentinel");
    expect(sentinelRow.textContent).toContain("Audit log & policy simulator");
    expect(sentinelRow.textContent).toContain(
      "Review Sentinel decisions, export logs, and dry-run policies",
    );
  });
});
