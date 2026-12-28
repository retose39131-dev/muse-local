import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  policyCreateRequestSchema,
  sentinelSimulateRequestSchema,
  type AuditLogEntryDto,
  type SentinelSimulateRequest,
  type SentinelSimulateResponse,
} from "@muse/shared";
import {
  auditEntryToPolicyDraft,
  auditEntryToSimulatorDraft,
} from "../src/components/sentinel/sentinel-view-model";
import { SentinelView } from "../src/components/views/sentinel-view";
import { LocaleProvider } from "../src/lib/i18n";

const BASE_ENTRY: AuditLogEntryDto = {
  id: 1,
  createdAt: "2026-12-18T10:00:00.000Z",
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

const INJECTION_ENTRY: AuditLogEntryDto = {
  ...BASE_ENTRY,
  id: 2,
  runId: "run-injection",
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
  reasonParams: { source: "browser_read", categories: "instruction_override" },
};

const DENY_ENTRY: AuditLogEntryDto = {
  ...BASE_ENTRY,
  id: 3,
  runId: "run-deny",
  target: "blocked.example.com",
  path: "/secret",
  decision: "deny",
  source: "rule",
  policyName: "Deny blocked",
  reason: 'Deny rule "Deny blocked" matched',
  reasonCode: "rule_deny_matched",
  reasonParams: { policyName: "Deny blocked" },
};

const AUDIT_ENTRIES = [BASE_ENTRY, INJECTION_ENTRY, DENY_ENTRY];

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" },
  });
}

function textResponse(
  body: string,
  contentType: string,
  status = 200,
): Response {
  return new Response(body, {
    status,
    headers: { "content-type": contentType },
  });
}

const PROMPT_INJECTION_ASK_RESPONSE: SentinelSimulateResponse = {
  decision: {
    effect: "ask",
    source: "default",
    policyId: null,
    policyName: null,
    reason:
      "External input contained suspected indirect prompt injection; outbound access to browser requires Owner approval",
    reasonCode: "prompt_injection_egress_requires_approval",
    reasonParams: { host: "browser" },
  },
  normalizedAction: {
    kind: "tool",
    target: "browser",
    method: "browser_read",
    path: null,
    host: null,
  },
  taintContext: {
    runTainted: true,
    taintMode: "prompt_injection",
    sources: ["prompt_injection_detected"],
  },
};

interface StubOptions {
  entries?: AuditLogEntryDto[];
  simulateResponse?: (body: SentinelSimulateRequest) => Response;
  exportResponse?: (url: string, init?: RequestInit) => Response;
}

