import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { page } from "vitest/browser";
import type { ApprovalDto, EventHookDto } from "@muse/shared";
import { AssistantDrawer } from "../../src/components/assistant-drawer";
import { EventHooksSection } from "../../src/components/event-hooks/event-hooks-section";
import { LocaleProvider } from "../../src/lib/i18n";

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" },
  });
}

function makeApproval(overrides: Partial<ApprovalDto> = {}): ApprovalDto {
  return {
    id: "ap-hook-browser-1",
    runId: null,
    threadId: "main",
    toolCallId: null,
    toolName: "event_hook_fetch",
    actionKind: "http",
    target: "api.bilibili.com",
    method: "GET",
    path: "/x/web-interface/nav",
    params: {
      url: "https://api.bilibili.com/x/web-interface/nav",
      operation: "event_hook",
      policyDomain: "tool.hooks",
    },
    editedParams: null,
    status: "pending",
    decisionKind: "pending",
    decision: "pending",
    decisionScope: "once",
    riskLevel: "normal",
    riskCategory: null,
    canAlwaysAllow: true,
    site: "api.bilibili.com",
    feedback: null,
    remember: false,
    policyId: null,
    policyRevoked: false,
    policyDomain: "tool.hooks",
    sourceKind: "event_hook",
    sourceId: "hook-1",
    sourceName: "Event Hook: bilibili 15049360 Watch",
    humanTitle: "允许 Muse 访问网页来完成这项定时任务？",
    humanDescription:
      "Muse 想要向 api.bilibili.com/x/web-interface/nav 发送 GET 请求。 该请求来自预定任务“Event Hook: bilibili 15049360 Watch”。",
    iconKind: "web",
    createdAt: "2026-05-01T10:00:00.000Z",
    expiresAt: "2026-05-02T10:00:00.000Z",
    decidedAt: null,
    ...overrides,
  };
}

