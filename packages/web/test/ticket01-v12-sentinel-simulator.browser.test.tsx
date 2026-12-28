import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type {
  SentinelSimulateRequest,
  SentinelSimulateResponse,
} from "@muse/shared";
import { LocaleProvider } from "../src/lib/i18n";
import { SentinelView } from "../src/components/views/sentinel-view";

const CJK_RE = /[\u3400-\u4dbf\u4e00-\u9fff\uf900-\ufaff]/;

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" },
  });
}

const DEFAULT_ALLOW_RESPONSE: SentinelSimulateResponse = {
  decision: {
    effect: "allow",
    source: "default",
    policyId: null,
    policyName: null,
    reason: "Default: Public web GET browsing is allowed",
    reasonCode: "public_web_get_allowed",
    reasonParams: null,
  },
  normalizedAction: {
    kind: "http",
    target: "example.com",
    method: "GET",
    path: "/",
    host: "example.com",
  },
  taintContext: {
    runTainted: false,
    taintMode: "none",
    sources: [],
  },
};

const PROMPT_INJECTION_ASK_RESPONSE: SentinelSimulateResponse = {
  decision: {
    effect: "ask",
    source: "default",
    policyId: null,
    policyName: null,
    reason:
      "External input contained suspected indirect prompt injection; outbound access to example.org requires Owner approval",
    reasonCode: "prompt_injection_egress_requires_approval",
    reasonParams: { host: "example.org" },
  },
  normalizedAction: {
    kind: "http",
    target: "example.org",
    method: "GET",
    path: "/article",
    host: "example.org",
  },
  taintContext: {
    runTainted: true,
    taintMode: "prompt_injection",
    sources: ["prompt_injection_detected"],
  },
};

interface StubOptions {
  simulateResponse?: () => Response;
}

function stubSentinelApi(options: StubOptions = {}) {
  const simulateCalls: SentinelSimulateRequest[] = [];
  const auditCalls: string[] = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      if (url === "/api/sentinel/policies") {
        return jsonResponse({ policies: [] });
      }
      if (url.startsWith("/api/approvals")) {
        return jsonResponse({ approvals: [] });
      }
      if (url.startsWith("/api/sentinel/audit")) {
        auditCalls.push(url);
        return jsonResponse({
          entries: [],
          total: 0,
          summary: {
            total: 0,
            allow: 0,
            ask: 0,
            deny: 0,
            security: 0,
            promptInjection: 0,
          },
        });
      }
      if (url === "/api/sentinel/simulate" && init?.method === "POST") {
        const body = JSON.parse(String(init.body)) as SentinelSimulateRequest;
        simulateCalls.push(body);
        if (options.simulateResponse) return options.simulateResponse();
        return jsonResponse(DEFAULT_ALLOW_RESPONSE);
      }
      return jsonResponse({ error: { message: "not found" } }, 404);
    }),
  );
  return { simulateCalls, auditCalls };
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

