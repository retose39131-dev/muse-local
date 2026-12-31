import type { ReactNode } from "react";
import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type {
  ApprovalDto,
  MainChatStateResponse,
  PolicyDto,
  ThreadDto,
} from "@muse/shared";
import { LocaleProvider } from "../src/lib/i18n";
import { ApprovalCard } from "../src/components/approval-card";
import { MainChatView } from "../src/components/views/main-chat-view";
import { SentinelView } from "../src/components/views/sentinel-view";

function wrapper({ children }: { children: ReactNode }) {
  return <LocaleProvider>{children}</LocaleProvider>;
}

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

function installWebSocket() {
  FakeWebSocket.instances = [];
  vi.stubGlobal("WebSocket", FakeWebSocket as unknown as typeof WebSocket);
}

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  FakeWebSocket.instances = [];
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

function approvalFixture(overrides: Partial<ApprovalDto> = {}): ApprovalDto {
  return {
    id: "approval-pending",
    runId: "run-1",
    threadId: "main",
    toolCallId: "call-1",
    toolName: "web_request",
    actionKind: "http",
    target: "example.com",
    method: "POST",
    path: "/submit",
    params: { to: "friend@example.com", subject: "Weekend plan" },
    editedParams: null,
    status: "pending",
    decisionKind: "pending",
    decision: "pending",
    decisionScope: "once",
    riskLevel: "normal",
    riskCategory: null,
    canAlwaysAllow: true,
    site: "example.com",
    feedback: null,
    remember: false,
    policyId: null,
    policyRevoked: false,
    humanTitle: "向 example.com 提交表单",
    humanDescription: "Muse 想要向 example.com 提交表单。",
    iconKind: "web",
    createdAt: "2026-07-01T09:00:00.000Z",
    expiresAt: "2026-07-02T09:00:00.000Z",
    decidedAt: null,
    ...overrides,
  };
}

const POLICY: PolicyDto = {
  id: "policy-1",
  name: "Existing",
  effect: "ask",
  target: null,
  connector: null,
  action: null,
  host: "example.com",
  method: null,
  path: null,
  description: null,
  enabled: true,
  priority: 1,
  createdAt: "2026-01-01T00:00:00.000Z",
  updatedAt: "2026-01-01T00:00:00.000Z",
};

function mainState(approvals: ApprovalDto[]): MainChatStateResponse {
  return {
    thread: THREAD,
    messages: [],
    activeRun: null,
    latestRun: null,
    approvals,
    artifacts: [],
  };
}

