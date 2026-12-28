import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { ApprovalDto, AuditLogEntryDto } from "@muse/shared";
import { LocaleProvider } from "../src/lib/i18n";
import { ApprovalHistoryItem } from "../src/components/common/approval-history-item";
import { SentinelApprovalsPanel } from "../src/components/sentinel/sentinel-approvals-panel";
import {
  APPROVAL_HISTORY_FILTER_TABS,
  countApprovalHistory,
  filterApprovalHistory,
  isRevocableApproval,
} from "../src/components/sentinel/sentinel-view-model";
import { SentinelView } from "../src/components/views/sentinel-view";
import { SystemFilesWorkspace } from "../src/components/views/system-files-workspace";

const CJK_RE = /[\u3400-\u4dbf\u4e00-\u9fff\uf900-\ufaff]/;

beforeEach(() => {
  window.localStorage.setItem("muse.locale", "en");
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  window.localStorage.clear();
});

function makeApproval(
  overrides: Partial<ApprovalDto> & Pick<ApprovalDto, "id">,
): ApprovalDto {
  return {
    id: overrides.id,
    runId: "run-default",
    threadId: "main",
    toolCallId: "call-1",
    toolName: "web_fetch",
    actionKind: "http",
    target: "example.com",
    method: "GET",
    path: "/data",
    params: { query: "x" },
    editedParams: null,
    status: "approved",
    decisionKind: "approved_once",
    decision: "approved_once",
    decisionScope: "once",
    riskLevel: "normal",
    riskCategory: null,
    canAlwaysAllow: true,
    site: "example.com",
    feedback: null,
    remember: true,
    policyId: null,
    policyRevoked: false,
    humanTitle: "Share data with example.com",
    humanDescription: "Muse wants to send a request to example.com.",
    iconKind: "web",
    createdAt: "2026-12-17T14:00:00.000Z",
    expiresAt: "2026-12-18T14:00:00.000Z",
    decidedAt: "2026-12-17T14:00:00.000Z",
    ...overrides,
  };
}

describe("Ticket 02 v14 approval history filters", () => {
  const approvals: ApprovalDto[] = [
    makeApproval({ id: "approved-once", status: "approved" }),
    makeApproval({
      id: "edited-once",
      status: "edited",
      decisionKind: "approved_task",
      decision: "approved_task",
      decisionScope: "task",
    }),
    makeApproval({
      id: "denied-one",
      status: "denied",
      decisionKind: "denied",
      decision: "denied",
      decisionScope: "once",
    }),
    makeApproval({
      id: "expired-one",
      status: "expired",
      decisionKind: "expired",
      decision: "expired",
      decisionScope: "once",
    }),
    makeApproval({
      id: "cancelled-one",
      status: "cancelled",
      decisionKind: "cancelled",
      decision: "cancelled",
      decisionScope: "once",
    }),
    makeApproval({
      id: "revocable-always",
      status: "approved",
      decisionKind: "approved_always",
      decision: "approved_always",
      decisionScope: "always",
      policyId: "policy-always",
    }),
    makeApproval({
      id: "revocable-site",
      status: "approved",
      decisionKind: "approved_site",
      decision: "approved_site",
      decisionScope: "site",
      policyId: "policy-site",
    }),
    makeApproval({
      id: "revoked-policy",
      status: "approved",
      decisionKind: "approved_always",
      decision: "approved_always",
      decisionScope: "always",
      policyId: "policy-revoked",
      policyRevoked: true,
    }),
    makeApproval({
      id: "persistent-without-policy",
      status: "approved",
      decisionKind: "approved_site",
      decision: "approved_site",
      decisionScope: "site",
      policyId: null,
    }),
  ];

  it("exposes the canonical approval history filter tabs", () => {
    expect(APPROVAL_HISTORY_FILTER_TABS).toEqual([
      "all",
      "approved",
      "denied",
      "revocable",
    ]);
  });

  it("identifies only active persistent-policy approvals as revocable", () => {
    expect(
      approvals.filter((approval) => isRevocableApproval(approval)).map(
        (approval) => approval.id,
      ),
    ).toEqual(["revocable-always", "revocable-site"]);
  });

  it("filters approvals by outcome and revocability", () => {
    expect(
      filterApprovalHistory(approvals, "all").map((approval) => approval.id),
    ).toEqual([
      "approved-once",
      "edited-once",
      "denied-one",
      "expired-one",
      "cancelled-one",
      "revocable-always",
      "revocable-site",
      "revoked-policy",
      "persistent-without-policy",
    ]);
    expect(
      filterApprovalHistory(approvals, "approved").map(
        (approval) => approval.id,
      ),
    ).toEqual([
      "approved-once",
      "edited-once",
      "revocable-always",
      "revocable-site",
      "revoked-policy",
      "persistent-without-policy",
    ]);
    expect(
      filterApprovalHistory(approvals, "denied").map((approval) => approval.id),
    ).toEqual(["denied-one", "expired-one", "cancelled-one"]);
    expect(
      filterApprovalHistory(approvals, "revocable").map(
        (approval) => approval.id,
      ),
    ).toEqual(["revocable-always", "revocable-site"]);
  });

  it("counts every filter tab independently", () => {
    expect(countApprovalHistory(approvals)).toEqual({
      all: 9,
      approved: 6,
      denied: 3,
      revocable: 2,
    });
  });
});