function stubSentinelApi(options: StubOptions = {}) {
  const entries = options.entries ?? AUDIT_ENTRIES;
  const simulateCalls: SentinelSimulateRequest[] = [];
  const auditCalls: string[] = [];
  const exportCalls: Array<{ url: string; accept: string | null }> = [];
  const policyWrites: string[] = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      const method = init?.method ?? "GET";
      if (url === "/api/sentinel/policies") {
        if (method !== "GET") policyWrites.push(`${method} ${url}`);
        return jsonResponse({ policies: [] });
      }
      if (url.startsWith("/api/approvals")) {
        return jsonResponse({ approvals: [] });
      }
      if (url.startsWith("/api/sentinel/audit/export")) {
        const headers = new Headers(init?.headers);
        exportCalls.push({ url, accept: headers.get("accept") });
        if (options.exportResponse) {
          return options.exportResponse(url, init);
        }
        const format = new URL(url, "http://localhost").searchParams.get(
          "format",
        );
        if (format === "csv") {
          return textResponse(
            "id,createdAt,decision\n1,2026-12-18T10:00:00.000Z,allow",
            "text/csv; charset=utf-8",
          );
        }
        return textResponse(
          JSON.stringify({
            entries: [],
            total: entries.length,
            summary: {
              total: entries.length,
              allow: entries.filter((entry) => entry.decision === "allow")
                .length,
              ask: entries.filter((entry) => entry.decision === "ask")
                .length,
              deny: entries.filter((entry) => entry.decision === "deny")
                .length,
              security: entries.filter((entry) => entry.source === "security")
                .length,
              promptInjection: entries.filter(
                (entry) =>
                  entry.reasonCode === "prompt_injection_detected" ||
                  entry.reasonCode ===
                    "prompt_injection_egress_requires_approval",
              ).length,
            },
          }),
          "application/json; charset=utf-8",
        );
      }
      if (url.startsWith("/api/sentinel/audit")) {
        auditCalls.push(url);
        const parsed = new URL(url, "http://localhost");
        const source = parsed.searchParams.get("source");
        const reasonCode = parsed.searchParams.get("reasonCode");
        const decision = parsed.searchParams.get("decision");
        const target = parsed.searchParams.get("target");
        const runId = parsed.searchParams.get("runId");
        const filtered = entries.filter(
          (entry) =>
            (!source || entry.source === source) &&
            (!reasonCode || entry.reasonCode === reasonCode) &&
            (!decision || entry.decision === decision) &&
            (!target || entry.target.includes(target)) &&
            (!runId || entry.runId === runId),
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
                entry.reasonCode ===
                  "prompt_injection_egress_requires_approval",
            ).length,
          },
        });
      }
      if (url === "/api/sentinel/simulate" && method === "POST") {
        const body = JSON.parse(String(init?.body)) as SentinelSimulateRequest;
        simulateCalls.push(body);
        if (options.simulateResponse) return options.simulateResponse(body);
        return jsonResponse(PROMPT_INJECTION_ASK_RESPONSE);
      }
      return jsonResponse({ error: { message: "not found" } }, 404);
    }),
  );
  return { simulateCalls, auditCalls, exportCalls, policyWrites };
}

function renderSentinel() {
  return render(
    <LocaleProvider>
      <SentinelView />
    </LocaleProvider>,
  );
}