describe("Followup v3 Ticket 02 compact pending approval card", () => {
  it("shows a compact summary with quick actions and expands to full details and advanced actions", async () => {
    const onDecide = vi.fn(async () => true);
    render(
      <LocaleProvider>
        <ApprovalCard
          approval={approvalFixture()}
          pending={false}
          onDecide={onDecide}
          density="compact"
        />
      </LocaleProvider>,
    );
    const card = screen.getByTestId("approval-card");
    expect(card.getAttribute("data-density")).toBe("compact");
    expect(screen.getByText("向 example.com 提交表单")).toBeTruthy();
    expect(screen.getByTestId("approval-status").textContent).toContain("待审批");
    expect(screen.getByTestId("approval-compact-summary").textContent).toContain(
      "friend@example.com",
    );
    expect(screen.getByTestId("approval-compact-summary").textContent).toContain(
      "Weekend plan",
    );
    expect(screen.queryByTestId("approval-compact-details")).toBeNull();
    expect(screen.queryByTestId("approval-params")).toBeNull();
    expect(screen.queryByTestId("approval-allow-task")).toBeNull();

    fireEvent.click(screen.getByTestId("approval-approve"));
    await waitFor(() =>
      expect(onDecide).toHaveBeenLastCalledWith("approval-pending", {
        action: "approve",
        scope: "once",
      }),
    );

    fireEvent.click(screen.getByTestId("approval-compact-expand"));
    expect(screen.getByTestId("approval-compact-details")).toBeTruthy();
    expect(screen.getByTestId("approval-params").textContent).toContain(
      "Weekend plan",
    );

    fireEvent.click(screen.getByTestId("approval-allow-task"));
    await waitFor(() =>
      expect(onDecide).toHaveBeenLastCalledWith("approval-pending", {
        action: "approve",
        scope: "task",
      }),
    );
    fireEvent.click(screen.getByTestId("approval-allow-site"));
    await waitFor(() =>
      expect(onDecide).toHaveBeenLastCalledWith("approval-pending", {
        action: "approve",
        scope: "site",
      }),
    );
    fireEvent.click(screen.getByTestId("approval-allow-always"));
    await waitFor(() =>
      expect(onDecide).toHaveBeenLastCalledWith("approval-pending", {
        action: "approve",
        scope: "always",
      }),
    );

    fireEvent.click(screen.getByTestId("approval-edit-toggle"));
    fireEvent.change(screen.getByTestId("approval-edit-params"), {
      target: { value: '{"to":"new@example.com","subject":"Updated"}' },
    });
    fireEvent.click(screen.getByTestId("approval-edit-submit"));
    await waitFor(() =>
      expect(onDecide).toHaveBeenLastCalledWith("approval-pending", {
        action: "edit_approve",
        params: { to: "new@example.com", subject: "Updated" },
        scope: "once",
      }),
    );
  });

  it("expands the deny editor and keeps Sensitive Write Always allow disabled", async () => {
    const onDecide = vi.fn(async () => true);
    render(
      <LocaleProvider>
        <ApprovalCard
          approval={approvalFixture({
            id: "approval-risk",
            toolName: "browser_fill_credential",
            actionKind: "tool",
            target: "browser",
            method: "browser_fill_credential",
            site: null,
            params: { credentialId: "cred-1" },
            riskLevel: "sensitive_write",
            riskCategory: "credential_fill",
            canAlwaysAllow: false,
          })}
          pending={false}
          onDecide={onDecide}
          density="compact"
        />
      </LocaleProvider>,
    );
    expect(screen.queryByTestId("approval-risk-preview")).toBeNull();
    expect(screen.queryByTestId("approval-risk-badge")).toBeNull();

    fireEvent.click(screen.getByTestId("approval-compact-expand"));
    fireEvent.click(screen.getByTestId("approval-deny-toggle"));
    expect(screen.getByTestId("approval-compact-details")).toBeTruthy();
    expect(screen.getByTestId("approval-deny-feedback")).toBeTruthy();
    fireEvent.change(screen.getByTestId("approval-deny-feedback"), {
      target: { value: "不要填写这个凭证" },
    });
    fireEvent.click(screen.getByTestId("approval-deny-submit"));
    await waitFor(() =>
      expect(onDecide).toHaveBeenLastCalledWith("approval-risk", {
        action: "deny",
        feedback: "不要填写这个凭证",
      }),
    );

    const preview = screen.getByTestId("approval-risk-preview");
    expect(preview.textContent).toContain("高风险审批预览");
    expect(screen.getByTestId("approval-risk-badge").textContent).toContain(
      "敏感写操作",
    );
    expect(screen.queryByTestId("approval-allow-always")).toBeNull();
    expect(screen.getByTestId("approval-always-disabled-note")).toBeTruthy();
    expect(screen.queryByTestId("approval-params")).toBeNull();
  });
});