describe("Ticket 02 v14 SentinelApprovalsPanel filters and run-audit jump", () => {
  const panelApprovals: ApprovalDto[] = [
    makeApproval({
      id: "panel-approved",
      status: "approved",
      humanTitle: "Approved request",
      runId: "run-approved",
    }),
    makeApproval({
      id: "panel-edited",
      status: "edited",
      decisionKind: "approved_task",
      decision: "approved_task",
      decisionScope: "task",
      humanTitle: "Edited request",
      runId: null,
    }),
    makeApproval({
      id: "panel-denied",
      status: "denied",
      decisionKind: "denied",
      decision: "denied",
      humanTitle: "Denied request",
      runId: "run-denied",
    }),
    makeApproval({
      id: "panel-revocable",
      status: "approved",
      decisionKind: "approved_always",
      decision: "approved_always",
      decisionScope: "always",
      policyId: "policy-1",
      humanTitle: "Revocable request",
      runId: "run-revocable",
    }),
    makeApproval({
      id: "panel-revoked",
      status: "approved",
      decisionKind: "approved_always",
      decision: "approved_always",
      decisionScope: "always",
      policyId: "policy-2",
      policyRevoked: true,
      humanTitle: "Revoked request",
      runId: "run-revoked",
    }),
  ];

  function renderPanel(
    approvalHistory: ApprovalDto[],
    onViewAuditRun?: (runId: string) => void,
  ) {
    return render(
      <LocaleProvider>
        <SentinelApprovalsPanel
          pendingApprovals={[]}
          approvalHistory={approvalHistory}
          approvalPendingId={null}
          revokingApprovalId={null}
          onViewAuditRun={onViewAuditRun}
          onDecide={async () => true}
          onRevoke={() => undefined}
        />
      </LocaleProvider>,
    );
  }

  it("renders filter buttons with counts, glass Card wrapper and toggles visible history", () => {
    renderPanel(panelApprovals, vi.fn());
    const section = screen.getByTestId("sentinel-approval-history");
    expect(section.textContent ?? "").not.toMatch(CJK_RE);

    const allButton = screen.getByTestId("approval-history-filter-all");
    expect(allButton.tagName).toBe("BUTTON");
    expect(allButton.getAttribute("aria-pressed")).toBe("true");
    expect(allButton.className).toContain("rounded-full");
    expect(allButton.textContent).toMatch(/All\s*5/);

    const approvedButton = screen.getByTestId(
      "approval-history-filter-approved",
    );
    expect(approvedButton.getAttribute("aria-pressed")).toBe("false");
    expect(approvedButton.textContent).toMatch(/Approved\s*4/);
    expect(
      screen.getByTestId("approval-history-filter-denied").textContent,
    ).toMatch(/Denied & expired\s*1/);
    expect(
      screen.getByTestId("approval-history-filter-revocable").textContent,
    ).toMatch(/Revocable\s*1/);

    const items = screen.getAllByTestId("approval-history-item");
    expect(items).toHaveLength(5);
    const card = items[0]?.closest(".rounded-2xl");
    expect(card).toBeTruthy();
    expect(card?.className).toContain("border-fill-divider");
    expect(card?.className).toContain("bg-fill-primary");
    expect(card?.className).toContain("backdrop-blur");
    expect(card?.className).toContain("shadow-sm");
    expect(card?.className).toContain("p-3");

    fireEvent.click(approvedButton);
    expect(approvedButton.getAttribute("aria-pressed")).toBe("true");
    expect(allButton.getAttribute("aria-pressed")).toBe("false");
    expect(screen.getAllByTestId("approval-history-item")).toHaveLength(4);
    expect(screen.queryByText("Denied request")).toBeNull();

    fireEvent.click(screen.getByTestId("approval-history-filter-denied"));
    const deniedItems = screen.getAllByTestId("approval-history-item");
    expect(deniedItems).toHaveLength(1);
    expect(deniedItems[0]?.getAttribute("data-approval-id")).toBe(
      "panel-denied",
    );

    fireEvent.click(screen.getByTestId("approval-history-filter-revocable"));
    const revocableItems = screen.getAllByTestId("approval-history-item");
    expect(revocableItems).toHaveLength(1);
    expect(revocableItems[0]?.getAttribute("data-approval-id")).toBe(
      "panel-revocable",
    );

    fireEvent.click(allButton);
    expect(screen.getAllByTestId("approval-history-item")).toHaveLength(5);
  });

  it("shows a localized filtered empty state when a filter matches no history", () => {
    const sparse = [
      makeApproval({ id: "only-approved", status: "approved" }),
    ];
    renderPanel(sparse, vi.fn());

    fireEvent.click(screen.getByTestId("approval-history-filter-denied"));
    expect(
      screen.getByTestId("sentinel-approval-history-filtered-empty")
        .textContent,
    ).toContain("No approval history matches this filter.");
    expect(screen.queryAllByTestId("approval-history-item")).toHaveLength(0);
    expect(screen.queryByTestId("sentinel-approval-history-empty")).toBeNull();

    cleanup();
    window.localStorage.setItem("muse.locale", "zh-CN");
    renderPanel(sparse, vi.fn());
    expect(
      screen.getByTestId("approval-history-filter-all").textContent,
    ).toMatch(/全部\s*1/);
    expect(
      screen.getByTestId("approval-history-filter-approved").textContent,
    ).toMatch(/已批准\s*1/);
    expect(
      screen.getByTestId("approval-history-filter-denied").textContent,
    ).toMatch(/已拒绝与已过期\s*0/);
    expect(
      screen.getByTestId("approval-history-filter-revocable").textContent,
    ).toMatch(/可撤销\s*0/);
    fireEvent.click(screen.getByTestId("approval-history-filter-denied"));
    expect(
      screen.getByTestId("sentinel-approval-history-filtered-empty")
        .textContent,
    ).toContain("没有符合筛选条件的审批记录。");
  });

  it("wires approval-history-view-audit for approvals with a runId and stops propagation", () => {
    const onViewAuditRun = vi.fn();
    const onParentClick = vi.fn();
    render(
      <LocaleProvider>
        <div onClick={onParentClick}>
          <ApprovalHistoryItem
            approval={panelApprovals[2]!}
            onViewAuditRun={onViewAuditRun}
          />
        </div>
      </LocaleProvider>,
    );

    fireEvent.click(screen.getByTestId("approval-history-toggle"));
    const viewAudit = screen.getByTestId("approval-history-view-audit");
    expect(viewAudit.tagName).toBe("BUTTON");
    expect(viewAudit.textContent).toBe("View Run audit");
    expect(viewAudit.className).toContain("rounded-full");
    expect(viewAudit.className).toContain("bg-transparent");
    onParentClick.mockClear();
    fireEvent.click(viewAudit);
    expect(onViewAuditRun).toHaveBeenCalledWith("run-denied");
    expect(onParentClick).not.toHaveBeenCalled();

    cleanup();
    render(
      <LocaleProvider>
        <ApprovalHistoryItem approval={panelApprovals[1]!} />
      </LocaleProvider>,
    );
    fireEvent.click(screen.getByTestId("approval-history-toggle"));
    expect(screen.queryByTestId("approval-history-view-audit")).toBeNull();
  });

  it("passes onViewAuditRun through SentinelApprovalsPanel to expanded history items", () => {
    const onViewAuditRun = vi.fn();
    renderPanel(panelApprovals, onViewAuditRun);
    fireEvent.click(screen.getByTestId("approval-history-filter-denied"));
    const item = screen.getByTestId("approval-history-item");
    fireEvent.click(within(item).getByTestId("approval-history-toggle"));
    fireEvent.click(
      within(item).getByTestId("approval-history-view-audit"),
    );
    expect(onViewAuditRun).toHaveBeenCalledWith("run-denied");
  });
});

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" },
  });
}