function makeHook(overrides: Partial<EventHookDto> = {}): EventHookDto {
  return {
    id: "hook-browser-1",
    name: "bilibili 15049360 Watch",
    url: "https://api.bilibili.com/x/space/wbi/arc/search?mid=15049360",
    method: "GET",
    headerNames: [],
    body: null,
    cronExpression: "*/30 * * * *",
    timezone: "Asia/Shanghai",
    extractMode: "json_items",
    itemsPath: "data.list.vlist",
    idField: "bvid",
    titleField: "title",
    urlField: null,
    urlTemplate: "https://www.bilibili.com/video/{{bvid}}",
    summaryField: null,
    regexMatch: null,
    actionMode: "run",
    instruction: "有新视频通知我",
    threadId: "main",
    seedOnFirstRun: true,
    baselineStatus: "unseeded",
    seenCount: 0,
    lastDigest: null,
    lastSnapshot: null,
    enabled: true,
    consecutiveFailures: 0,
    failureThreshold: 5,
    pausedReason: null,
    pendingApprovalId: null,
    triggerCount: 0,
    lastCheckedAt: null,
    lastTriggeredAt: null,
    lastRunId: null,
    lastStatus: null,
    lastError: null,
    nextCheckAt: "2026-05-01T10:30:00.000Z",
    createdAt: "2026-05-01T10:00:00.000Z",
    updatedAt: "2026-05-01T10:00:00.000Z",
    ...overrides,
  };
}

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe("Browser parity: tool.hooks approval provenance, one-click deny, and EventHooksSection", () => {
  it("renders tool.hooks approval provenance inside the 360px drawer without overflow and denies in one click", async () => {
    await page.viewport(1280, 860);
    window.localStorage.setItem("muse.locale", "zh-CN");
    const decisions: Array<{ id: string; body: unknown }> = [];
    const approval = makeApproval();

    vi.spyOn(window, "fetch").mockImplementation(async (input, init) => {
      const url = typeof input === "string" ? input : input.toString();
      const method = (init?.method ?? "GET").toUpperCase();
      if (url.includes("/api/assistant/status")) {
        return jsonResponse({
          status: "connected",
          profile: {
            name: "Muse",
            locale: "zh-CN",
            avatar: { kind: "preset", preset: "phoenix", url: null },
            updatedAt: "2026-05-01T10:00:00.000Z",
          },
          activeRunCount: 0,
          pendingApprovalCount: 1,
          updatedAt: "2026-05-01T10:00:00.000Z",
        });
      }
      if (url.includes("/api/approvals/ap-hook-browser-1/decision") && method === "POST") {
        decisions.push({ id: "ap-hook-browser-1", body: JSON.parse(String(init?.body ?? "{}")) });
        return jsonResponse({
          approval: { ...approval, status: "denied", decisionKind: "denied", decision: "denied" },
        });
      }
      if (url.includes("/api/approvals")) {
        return jsonResponse({ approvals: [approval] });
      }
      if (url.includes("/api/activities")) return jsonResponse({ groups: [] });
      if (url.includes("/api/system-files")) return jsonResponse({ files: [] });
      if (url.includes("/api/settings/owner")) {
        return jsonResponse({ timezone: "Asia/Shanghai", updatedAt: "2026-05-01T10:00:00.000Z" });
      }
      if (url.includes("/api/sentinel/policies")) return jsonResponse({ policies: [] });
      if (url.includes("/api/memories")) return jsonResponse({ memories: [] });
      if (url.includes("/api/routines")) return jsonResponse({ routines: [] });
      if (url.includes("/api/connectors")) return jsonResponse({ connectors: [], mcpServers: [] });
      if (url.includes("/api/system/overview")) {
        return jsonResponse({
          service: "muse-control",
          version: "0.1.0",
          owner: { id: 1, createdAt: "2026-05-01T00:00:00.000Z" },
          vault: { unlocked: true, algorithm: "aes-256-gcm" },
          sandbox: { status: "not_configured" },
          assistant: {
            status: "connected",
            profile: {
              name: "Muse",
              locale: "zh-CN",
              avatar: { kind: "preset", preset: "phoenix", url: null },
              updatedAt: "2026-05-01T10:00:00.000Z",
            },
          },
        });
      }
      return jsonResponse({});
    });

    render(
      <LocaleProvider>
        <AssistantDrawer open onClose={() => undefined} tabRequest={{ tab: 1, nonce: 1 }} />
      </LocaleProvider>,
    );

    const item = await screen.findByTestId("drawer-approval-item");
    const card = within(item).getByTestId("approval-card");
    fireEvent.click(within(item).getByTestId("approval-compact-expand"));

    const meta = within(card).getByTestId("approval-metadata-rows");
    expect(meta.textContent).toContain("api.bilibili.com");
    expect(meta.textContent).toContain("tool.hooks");
    expect(within(card).getByTestId("approval-source-attribution").textContent).toContain(
      "Event Hook: bilibili 15049360 Watch",
    );
    expect(card.scrollWidth).toBeLessThanOrEqual(card.clientWidth + 2);

    fireEvent.click(within(card).getByTestId("approval-deny-now"));
    await waitFor(() =>
      expect(decisions).toContainEqual({
        id: "ap-hook-browser-1",
        body: { action: "deny" },
      }),
    );
  });

  it("creates and checks an Event Hook inside EventHooksSection in Chromium", async () => {
    await page.viewport(1280, 860);
    window.localStorage.setItem("muse.locale", "zh-CN");
    const hooks: EventHookDto[] = [];

    vi.spyOn(window, "fetch").mockImplementation(async (input, init) => {
      const url = typeof input === "string" ? input : input.toString();
      const method = (init?.method ?? "GET").toUpperCase();
      if (url.endsWith("/api/event-hooks") && method === "GET") {
        return jsonResponse({ hooks });
      }
      if (url.endsWith("/api/event-hooks") && method === "POST") {
        const body = JSON.parse(String(init?.body ?? "{}")) as { name: string; url: string };
        const created = makeHook({ name: body.name, url: body.url });
        hooks.unshift(created);
        return jsonResponse({ hook: created }, 201);
      }
      if (url.includes("/api/event-hooks/hook-browser-1/check") && method === "POST") {
        const seeded = {
          ...hooks[0]!,
          baselineStatus: "seeded" as const,
          seenCount: 5,
          lastStatus: "baseline_seeded" as const,
        };
        hooks[0] = seeded;
        return jsonResponse({
          hook: seeded,
          outcome: "baseline_seeded",
          baselineCount: 5,
          newItems: [],
          runId: null,
          approvalId: null,
          error: null,
        });
      }
      return jsonResponse({});
    });

    render(
      <LocaleProvider>
        <EventHooksSection
          ownerTimezone="Asia/Shanghai"
          threadOptions={[
            {
              id: "main",
              kind: "main",
              title: "Main Chat",
              pinned: false,
              titleManuallySet: false,
              archived: false,
              lastReadAt: null,
              unreadCount: 0,
              createdAt: "2026-05-01T00:00:00.000Z",
              updatedAt: "2026-05-01T00:00:00.000Z",
            },
          ]}
        />
      </LocaleProvider>,
    );

    await screen.findByTestId("event-hooks-empty");
    fireEvent.change(screen.getByTestId("event-hook-name-input"), {
      target: { value: "bilibili 15049360 Watch" },
    });
    fireEvent.change(screen.getByTestId("event-hook-url-input"), {
      target: { value: "https://api.bilibili.com/x/space/wbi/arc/search?mid=15049360" },
    });
    fireEvent.click(screen.getByTestId("event-hook-submit"));

    const card = await screen.findByTestId("event-hook-card");
    expect(within(card).getByTestId("event-hook-baseline").textContent).toContain("待建立基线");

    fireEvent.click(within(card).getByTestId("event-hook-check-now"));
    await waitFor(() =>
      expect(within(card).getByTestId("event-hook-baseline").textContent).toContain("基线已建立"),
    );
  });
});
