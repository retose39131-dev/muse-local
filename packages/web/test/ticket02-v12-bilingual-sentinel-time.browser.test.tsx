import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import type { ApprovalDto, AuditLogEntryDto } from "@muse/shared";
import { LocaleProvider } from "../src/lib/i18n";
import { SentinelAuditPanel } from "../src/components/sentinel/sentinel-audit-panel";
import { ApprovalHistoryItem } from "../src/components/common/approval-history-item";
import { AUDIT_FILTER_REASON_CODES } from "../src/lib/sentinel-reason";

const CJK_RE = /[\u3400-\u4dbf\u4e00-\u9fff\uf900-\ufaff]/;
const NOW = new Date("2026-12-18T12:00:00.000Z");

const FILTERS = {
  decision: "",
  source: "",
  reasonCode: "",
  target: "",
  runId: "",
  from: "",
  to: "",
};

const AUDIT_ENTRY: AuditLogEntryDto = {
  id: 1,
  createdAt: "2026-12-18T10:00:00.000Z",
  threadId: "main",
  runId: "run-injection",
  toolCallId: null,
  toolName: "browser_read",
  actionKind: "tool",
  target: "browser",
  method: "browser_read",
  path: null,
  params: { url: "https://injected.example/article" },
  decision: "ask",
  source: "security",
  policyId: null,
  policyName: null,
  reason:
    "Potential indirect prompt injection detected in browser_read (instruction_override,data_exfiltration); output fenced and Run egress escalated to require approval",
  reasonCode: "prompt_injection_detected",
  reasonParams: {
    source: "browser_read",
    categories: "instruction_override,data_exfiltration",
  },
  approvalId: null,
  approvalStatus: null,
  approvalFeedback: null,
};

const APPROVAL: ApprovalDto = {
  id: "approval-1",
  runId: "run-1",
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
  decisionKind: "approved_always",
  decision: "approved_always",
  decisionScope: "always",
  riskLevel: "normal",
  riskCategory: null,
  canAlwaysAllow: true,
  site: "example.com",
  feedback: null,
  remember: true,
  policyId: "policy-1",
  policyRevoked: false,
  humanTitle: "Share data with example.com",
  humanDescription: "Muse wants to send a request to example.com.",
  iconKind: "web",
  createdAt: "2026-12-17T14:00:00.000Z",
  expiresAt: "2026-12-18T14:00:00.000Z",
  decidedAt: "2026-12-17T14:00:00.000Z",
};

function renderAudit() {
  return render(
    <LocaleProvider>
      <SentinelAuditPanel
        audit={{ entries: [AUDIT_ENTRY], total: 1 }}
        filters={FILTERS}
        onFiltersChange={() => undefined}
        onApplyFilters={() => undefined}
        onQuickFilterSource={() => undefined}
        onResetFilters={() => undefined}
      />
    </LocaleProvider>,
  );
}

function renderApproval(approval: ApprovalDto) {
  return render(
    <LocaleProvider>
      <ApprovalHistoryItem approval={approval} now={NOW} />
    </LocaleProvider>,
  );
}

afterEach(() => {
  cleanup();
  window.localStorage.clear();
});

describe("Ticket 02 v12 bilingual Sentinel audit and approval timestamps", () => {
  it("renders readable English reason labels and comma-separated categories with zero delimiter leak", () => {
    window.localStorage.setItem("muse.locale", "en");
    renderAudit();

    const reasonSelect = screen.getByTestId(
      "audit-filter-reason",
    ) as HTMLSelectElement;
    expect(
      Array.from(reasonSelect.options).map((option) => option.value),
    ).toEqual(["", ...AUDIT_FILTER_REASON_CODES]);
    const optionLabels = Array.from(reasonSelect.options).map(
      (option) => option.textContent ?? "",
    );
    expect(optionLabels[0]).toBe("All reasons");
    for (const label of optionLabels.slice(1)) {
      expect(label.trim().length).toBeGreaterThan(0);
      expect(label).not.toContain("_");
      expect(label).not.toMatch(CJK_RE);
    }
    expect(optionLabels).toContain("Prompt injection detected");

    const entry = screen.getByTestId("audit-entry");
    expect(entry.textContent ?? "").toContain(
      "instruction override, data exfiltration",
    );
    expect(entry.textContent ?? "").not.toContain("instruction_override");
    expect(entry.textContent ?? "").not.toContain("、");
    expect(entry.textContent ?? "").not.toMatch(CJK_RE);
    expect(
      screen.getByTestId("sentinel-audit-summary").textContent ?? "",
    ).not.toMatch(CJK_RE);
  });

  it("renders English relative approval timestamps with zero Chinese characters", () => {
    window.localStorage.setItem("muse.locale", "en");
    renderApproval(APPROVAL);

    const item = screen.getByTestId("approval-history-item");
    expect(item.textContent ?? "").toContain("22h ago");
    expect(item.textContent ?? "").toContain("ago");
    expect(item.textContent ?? "").not.toMatch(CJK_RE);

    cleanup();
    renderApproval({
      ...APPROVAL,
      id: "approval-2",
      createdAt: "2026-12-18T11:59:30.000Z",
      decidedAt: "2026-12-18T11:59:30.000Z",
    });
    const recent = screen.getByTestId("approval-history-item");
    expect(recent.textContent ?? "").toContain("Just now");
    expect(recent.textContent ?? "").not.toMatch(CJK_RE);
  });

  it("keeps Chinese labels, delimiters and approval timestamps in zh-CN", () => {
    window.localStorage.setItem("muse.locale", "zh-CN");
    renderAudit();

    const reasonSelect = screen.getByTestId(
      "audit-filter-reason",
    ) as HTMLSelectElement;
    const optionLabels = Array.from(reasonSelect.options).map(
      (option) => option.textContent ?? "",
    );
    expect(optionLabels[0]).toBe("全部原因");
    for (const label of optionLabels.slice(1)) {
      expect(label).not.toContain("_");
      expect(label).toMatch(CJK_RE);
    }
    expect(optionLabels).toContain("检测到提示词注入");

    const entry = screen.getByTestId("audit-entry");
    expect(entry.textContent ?? "").toContain("指令覆盖、数据外泄");

    cleanup();
    renderApproval(APPROVAL);
    const item = screen.getByTestId("approval-history-item");
    expect(item.textContent ?? "").toContain("22小时前");
    expect(item.textContent ?? "").not.toContain("ago");
  });
});
