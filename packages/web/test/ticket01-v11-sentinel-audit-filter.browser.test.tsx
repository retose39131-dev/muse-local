import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { AuditLogEntryDto } from "@muse/shared";
import { LocaleProvider } from "../src/lib/i18n";
import { SentinelView } from "../src/components/views/sentinel-view";

const NOW = "2026-12-18T10:00:00.000Z";
const CJK_RE = /[\u3400-\u4dbf\u4e00-\u9fff\uf900-\ufaff]/;

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(body === null ? null : JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" },
  });
}

const BASE_ENTRY: AuditLogEntryDto = {
  id: 1,
  createdAt: NOW,
  threadId: "main",
  runId: "run-allow",
  toolCallId: null,
  toolName: "web_request",
  actionKind: "http",
  target: "news.example.com",
  method: "GET",
  path: "/today",
  params: { page: 1 },
  decision: "allow",
  source: "default",
  policyId: null,
  policyName: null,
  reason: "Default: Public web GET browsing is allowed",
  reasonCode: null,
  reasonParams: null,
  approvalId: null,
  approvalStatus: null,
  approvalFeedback: null,
};

const AUDIT_ENTRIES: AuditLogEntryDto[] = [
  BASE_ENTRY,
  {
    ...BASE_ENTRY,
    id: 2,
    runId: "run-security",
    toolName: "browser_read",
    actionKind: "tool",
    target: "browser",
    method: "browser_read",
    path: null,
    params: { url: "https://injected.example/article" },
    decision: "ask",
    source: "security",
    reason:
      "Potential indirect prompt injection detected in browser_read (instruction_override); output fenced and Run egress escalated to require approval",
    reasonCode: "prompt_injection_detected",
    reasonParams: {
      source: "browser_read",
      categories: "instruction_override",
    },
  },
  {
    ...BASE_ENTRY,
    id: 3,
    runId: "run-deny",
    target: "blocked.example.com",
    decision: "deny",
    source: "rule",
    policyName: "Deny blocked",
    reason: 'Deny rule "Deny blocked" matched',
    reasonCode: "rule_deny_matched",
    reasonParams: { policyName: "Deny blocked" },
  },
];

function stubSentinelApi(entries = AUDIT_ENTRIES) {
  const auditCalls: string[] = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url === "/api/sentinel/policies") {
        return jsonResponse({ policies: [] });
      }
      if (url.startsWith("/api/approvals")) {
        return jsonResponse({ approvals: [] });
      }
      if (url.startsWith("/api/sentinel/audit")) {
        auditCalls.push(url);
        const parsed = new URL(url, "http://localhost");
        const source = parsed.searchParams.get("source");
        const reasonCode = parsed.searchParams.get("reasonCode");
        const decision = parsed.searchParams.get("decision");
        const filtered = entries.filter(
          (entry) =>
            (!source || entry.source === source) &&
            (!reasonCode || entry.reasonCode === reasonCode) &&
            (!decision || entry.decision === decision),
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
              (entry) =>
                entry.reasonCode === "prompt_injection_detected" ||
                entry.reasonCode === "prompt_injection_egress_requires_approval",
            ).length,
          },
        });
      }
      return jsonResponse({ error: { message: "not found" } }, 404);
    }),
  );
  return auditCalls;
}

function renderSentinel() {
  return render(
    <LocaleProvider>
      <SentinelView />
    </LocaleProvider>,
  );
}

beforeEach(() => {
  window.localStorage.setItem("muse.locale", "en");
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  window.localStorage.clear();
});