describe("Ticket 01 v12 Sentinel policy dry-run simulator panel", () => {
  it("simulates the default HTTP GET draft as Allow with a dry-run result", async () => {
    const { simulateCalls } = stubSentinelApi();
    renderSentinel();

    const panel = await screen.findByTestId("sentinel-simulator-panel");
    expect(
      (screen.getByTestId("sentinel-simulate-kind") as HTMLSelectElement).value,
    ).toBe("http");
    expect(
      (screen.getByTestId("sentinel-simulate-target") as HTMLInputElement)
        .value,
    ).toBe("example.com");
    expect(
      (screen.getByTestId("sentinel-simulate-method") as HTMLInputElement)
        .value,
    ).toBe("GET");
    expect(
      (screen.getByTestId("sentinel-simulate-path") as HTMLInputElement).value,
    ).toBe("/");
    expect(
      (screen.getByTestId("sentinel-simulate-taint") as HTMLSelectElement)
        .value,
    ).toBe("none");
    expect(panel.textContent ?? "").not.toMatch(CJK_RE);
    expect(panel.textContent).toContain("Dry-run simulator");

    fireEvent.click(screen.getByTestId("sentinel-simulate-submit"));

    await waitFor(() => expect(simulateCalls).toHaveLength(1));
    expect(simulateCalls[0]).toEqual({
      actionKind: "http",
      target: "example.com",
      method: "GET",
      path: "/",
      taintMode: "none",
    });

    const result = await screen.findByTestId("sentinel-simulate-result");
    expect(within(result).getByTestId("sentinel-simulate-effect").textContent)
      .toBe("Allow");
    expect(within(result).getByTestId("sentinel-simulate-source").textContent)
      .toBe("Default");
    expect(within(result).getByTestId("sentinel-simulate-reason").textContent)
      .toContain("Default: Public web GET browsing is allowed");
    expect(result.textContent).toContain(
      "Dry run only — no audit log entries or approvals are created.",
    );
    expect(panel.textContent ?? "").not.toMatch(CJK_RE);
  });

  it("escalates to Ask with prompt-injection taint chosen by the Owner", async () => {
    const { simulateCalls } = stubSentinelApi({
      simulateResponse: () => jsonResponse(PROMPT_INJECTION_ASK_RESPONSE),
    });
    renderSentinel();

    await screen.findByTestId("sentinel-simulator-panel");
    fireEvent.change(screen.getByTestId("sentinel-simulate-target"), {
      target: { value: "example.org" },
    });
    fireEvent.change(screen.getByTestId("sentinel-simulate-path"), {
      target: { value: "/article" },
    });
    fireEvent.change(screen.getByTestId("sentinel-simulate-taint"), {
      target: { value: "prompt_injection" },
    });
    fireEvent.click(screen.getByTestId("sentinel-simulate-submit"));

    await waitFor(() => expect(simulateCalls).toHaveLength(1));
    expect(simulateCalls[0]).toMatchObject({
      actionKind: "http",
      target: "example.org",
      method: "GET",
      path: "/article",
      taintMode: "prompt_injection",
    });

    const result = await screen.findByTestId("sentinel-simulate-result");
    expect(within(result).getByTestId("sentinel-simulate-effect").textContent)
      .toBe("Ask");
    expect(within(result).getByTestId("sentinel-simulate-source").textContent)
      .toBe("Default");
    expect(within(result).getByTestId("sentinel-simulate-reason").textContent)
      .toContain(
        "External input contained suspected indirect prompt injection; outbound access to example.org requires Owner approval",
      );
  });

  it("renders matched policy names for rule decisions", async () => {
    stubSentinelApi({
      simulateResponse: () =>
        jsonResponse({
          decision: {
            effect: "deny",
            source: "rule",
            policyId: "policy-deny",
            policyName: "Deny blocked host",
            reason: 'Deny rule "Deny blocked host" matched',
            reasonCode: "rule_deny_matched",
            reasonParams: { policyName: "Deny blocked host" },
          },
          normalizedAction: {
            kind: "http",
            target: "blocked.example.com",
            method: "GET",
            path: "/",
            host: "blocked.example.com",
          },
          taintContext: {
            runTainted: false,
            taintMode: "none",
            sources: [],
          },
        } satisfies SentinelSimulateResponse),
    });
    renderSentinel();

    await screen.findByTestId("sentinel-simulator-panel");
    fireEvent.change(screen.getByTestId("sentinel-simulate-target"), {
      target: { value: "blocked.example.com" },
    });
    fireEvent.click(screen.getByTestId("sentinel-simulate-submit"));

    const result = await screen.findByTestId("sentinel-simulate-result");
    expect(within(result).getByTestId("sentinel-simulate-effect").textContent)
      .toBe("Deny");
    expect(within(result).getByTestId("sentinel-simulate-source").textContent)
      .toBe("Policy rule");
    expect(result.textContent).toContain("Deny blocked host");
    expect(within(result).getByTestId("sentinel-simulate-reason").textContent)
      .toContain('Deny rule "Deny blocked host" matched');
  });

  it("shows the error banner when simulation fails", async () => {
    const { auditCalls } = stubSentinelApi({
      simulateResponse: () =>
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

    await screen.findByTestId("sentinel-simulator-panel");
    const auditCountBefore = auditCalls.length;
    fireEvent.click(screen.getByTestId("sentinel-simulate-submit"));

    const banner = await screen.findByTestId("sentinel-simulate-error");
    expect(banner.getAttribute("role")).toBe("alert");
    expect(banner.textContent).toContain("Request validation failed");
    expect(screen.queryByTestId("sentinel-simulate-result")).toBeNull();
    expect(auditCalls.length).toBe(auditCountBefore);
  });

  it("renders clean Chinese copy and localized reasons in zh-CN", async () => {
    window.localStorage.setItem("muse.locale", "zh-CN");
    stubSentinelApi();
    renderSentinel();

    const panel = await screen.findByTestId("sentinel-simulator-panel");
    expect(panel.textContent).toContain("演练模拟器");
    expect(panel.textContent).toContain("动作类型");
    expect(panel.textContent).toContain("污点上下文");
    expect(panel.textContent).toContain("模拟");
    expect(panel.textContent).not.toContain("Dry-run simulator");

    fireEvent.click(screen.getByTestId("sentinel-simulate-submit"));
    const result = await screen.findByTestId("sentinel-simulate-result");
    expect(within(result).getByTestId("sentinel-simulate-effect").textContent)
      .toBe("放行");
    expect(within(result).getByTestId("sentinel-simulate-source").textContent)
      .toBe("默认");
    expect(within(result).getByTestId("sentinel-simulate-reason").textContent)
      .toContain("默认：允许公开网页 GET 浏览");
    expect(result.textContent).toContain("仅演练——不会写入审计日志或创建审批。");
  });
});
