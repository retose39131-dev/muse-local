import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { ApprovalDto, MainChatStateResponse, ThreadDto } from "@muse/shared";
import { LocaleProvider } from "../../src/lib/i18n";
import { ApprovalCard } from "../../src/components/approval-card";
import { MainChatView } from "../../src/components/views/main-chat-view";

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
    humanDescription: "Phoenix 想要向 example.com 提交表单。",
    iconKind: "web",
    createdAt: "2026-07-01T09:00:00.000Z",
    expiresAt: "2026-07-02T09:00:00.000Z",
    decidedAt: null,
    ...overrides,
  };
}

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  FakeWebSocket.instances = [];
});

describe("Followup v3 Ticket 02 compact approval UI in a real browser", () => {
  it("keeps the compact card one-line until expanded and exposes advanced actions", async () => {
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
    expect(card.getBoundingClientRect().width).toBeLessThanOrEqual(720);
    const summary = screen.getByTestId("approval-compact-summary");
    expect(summary.textContent).toContain("friend@example.com");
    expect(summary.getBoundingClientRect().height).toBeLessThanOrEqual(24);
    expect(screen.queryByTestId("approval-compact-details")).toBeNull();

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
    fireEvent.click(screen.getByTestId("approval-edit-toggle"));
    expect(screen.getByTestId("approval-edit-params")).toBeTruthy();
  });

  it("renders only pending approvals in the chat stream and removes them after a WS decision", async () => {
    FakeWebSocket.instances = [];
    vi.stubGlobal("WebSocket", FakeWebSocket as unknown as typeof WebSocket);
    const pending = approvalFixture();
    const decided = approvalFixture({
      id: "approval-approved",
      status: "approved",
      decisionKind: "approved_always",
      decision: "approved_always",
      policyId: "policy-1",
      policyRevoked: false,
      decidedAt: "2026-06-30T09:01:00.000Z",
    });
    const state: MainChatStateResponse = {
      thread: THREAD,
      messages: [],
      activeRun: null,
      latestRun: null,
      approvals: [pending, decided],
      artifacts: [],
    };
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL) => {
        const url = String(input);
        if (url === "/api/threads/main") return jsonResponse(state);
        if (url.startsWith("/api/browser/state")) return jsonResponse(BROWSER_STATE);
        return jsonResponse({ error: { message: "not found" } }, 404);
      }),
    );
    render(
      <LocaleProvider>
        <MainChatView threadId="main" />
      </LocaleProvider>,
    );
    const cards = await screen.findAllByTestId("approval-card");
    expect(cards).toHaveLength(1);
    expect(cards[0]!.getAttribute("data-density")).toBe("compact");
    expect(cards[0]!.getAttribute("data-approval-id")).toBe("approval-pending");

    FakeWebSocket.instances.at(-1)?.emit({
      type: "approval.updated",
      threadId: "main",
      approval: {
        ...pending,
        status: "approved",
        decisionKind: "approved_once",
        decision: "approved_once",
        decidedAt: "2026-07-01T09:05:00.000Z",
      },
    });
    await waitFor(() => expect(screen.queryByTestId("approval-card")).toBeNull());
  });
});
