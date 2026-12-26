import { render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { AuditLogEntryDto } from "@muse/shared";
import { LocaleProvider } from "../../src/lib/i18n";
import { SentinelView } from "../../src/components/views/sentinel-view";

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" },
  });
}

const BASE_ENTRY: Omit<
  AuditLogEntryDto,
  "id" | "reason" | "reasonCode" | "reasonParams"
> = {
  createdAt: "2026-05-20T10:00:00.000Z",
  threadId: "main",
  runId: "run-audit",
  toolCallId: null,
  toolName: "memory_save",
  actionKind: "tool",
  target: "memory",
  method: "memory_save",
  path: null,
  params: {},
  decision: "allow",
  source: "default",
  policyId: null,
  policyName: null,
  approvalId: null,
  approvalStatus: null,
  approvalFeedback: null,
};

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  window.localStorage.clear();
});

describe("Ticket 01 real browser Sentinel audit localization", () => {
  it("renders legacy and structured Sentinel audit reasons in Simplified Chinese", async () => {
    const entries: AuditLogEntryDto[] = [
      {
        ...BASE_ENTRY,
        id: 1,
        reason: "Default: Built-in memory tools are allowed",
        reasonCode: null,
        reasonParams: null,
      },
      {
        ...BASE_ENTRY,
        id: 2,
        decision: "deny",
        source: "rule",
        actionKind: "http",
        target: "blocked.example.com",
        method: "GET",
        reason: 'Deny rule "禁止访问" matched',
        reasonCode: null,
        reasonParams: null,
      },
    ];
    vi.stubGlobal("WebSocket", undefined);
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL) => {
        const url = String(input);
        if (url === "/api/sentinel/policies") {
          return jsonResponse({ policies: [] });
        }
        if (url.startsWith("/api/sentinel/audit")) {
          return jsonResponse({ entries, total: entries.length });
        }
        if (url.startsWith("/api/approvals")) {
          return jsonResponse({ approvals: [] });
        }
        return jsonResponse({ error: { message: "not found" } }, 404);
      }),
    );
    render(
      <LocaleProvider>
        <SentinelView />
      </LocaleProvider>,
    );
    await waitFor(() =>
      expect(screen.getAllByTestId("audit-entry")).toHaveLength(2),
    );
    const text = screen.getByTestId("audit-list").textContent ?? "";
    expect(text).toContain("默认：允许内置记忆工具");
    expect(text).toContain("拒绝规则“禁止访问”已命中");
    expect(text).not.toContain("Default:");
    expect(text).not.toContain("Deny rule");
  });
});