describe("Ticket 01 v11 Sentinel audit posture summary and filters", () => {
  it("shows SQL summary counts, security badges and one-click security filtering", async () => {
    const auditCalls = stubSentinelApi();
    renderSentinel();
    await waitFor(() =>
      expect(screen.getAllByTestId("audit-entry")).toHaveLength(3),
    );

    const summary = screen.getByTestId("sentinel-audit-summary");
    expect(summary.textContent).toContain("Allow 1");
    expect(summary.textContent).toContain("Ask 1");
    expect(summary.textContent).toContain("Deny 1");
    expect(
      within(summary).getByTestId("audit-summary-prompt-injection").textContent,
    ).toContain("Prompt injection 1");
    const securityToggle = within(summary).getByTestId(
      "audit-summary-security",
    );
    expect(securityToggle.tagName).toBe("BUTTON");
    expect(securityToggle.getAttribute("aria-pressed")).toBe("false");
    expect(securityToggle.textContent).toMatch(/Security\s*1/);

    const entries = screen.getAllByTestId("audit-entry");
    const securityEntry = entries.find(
      (entry) => entry.getAttribute("data-source") === "security",
    );
    expect(securityEntry).toBeTruthy();
    expect(securityEntry?.getAttribute("data-reason-code")).toBe(
      "prompt_injection_detected",
    );
    expect(
      within(securityEntry!).getByTestId("audit-source-security-badge")
        .textContent,
    ).toBe("Security");
    const allowEntry = entries.find(
      (entry) => entry.getAttribute("data-source") === "default",
    );
    expect(
      within(allowEntry!).queryByTestId("audit-source-security-badge"),
    ).toBeNull();
    expect(allowEntry?.getAttribute("data-reason-code")).toBe("");
    expect(screen.queryByTestId("audit-reset-filters")).toBeNull();

    fireEvent.click(securityToggle);
    await waitFor(() =>
      expect(auditCalls.at(-1)).toContain("source=security"),
    );
    await waitFor(() =>
      expect(screen.getAllByTestId("audit-entry")).toHaveLength(1),
    );
    expect(
      (screen.getByTestId("audit-filter-source") as HTMLSelectElement).value,
    ).toBe("security");
    expect(securityToggle.getAttribute("aria-pressed")).toBe("true");
    const filteredEntry = screen.getByTestId("audit-entry");
    expect(filteredEntry.getAttribute("data-source")).toBe("security");
    expect(
      within(filteredEntry).getByTestId("audit-source-security-badge"),
    ).toBeTruthy();
    expect(screen.getByTestId("audit-reset-filters")).toBeTruthy();

    fireEvent.click(securityToggle);
    await waitFor(() => {
      const lastCall = auditCalls.at(-1) ?? "";
      expect(lastCall).not.toContain("source=security");
    });
    await waitFor(() =>
      expect(screen.getAllByTestId("audit-entry")).toHaveLength(3),
    );
    expect(securityToggle.getAttribute("aria-pressed")).toBe("false");
    expect(screen.queryByTestId("audit-reset-filters")).toBeNull();
  });

  it("submits Source and Reason filters and resets all filters cleanly", async () => {
    const auditCalls = stubSentinelApi();
    renderSentinel();
    await waitFor(() =>
      expect(screen.getAllByTestId("audit-entry")).toHaveLength(3),
    );

    const sourceSelect = screen.getByTestId(
      "audit-filter-source",
    ) as HTMLSelectElement;
    const reasonSelect = screen.getByTestId(
      "audit-filter-reason",
    ) as HTMLSelectElement;
    expect(Array.from(sourceSelect.options).map((option) => option.value)).toEqual(
      ["", "security", "rule", "default"],
    );
    expect(Array.from(reasonSelect.options).map((option) => option.value)).toEqual(
      [
        "",
        "prompt_injection_detected",
        "prompt_injection_egress_requires_approval",
        "tainted_egress_requires_approval",
        "sensitive_write_always_requires_approval",
        "security_standin_token_cross_domain",
      ],
    );

    fireEvent.change(sourceSelect, { target: { value: "security" } });
    expect(
      screen.getByTestId("audit-summary-security").getAttribute("aria-pressed"),
    ).toBe("false");
    fireEvent.change(reasonSelect, {
      target: { value: "prompt_injection_detected" },
    });
    expect(screen.getByTestId("audit-reset-filters")).toBeTruthy();

    fireEvent.click(screen.getByTestId("audit-apply-filters"));
    await waitFor(() => {
      const lastCall = auditCalls.at(-1) ?? "";
      expect(lastCall).toContain("source=security");
      expect(lastCall).toContain("reasonCode=prompt_injection_detected");
    });
    await waitFor(() =>
      expect(
        screen.getByTestId("audit-summary-security").getAttribute("aria-pressed"),
      ).toBe("true"),
    );
    await waitFor(() =>
      expect(screen.getAllByTestId("audit-entry")).toHaveLength(1),
    );
    const filteredEntry = screen.getByTestId("audit-entry");
    expect(filteredEntry.getAttribute("data-source")).toBe("security");
    expect(filteredEntry.getAttribute("data-reason-code")).toBe(
      "prompt_injection_detected",
    );

    fireEvent.click(screen.getByTestId("audit-reset-filters"));
    await waitFor(() => {
      const lastCall = auditCalls.at(-1) ?? "";
      expect(lastCall).toBe("/api/sentinel/audit");
    });
    await waitFor(() =>
      expect(screen.getAllByTestId("audit-entry")).toHaveLength(3),
    );
    expect(sourceSelect.value).toBe("");
    expect(reasonSelect.value).toBe("");
    expect(screen.queryByTestId("audit-reset-filters")).toBeNull();
  });

  it("renders canonical English labels with zero CJK key leakage in en locale", async () => {
    stubSentinelApi();
    renderSentinel();
    await waitFor(() =>
      expect(screen.getAllByTestId("audit-entry")).toHaveLength(3),
    );

    const sourceSelect = screen.getByTestId(
      "audit-filter-source",
    ) as HTMLSelectElement;
    const reasonSelect = screen.getByTestId(
      "audit-filter-reason",
    ) as HTMLSelectElement;
    expect(
      Array.from(sourceSelect.options).map((option) => option.textContent),
    ).toEqual(["All sources", "Security", "Policy rule", "Default"]);
    expect(
      Array.from(reasonSelect.options).map((option) => option.textContent),
    ).toEqual([
      "All reasons",
      "Prompt injection detected",
      "Prompt injection egress requires approval",
      "Tainted egress requires approval",
      "Sensitive write always requires approval",
      "Stand-in Token sent to unbound domain",
    ]);

    expect(screen.getByTestId("sentinel-audit-summary").textContent).not.toMatch(
      CJK_RE,
    );
    expect(
      document.body.textContent ?? "",
    ).toContain("Audit log");
    for (const label of [
      "Filters",
      "Decision",
      "Source",
      "Reason",
      "Apply filters",
      "Append-only",
    ]) {
      expect(screen.getByText(label)).toBeTruthy();
    }
    expect(
      within(screen.getByTestId("sentinel-audit-summary")).getByText(
        /Prompt injection/,
      ),
    ).toBeTruthy();
    for (const entry of screen.getAllByTestId("audit-entry")) {
      expect(entry.textContent ?? "").not.toMatch(CJK_RE);
    }
  });
});