describe("Followup v3 Ticket 02 MainChatView pending-only compact approvals", () => {
  it("renders only pending approvals in compact mode and removes the card on WS decision", async () => {
    installWebSocket();
    const pending = approvalFixture();
    const approved = approvalFixture({
      id: "approval-approved",
      status: "approved",
      decisionKind: "approved_once",
      decision: "approved_once",
      createdAt: "2026-06-30T09:00:00.000Z",
      decidedAt: "2026-06-30T09:01:00.000Z",
    });
    const denied = approvalFixture({
      id: "approval-denied",
      status: "denied",
      decisionKind: "denied",
      decision: "denied",
      feedback: "no",
      createdAt: "2026-06-29T09:00:00.000Z",
      decidedAt: "2026-06-29T09:01:00.000Z",
    });
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL) => {
        const url = String(input);
        if (url === "/api/threads/main") {
          return jsonResponse(mainState([pending, approved, denied]));
        }
        if (url.startsWith("/api/browser/state")) {
          return jsonResponse(BROWSER_STATE);
        }
        return jsonResponse({ error: { message: "not found" } }, 404);
      }),
    );
    render(<MainChatView threadId="main" />, { wrapper });
    const cards = await screen.findAllByTestId("approval-card");
    expect(cards).toHaveLength(1);
    expect(cards[0]!.getAttribute("data-approval-id")).toBe("approval-pending");
    expect(cards[0]!.getAttribute("data-density")).toBe("compact");
    expect(screen.queryByText("approval-approved")).toBeNull();

    await act(async () => {
      FakeWebSocket.instances.at(-1)?.emit({
        type: "approval.updated",
        threadId: "main",
        approval: {
          ...pending,
          status: "approved",
          decisionKind: "approved_once",
          decision: "approved_once",
          decidedAt: "2026-07-01T09:02:00.000Z",
        },
      });
    });
    await waitFor(() =>
      expect(screen.queryByTestId("approval-card")).toBeNull(),
    );
  });

  it("expands a compact chat approval, shows site/task actions and submits deny feedback", async () => {
    installWebSocket();
    const pending = approvalFixture();
    const calls: Array<{ url: string; body: string | null }> = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = String(input);
        if (url === "/api/threads/main") {
          return jsonResponse(mainState([pending]));
        }
        if (url.startsWith("/api/browser/state")) {
          return jsonResponse(BROWSER_STATE);
        }
        if (url === "/api/approvals/approval-pending/decision") {
          calls.push({
            url,
            body: typeof init?.body === "string" ? init.body : null,
          });
          return jsonResponse({
            approval: {
              ...pending,
              status: "denied",
              decisionKind: "denied",
              decision: "denied",
              feedback: "先别提交",
              decidedAt: "2026-07-01T09:03:00.000Z",
            },
          });
        }
        return jsonResponse({ error: { message: "not found" } }, 404);
      }),
    );
    render(<MainChatView threadId="main" />, { wrapper });
    const card = await screen.findByTestId("approval-card");
    expect(card.getAttribute("data-density")).toBe("compact");
    fireEvent.click(within(card).getByTestId("approval-compact-expand"));
    fireEvent.click(within(card).getByTestId("approval-deny-toggle"));
    fireEvent.change(within(card).getByTestId("approval-deny-feedback"), {
      target: { value: "先别提交" },
    });
    fireEvent.click(within(card).getByTestId("approval-deny-submit"));
    await waitFor(() =>
      expect(calls.some((call) => call.body?.includes("先别提交"))).toBe(true),
    );
    await waitFor(() =>
      expect(screen.queryByTestId("approval-card")).toBeNull(),
    );
  });
});