function captureDownloads() {
  const blobs: Blob[] = [];
  const clicks: Array<{ href: string; download: string }> = [];
  const originalCreate = Object.getOwnPropertyDescriptor(URL, "createObjectURL");
  const originalRevoke = Object.getOwnPropertyDescriptor(URL, "revokeObjectURL");
  Object.defineProperty(URL, "createObjectURL", {
    configurable: true,
    writable: true,
    value: vi.fn((blob: Blob) => {
      blobs.push(blob);
      return `blob:sentinel-export-${blobs.length}`;
    }),
  });
  Object.defineProperty(URL, "revokeObjectURL", {
    configurable: true,
    writable: true,
    value: vi.fn(),
  });
  const clickSpy = vi
    .spyOn(HTMLAnchorElement.prototype, "click")
    .mockImplementation(function (this: HTMLAnchorElement) {
      clicks.push({ href: this.href, download: this.download });
    });
  return {
    blobs,
    clicks,
    restore: () => {
      clickSpy.mockRestore();
      if (originalCreate) {
        Object.defineProperty(URL, "createObjectURL", originalCreate);
      }
      if (originalRevoke) {
        Object.defineProperty(URL, "revokeObjectURL", originalRevoke);
      }
    },
  };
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

describe("Ticket 01 v13 Sentinel audit replay projections", () => {
  it("projects audit entries into simulator drafts with taint inference", () => {
    expect(auditEntryToSimulatorDraft(BASE_ENTRY)).toEqual({
      actionKind: "http",
      target: "news.example.com",
      method: "GET",
      path: "/today",
      taintMode: "none",
    });

    for (const reasonCode of [
      "prompt_injection_detected",
      "prompt_injection_egress_requires_approval",
    ] as const) {
      expect(
        auditEntryToSimulatorDraft({ ...BASE_ENTRY, reasonCode }).taintMode,
      ).toBe("prompt_injection");
    }

    expect(
      auditEntryToSimulatorDraft({
        ...BASE_ENTRY,
        reasonCode: "tainted_egress_requires_approval",
      }).taintMode,
    ).toBe("sensitive_data");

    expect(
      auditEntryToSimulatorDraft({
        ...BASE_ENTRY,
        actionKind: "connector",
        target: "gmail",
        method: "send_email",
        path: null,
      }),
    ).toEqual({
      actionKind: "connector",
      target: "gmail",
      method: "send_email",
      path: "",
      taintMode: "none",
    });
  });

  it("projects audit entries into policy form drafts for each action kind", () => {
    const blockedHttp = auditEntryToPolicyDraft({
      ...BASE_ENTRY,
      decision: "deny",
      target: "blocked.example.com",
      method: "GET",
      path: "/secret",
    });
    expect(blockedHttp.name).toBeTruthy();
    expect(blockedHttp.name?.length).toBeLessThanOrEqual(120);
    expect(blockedHttp.name).toContain("blocked.example.com");
    expect(blockedHttp.effect).toBe("allow");
    expect(blockedHttp.host).toBe("blocked.example.com");
    expect(blockedHttp.method).toBe("GET");
    expect(blockedHttp.path).toBe("/secret");

    const allowedHttp = auditEntryToPolicyDraft({ ...BASE_ENTRY });
    expect(allowedHttp.effect).toBe("deny");
    expect(allowedHttp.host).toBe("news.example.com");

    const connector = auditEntryToPolicyDraft({
      ...BASE_ENTRY,
      actionKind: "connector",
      target: "gmail",
      method: "send_email",
      path: null,
      decision: "ask",
    });
    expect(connector.effect).toBe("allow");
    expect(connector.connector).toBe("gmail");
    expect(connector.action).toBe("send_email");

    const tool = auditEntryToPolicyDraft({
      ...BASE_ENTRY,
      actionKind: "tool",
      target: "system_file",
      method: "write",
      path: "SOUL.md",
      decision: "deny",
    });
    expect(tool.effect).toBe("allow");
    expect(tool.target).toBe("system_file");
    expect(tool.action).toBe("write");
    expect(tool.path).toBe("SOUL.md");

    const hugeUrl = `https://evil.example/${"segment/".repeat(40)}page?token=${"x".repeat(1600)}`;
    const longBrowserEntry: AuditLogEntryDto = {
      ...BASE_ENTRY,
      actionKind: "tool",
      target: "browser",
      method: "browser_navigate",
      path: hugeUrl,
      decision: "ask",
      reasonCode: "prompt_injection_egress_requires_approval",
    };
    const clampedSim = auditEntryToSimulatorDraft(longBrowserEntry);
    expect(clampedSim.path.length).toBeLessThanOrEqual(500);
    expect(
      sentinelSimulateRequestSchema.safeParse({
        ...clampedSim,
        path: clampedSim.path || null,
      }).success,
    ).toBe(true);

    const clampedPolicy = auditEntryToPolicyDraft({
      ...longBrowserEntry,
      method: "x".repeat(150),
      target: "y".repeat(150),
    });
    expect(
      policyCreateRequestSchema.safeParse({
        name: clampedPolicy.name,
        effect: clampedPolicy.effect,
        target: clampedPolicy.target || null,
        connector: clampedPolicy.connector || null,
        action: clampedPolicy.action || null,
        host: clampedPolicy.host || null,
        method: clampedPolicy.method || null,
        path: clampedPolicy.path || null,
      }).success,
    ).toBe(true);

    const wildcardTool = auditEntryToPolicyDraft({
      ...BASE_ENTRY,
      actionKind: "tool",
      target: "workspace",
      method: "read_file",
      path: "notes/*.md",
      decision: "ask",
    });
    expect(wildcardTool.path).toBe("");
  });
});

describe("Ticket 01 v13 Sentinel audit replay actions", () => {
  it("prefills and immediately runs the dry-run simulator from an audit entry", async () => {
    const { simulateCalls, auditCalls } = stubSentinelApi();
    renderSentinel();
    await waitFor(() =>
      expect(screen.getAllByTestId("audit-entry")).toHaveLength(3),
    );
    const auditCountBefore = auditCalls.length;
    const entry = screen
      .getAllByTestId("audit-entry")
      .find((item) => item.getAttribute("data-run-id") === "run-injection");
    expect(entry).toBeTruthy();

    fireEvent.click(within(entry!).getByTestId("audit-entry-simulate"));

    await waitFor(() => expect(simulateCalls).toHaveLength(1));
    expect(simulateCalls[0]).toEqual({
      actionKind: "tool",
      target: "browser",
      method: "browser_read",
      path: null,
      taintMode: "prompt_injection",
    });
    expect(
      (screen.getByTestId("sentinel-simulate-kind") as HTMLSelectElement).value,
    ).toBe("tool");
    expect(
      (screen.getByTestId("sentinel-simulate-target") as HTMLInputElement)
        .value,
    ).toBe("browser");
    expect(
      (screen.getByTestId("sentinel-simulate-method") as HTMLInputElement)
        .value,
    ).toBe("browser_read");
    expect(
      (screen.getByTestId("sentinel-simulate-path") as HTMLInputElement).value,
    ).toBe("");
    expect(
      (screen.getByTestId("sentinel-simulate-taint") as HTMLSelectElement)
        .value,
    ).toBe("prompt_injection");

    const result = await screen.findByTestId("sentinel-simulate-result");
    expect(within(result).getByTestId("sentinel-simulate-effect").textContent)
      .toBe("Ask");
    expect(auditCalls.length).toBe(auditCountBefore);
  });

  it("prefills and focuses the policy form from an audit entry", async () => {
    const { policyWrites } = stubSentinelApi();
    renderSentinel();
    await waitFor(() =>
      expect(screen.getAllByTestId("audit-entry")).toHaveLength(3),
    );
    const entry = screen
      .getAllByTestId("audit-entry")
      .find((item) => item.getAttribute("data-run-id") === "run-deny");
    expect(entry).toBeTruthy();

    fireEvent.click(within(entry!).getByTestId("audit-entry-create-policy"));

    const nameInput = screen.getByTestId(
      "policy-name-input",
    ) as HTMLInputElement;
    expect(nameInput.value).toBeTruthy();
    expect(nameInput.value).toContain("blocked.example.com");
    expect(nameInput.value.length).toBeLessThanOrEqual(120);
    expect(
      (screen.getByTestId("policy-effect-select") as HTMLSelectElement).value,
    ).toBe("allow");
    expect(
      (screen.getByTestId("policy-host-input") as HTMLInputElement).value,
    ).toBe("blocked.example.com");
    expect(
      (screen.getByTestId("policy-method-input") as HTMLInputElement).value,
    ).toBe("GET");
    expect(
      (screen.getByTestId("policy-path-input") as HTMLInputElement).value,
    ).toBe("/secret");
    expect(document.activeElement).toBe(nameInput);
    expect(screen.getByText("New policy")).toBeTruthy();
    expect(policyWrites).toEqual([]);
  });
});

describe("Ticket 01 v13 Sentinel audit export actions", () => {
  it("triggers JSON and CSV blob downloads from applied filters", async () => {
    const capture = captureDownloads();
    try {
      const { exportCalls } = stubSentinelApi();
      renderSentinel();
      await waitFor(() =>
        expect(screen.getAllByTestId("audit-entry")).toHaveLength(3),
      );
      expect(screen.getByTestId("audit-export-json").textContent).toBe(
        "Export JSON",
      );
      expect(screen.getByTestId("audit-export-csv").textContent).toBe(
        "Export CSV",
      );

      fireEvent.click(screen.getByTestId("audit-summary-security"));
      await waitFor(() =>
        expect(screen.getAllByTestId("audit-entry")).toHaveLength(1),
      );

      fireEvent.click(screen.getByTestId("audit-export-json"));
      await waitFor(() => expect(exportCalls).toHaveLength(1));
      expect(exportCalls[0]).toEqual({
        url: "/api/sentinel/audit/export?source=security&format=json",
        accept: "application/json",
      });
      expect(await screen.findByText("Audit log exported as JSON."))
        .toBeTruthy();
      expect(capture.clicks[0]?.download).toBe("sentinel-audit-export.json");
      const jsonBlob = capture.blobs[0];
      expect(jsonBlob?.type).toBe("application/json;charset=utf-8");
      expect(await jsonBlob?.text()).toContain('"total":3');

      fireEvent.click(screen.getByTestId("audit-export-csv"));
      await waitFor(() => expect(exportCalls).toHaveLength(2));
      expect(exportCalls[1]).toEqual({
        url: "/api/sentinel/audit/export?source=security&format=csv",
        accept: "text/csv",
      });
      expect(await screen.findByText("Audit log exported as CSV."))
        .toBeTruthy();
      expect(capture.clicks[1]?.download).toBe("sentinel-audit-export.csv");
      const csvBlob = capture.blobs[1];
      expect(csvBlob?.type).toBe("text/csv;charset=utf-8");
      expect(await csvBlob?.text()).toContain("id,createdAt,decision");
    } finally {
      capture.restore();
    }
  });

  it("localizes export controls, entry actions and notices in zh-CN", async () => {
    window.localStorage.setItem("muse.locale", "zh-CN");
    const capture = captureDownloads();
    try {
      const { exportCalls } = stubSentinelApi();
      renderSentinel();
      await waitFor(() =>
        expect(screen.getAllByTestId("audit-entry")).toHaveLength(3),
      );
      expect(screen.getByTestId("audit-export-json").textContent).toBe(
        "导出 JSON",
      );
      expect(screen.getByTestId("audit-export-csv").textContent).toBe(
        "导出 CSV",
      );
      const firstEntry = screen.getAllByTestId("audit-entry")[0];
      expect(firstEntry).toBeTruthy();
      expect(
        within(firstEntry!).getByTestId("audit-entry-simulate").textContent,
      ).toBe("模拟此操作");
      expect(
        within(firstEntry!).getByTestId("audit-entry-create-policy")
          .textContent,
      ).toBe("创建策略");

      fireEvent.click(screen.getByTestId("audit-export-csv"));
      await waitFor(() => expect(exportCalls).toHaveLength(1));
      expect(exportCalls[0]?.url).toBe(
        "/api/sentinel/audit/export?format=csv",
      );
      expect(await screen.findByText("审计日志已导出为 CSV。")).toBeTruthy();
      expect(capture.clicks[0]?.download).toBe("sentinel-audit-export.csv");
    } finally {
      capture.restore();
    }
  });

  it("shows a localized error notice and downloads nothing when export fails", async () => {
    window.localStorage.setItem("muse.locale", "zh-CN");
    const capture = captureDownloads();
    try {
      stubSentinelApi({
        exportResponse: () =>
          jsonResponse(
            {
              error: {
                code: "VALIDATION_ERROR",
                message: "Request validation failed",
              },
            },
            400,
          ),
      });
      renderSentinel();
      await waitFor(() =>
        expect(screen.getAllByTestId("audit-entry")).toHaveLength(3),
      );

      fireEvent.click(screen.getByTestId("audit-export-json"));

      const notice = await screen.findByTestId("sentinel-notice");
      expect(notice.textContent).toContain("导出审计日志失败");
      expect(notice.textContent).toContain("Request validation failed");
      expect(capture.clicks).toHaveLength(0);
    } finally {
      capture.restore();
    }
  });
});