const AUDIT_ENTRIES: AuditLogEntryDto[] = [
  {
    id: 1,
    createdAt: "2026-12-18T10:00:00.000Z",
    threadId: "main",
    runId: "run-denied-42",
    toolCallId: null,
    toolName: "web_fetch",
    actionKind: "http",
    target: "blocked.example.com",
    method: "GET",
    path: "/secret",
    params: { page: 1 },
    decision: "deny",
    source: "rule",
    policyId: "policy-deny",
    policyName: "Deny blocked",
    reason: 'Deny policy "Deny blocked" matched',
    reasonCode: "rule_deny_matched",
    reasonParams: { policyName: "Deny blocked" },
    approvalId: "approval-run-denied",
    approvalStatus: "denied",
    approvalFeedback: "no",
  },
  {
    id: 2,
    createdAt: "2026-12-18T10:05:00.000Z",
    threadId: "main",
    runId: "run-other",
    toolCallId: null,
    toolName: "web_request",
    actionKind: "http",
    target: "example.com",
    method: "GET",
    path: "/docs",
    params: { page: 1 },
    decision: "allow",
    source: "default",
    policyId: null,
    policyName: null,
    reason: "Default: allow",
    reasonCode: null,
    reasonParams: null,
    approvalId: null,
    approvalStatus: null,
    approvalFeedback: null,
  },
];