describe("Followup v3 Ticket 02 Sentinel policy target and approval history", () => {
  it("creates a target-bound policy and shows decided approval history with revoke", async () => {
    installWebSocket();
    let policies: PolicyDto[] = [POLICY];
    const approvals: ApprovalDto[] = [
      approvalFixture(),
      approvalFixture({
        id: "approval-site",
        status: "approved",
        decisionKind: "approved_site",
        decision: "approved_site",
        decisionScope: "site",
        remember: true,
        policyId: "policy-site",
        policyRevoked: false,
        createdAt: "2026-06-01T09:00:00.000Z",
        decidedAt: "2026-06-01T09:01:00.000Z",
        humanTitle: "把信息分享给 site.example.com",
      }),
      approvalFixture({
        id: "approval-denied",
        status: "denied",
        decisionKind: "denied",
        decision: "denied",
        feedback: "不",
        createdAt: "2026-06-02T09:00:00.000Z",
        decidedAt: "2026-06-02T09:01:00.000Z",
        humanTitle: "向 example.com 提交表单",
      }),
    ];
    const calls: Array<{ method: string; url: string; body: string | null }> = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = String(input);
        const method = init?.method ?? "GET";
        const body = typeof init?.body === "string" ? init.body : null;
        calls.push({ method, url, body });
        if (url === "/api/sentinel/policies" && method === "GET") {
          return jsonResponse({ policies });
        }
        if (url === "/api/sentinel/policies" && method === "POST") {
          const parsed = JSON.parse(body ?? "{}") as Record<string, unknown>;
          const created: PolicyDto = {
            ...POLICY,
            id: "policy-created",
            name: String(parsed.name),
            effect: parsed.effect as PolicyDto["effect"],
            target: parsed.target ? String(parsed.target).toLowerCase() : null,
            action: parsed.action ? String(parsed.action) : null,
            path: parsed.path ? String(parsed.path) : null,
            host: parsed.host ? String(parsed.host) : null,
            createdAt: "2026-07-01T09:10:00.000Z",
            updatedAt: "2026-07-01T09:10:00.000Z",
          };
          policies = [...policies, created];
          return jsonResponse({ policy: created }, 201);
        }
        if (url.startsWith("/api/sentinel/audit")) {
          return jsonResponse({ entries: [], total: 0 });
        }
        if (url.startsWith("/api/approvals") && method === "GET") {
          return jsonResponse({ approvals });
        }
        if (
          url === "/api/approvals/approval-site/revoke" &&
          method === "POST"
        ) {
          const idx = approvals.findIndex((item) => item.id === "approval-site");
          const updated = {
            ...approvals[idx]!,
            policyRevoked: true,
          };
          approvals[idx] = updated;
          return jsonResponse({
            approval: updated,
            policyId: "policy-site",
            revoked: true,
          });
        }
        return jsonResponse({ error: { message: "not found" } }, 404);
      }),
    );
    render(<SentinelView />, { wrapper });
    await screen.findByTestId("sentinel-pending-approvals");
    expect(screen.getByTestId("sentinel-approval-history")).toBeTruthy();
    const historyItems = screen.getAllByTestId("approval-history-item");
    expect(historyItems).toHaveLength(2);
    expect(historyItems[0]!.getAttribute("data-approval-id")).toBe(
      "approval-denied",
    );
    expect(historyItems[1]!.getAttribute("data-approval-id")).toBe(
      "approval-site",
    );

    fireEvent.change(screen.getByTestId("policy-name-input"), {
      target: { value: "Allow sandbox delete old.txt" },
    });
    fireEvent.change(screen.getByTestId("policy-effect-select"), {
      target: { value: "allow" },
    });
    fireEvent.change(screen.getByTestId("policy-target-input"), {
      target: { value: "Sandbox" },
    });
    fireEvent.change(screen.getByTestId("policy-action-input"), {
      target: { value: "sandbox_delete_file" },
    });
    fireEvent.change(screen.getByTestId("policy-path-input"), {
      target: { value: "old.txt" },
    });
    fireEvent.click(screen.getByTestId("policy-submit"));
    await waitFor(() =>
      expect(
        calls.some(
          (call) =>
            call.method === "POST" &&
            call.url === "/api/sentinel/policies" &&
            call.body?.includes('"target":"Sandbox"'),
        ),
      ).toBe(true),
    );
    await waitFor(() =>
      expect(screen.getByTestId("policy-list").textContent).toContain(
        "target=sandbox",
      ),
    );

    const siteItem = historyItems[1]!;
    fireEvent.click(within(siteItem).getByTestId("approval-history-toggle"));
    fireEvent.click(within(siteItem).getByTestId("approval-history-revoke"));
    await waitFor(() =>
      expect(
        calls.some(
          (call) =>
            call.method === "POST" &&
            call.url === "/api/approvals/approval-site/revoke",
        ),
      ).toBe(true),
    );
    await waitFor(() =>
      expect(
        within(
          screen
            .getAllByTestId("approval-history-item")
            .find(
              (item) => item.getAttribute("data-approval-id") === "approval-site",
            )!,
        ).queryByTestId("approval-history-revoke"),
      ).toBeNull(),
    );
  });
});