function stubSentinelApi(approvals: ApprovalDto[]) {
  const auditCalls: string[] = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url === "/api/sentinel/policies") {
        return jsonResponse({ policies: [] });
      }
      if (url.startsWith("/api/approvals")) {
        return jsonResponse({ approvals });
      }
      if (url.startsWith("/api/sentinel/audit")) {
        auditCalls.push(url);
        const parsed = new URL(url, "http://localhost");
        const runId = parsed.searchParams.get("runId");
        const filtered = AUDIT_ENTRIES.filter(
          (entry) => !runId || entry.runId === runId,
        );
        return jsonResponse({
          entries: filtered,
          total: filtered.length,
          summary: {
            total: filtered.length,
            allow: filtered.filter((entry) => entry.decision === "allow")
              .length,
            ask: filtered.filter((entry) => entry.decision === "ask").length,
            deny: filtered.filter((entry) => entry.decision === "deny").length,
            security: filtered.filter((entry) => entry.source === "security")
              .length,
            promptInjection: filtered.filter(
              (entry) => entry.reasonCode === "prompt_injection_detected",
            ).length,
          },
        });
      }
      return jsonResponse({ error: { message: "not found" } }, 404);
    }),
  );
  return auditCalls;
}

describe("Ticket 02 v14 SentinelView approval history run-audit jump", () => {
  const deniedApproval = makeApproval({
    id: "approval-run-denied",
    runId: "run-denied-42",
    status: "denied",
    decisionKind: "denied",
    decision: "denied",
    humanTitle: "Denied network request",
    humanDescription: "Muse wants to reach blocked.example.com.",
  });

  function renderSentinelView() {
    return render(
      <LocaleProvider>
        <SentinelView />
      </LocaleProvider>,
    );
  }

  async function jumpToRunAudit() {
    await screen.findByTestId("approval-history-item");
    await waitFor(() =>
      expect(screen.getAllByTestId("audit-entry")).toHaveLength(2),
    );
    fireEvent.click(screen.getByTestId("approval-history-toggle"));
    fireEvent.click(screen.getByTestId("approval-history-view-audit"));
  }

  it("filters the audit stream by runId and scrolls to the audit panel in en with zero CJK", async () => {
    const scrollSpy = vi.spyOn(Element.prototype, "scrollIntoView");
    const auditCalls = stubSentinelApi([deniedApproval]);
    const { container } = renderSentinelView();

    await jumpToRunAudit();
    await waitFor(() =>
      expect(auditCalls).toContain("/api/sentinel/audit?runId=run-denied-42"),
    );
    await waitFor(() =>
      expect(
        (screen.getByTestId("audit-filter-run-id") as HTMLInputElement).value,
      ).toBe("run-denied-42"),
    );
    await waitFor(() =>
      expect(screen.getAllByTestId("audit-entry")).toHaveLength(1),
    );
    expect(screen.getByTestId("audit-entry").getAttribute("data-run-id")).toBe(
      "run-denied-42",
    );
    expect(scrollSpy).toHaveBeenCalledWith({
      behavior: "smooth",
      block: "start",
    });
    expect(container.textContent ?? "").not.toMatch(CJK_RE);
  });

  it("keeps approval history filters and View Run audit localized in zh-CN", async () => {
    cleanup();
    window.localStorage.setItem("muse.locale", "zh-CN");
    const auditCalls = stubSentinelApi([deniedApproval]);
    renderSentinelView();

    await screen.findByTestId("approval-history-item");
    await waitFor(() =>
      expect(screen.getAllByTestId("audit-entry")).toHaveLength(2),
    );
    expect(
      screen.getByTestId("approval-history-filter-all").textContent,
    ).toMatch(/全部\s*1/);
    expect(
      screen.getByTestId("approval-history-filter-approved").textContent,
    ).toMatch(/已批准\s*0/);
    expect(
      screen.getByTestId("approval-history-filter-denied").textContent,
    ).toMatch(/已拒绝与已过期\s*1/);
    expect(
      screen.getByTestId("approval-history-filter-revocable").textContent,
    ).toMatch(/可撤销\s*0/);

    fireEvent.click(screen.getByTestId("approval-history-toggle"));
    const viewAudit = screen.getByTestId("approval-history-view-audit");
    expect(viewAudit.textContent).toBe("查看任务审计");
    fireEvent.click(viewAudit);
    await waitFor(() =>
      expect(auditCalls).toContain("/api/sentinel/audit?runId=run-denied-42"),
    );
    await waitFor(() =>
      expect(
        (screen.getByTestId("audit-filter-run-id") as HTMLInputElement).value,
      ).toBe("run-denied-42"),
    );
    await waitFor(() =>
      expect(screen.getAllByTestId("audit-entry")).toHaveLength(1),
    );
  });
});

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
  }

  close() {
    this.readyState = 3;
  }
}

describe("Ticket 02 v14 SystemFilesWorkspace shadcn primitives and busy dialogs", () => {
  const BINARY_ENTRY = {
    name: "photo.png",
    path: "photo.png",
    kind: "file" as const,
    size: 2048,
    updatedAt: "2026-12-18T10:00:00.000Z",
    description: null,
    editable: false,
    isCore: false,
  };

  const BINARY_CONTENT = {
    name: "photo.png",
    path: "photo.png",
    kind: "file" as const,
    content: "",
    isBinary: true,
    mimeType: "image/png",
    size: 2048,
    truncated: false,
    updatedAt: "2026-12-18T10:00:00.000Z",
    description: null,
    editable: false,
    isCore: false,
  };

  const CREATED_DOCUMENT = {
    name: "created.md",
    path: "created.md",
    kind: "file" as const,
    content: "",
    isBinary: false,
    mimeType: "text/markdown",
    size: 0,
    truncated: false,
    updatedAt: "2026-12-18T10:00:00.000Z",
    description: null,
    editable: true,
    isCore: false,
  };

  it("renders the binary preview back and download controls as Button primitives", async () => {
    vi.stubGlobal("WebSocket", FakeWebSocket as unknown as typeof WebSocket);
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = String(input);
        const method = init?.method ?? "GET";
        if (url === "/api/system-files") {
          return jsonResponse({ files: [BINARY_ENTRY] });
        }
        if (url.startsWith("/api/system-files/content") && method === "GET") {
          return jsonResponse(BINARY_CONTENT);
        }
        return jsonResponse({ error: { message: "not found" } }, 404);
      }),
    );

    render(
      <LocaleProvider>
        <SystemFilesWorkspace openFilePath="photo.png" />
      </LocaleProvider>,
    );

    await screen.findByTestId("system-file-binary");
    expect(screen.getByTestId("system-file-image")).toBeTruthy();
    const back = screen.getByTestId("system-file-binary-back");
    expect(back.tagName).toBe("BUTTON");
    expect(back.className).toContain("rounded-full");
    expect(back.className).toContain("focus-visible:ring-2");
    expect(back.getAttribute("aria-label")).toBe("Back to system files");
    expect(back.getAttribute("title")).toBe("Back to system files");

    const download = screen.getByTestId("system-file-binary-download");
    expect(download.tagName).toBe("A");
    expect(download.className).toContain("rounded-full");
    expect(download.className).toContain("focus-visible:ring-2");
    expect(download.getAttribute("href")).toBe(
      "/api/sandbox/files/raw?path=photo.png&download=1",
    );
    expect(download.getAttribute("download")).toBe("photo.png");
    expect(download.textContent).toContain("Download");
    const downloadIcon = download.querySelector(
      'svg[data-icon="inline-start"]',
    );
    expect(downloadIcon).toBeTruthy();
    expect(download.className).toContain("h-8");

    fireEvent.click(back);
    await screen.findByTestId("system-files-browser");
    expect(screen.queryByTestId("system-file-binary")).toBeNull();
  });

  it("exposes aria-busy and inline Spinner on create and delete dialog submit buttons", async () => {
    vi.stubGlobal("WebSocket", FakeWebSocket as unknown as typeof WebSocket);
    let resolveCreate: (() => void) | null = null;
    let resolveDelete: (() => void) | null = null;
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = String(input);
        const method = init?.method ?? "GET";
        if (url === "/api/system-files") {
          return jsonResponse({ files: [] });
        }
        if (url === "/api/system-files/content" && method === "PUT") {
          await new Promise<void>((resolve) => {
            resolveCreate = resolve;
          });
          return jsonResponse(CREATED_DOCUMENT);
        }
        if (url.startsWith("/api/sandbox/files?") && method === "DELETE") {
          await new Promise<void>((resolve) => {
            resolveDelete = resolve;
          });
          return new Response(null, { status: 204 });
        }
        return jsonResponse({ error: { message: "not found" } }, 404);
      }),
    );

    render(
      <LocaleProvider>
        <SystemFilesWorkspace />
      </LocaleProvider>,
    );
    await screen.findByTestId("system-files-browser");

    fireEvent.click(screen.getByTestId("system-files-create"));
    fireEvent.change(screen.getByTestId("system-file-create-name"), {
      target: { value: "created.md" },
    });
    fireEvent.click(screen.getByTestId("system-file-create-submit"));
    const createSubmit = screen.getByTestId("system-file-create-submit");
    await waitFor(() =>
      expect(createSubmit.getAttribute("aria-busy")).toBe("true"),
    );
    expect(createSubmit.hasAttribute("disabled")).toBe(true);
    const createIcon = createSubmit.querySelector(
      'svg[data-icon="inline-start"]',
    );
    expect(createIcon?.getAttribute("class") ?? "").toContain("animate-spin");
    expect(createSubmit.querySelectorAll("svg")).toHaveLength(1);
    await waitFor(() => expect(resolveCreate).not.toBeNull());
    act(() => {
      resolveCreate?.();
    });
    await screen.findByTestId("document-editor");
    expect(screen.queryByTestId("system-file-create-dialog")).toBeNull();

    fireEvent.click(screen.getByTestId("document-more-menu"));
    fireEvent.click(screen.getByTestId("document-menu-delete"));
    await screen.findByTestId("system-file-delete-dialog");
    fireEvent.click(screen.getByTestId("system-file-delete-confirm"));
    const deleteConfirm = screen.getByTestId("system-file-delete-confirm");
    await waitFor(() =>
      expect(deleteConfirm.getAttribute("aria-busy")).toBe("true"),
    );
    expect(deleteConfirm.hasAttribute("disabled")).toBe(true);
    const deleteIcon = deleteConfirm.querySelector(
      'svg[data-icon="inline-start"]',
    );
    expect(deleteIcon?.getAttribute("class") ?? "").toContain("animate-spin");
    expect(deleteConfirm.querySelectorAll("svg")).toHaveLength(1);
    await waitFor(() => expect(resolveDelete).not.toBeNull());
    act(() => {
      resolveDelete?.();
    });
    await waitFor(() =>
      expect(screen.queryByTestId("system-file-delete-dialog")).toBeNull(),
    );
  });
});
