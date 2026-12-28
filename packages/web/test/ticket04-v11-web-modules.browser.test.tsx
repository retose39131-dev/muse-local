import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { DocumentEditor } from "../src/components/common/document-editor";
import { NotificationSettingsPanel } from "../src/components/views/notification-settings-panel";
import { MemoryView } from "../src/components/views/memory-view";
import { UsageView } from "../src/components/views/usage-view";
import { computeDocumentStats } from "../src/lib/document-stats";
import { LocaleProvider, useI18n } from "../src/lib/i18n";

const CJK_RE = /[\u3400-\u4dbf\u4e00-\u9fff\uf900-\ufaff]/;

const MARKDOWN = [
  "# Release Plan",
  "",
  "English paragraph for reading stats.",
  "",
  "## 中文小节",
  "",
  "这里记录混合中文与 English words 的统计。",
].join("\n");

function renderDocumentEditor(locale: "en" | "zh-CN", markdown = MARKDOWN) {
  window.localStorage.setItem("muse.locale", locale);
  render(
    <LocaleProvider>
      <DocumentEditor
        documentKey="HEARTBEAT.md"
        revision={0}
        title="HEARTBEAT.md"
        description="Daily heartbeat checklist"
        value={markdown}
        dirty
        saving={false}
        onChange={() => undefined}
        onSave={() => undefined}
        onRevert={() => undefined}
        onDownload={() => undefined}
        onDelete={() => undefined}
        onBack={() => undefined}
      />
    </LocaleProvider>,
  );
}

function LocaleSwitchEditor() {
  const { setLocale } = useI18n();
  return (
    <>
      <button
        type="button"
        data-testid="switch-locale-en"
        onClick={() => setLocale("en")}
      >
        EN
      </button>
      <DocumentEditor
        documentKey="HEARTBEAT.md"
        revision={0}
        title="HEARTBEAT.md"
        value={MARKDOWN}
        dirty
        saving={false}
        onChange={() => undefined}
        onSave={() => undefined}
        onRevert={() => undefined}
        onDownload={() => undefined}
        onDelete={() => undefined}
        onBack={() => undefined}
      />
    </>
  );
}

beforeEach(() => {
  window.localStorage.setItem("muse.locale", "zh-CN");
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  window.localStorage.clear();
});

describe("Ticket 04 v11 DocumentEditor word stats and active outline", () => {
  it("renders word stats and marks the active outline heading with aria-current", async () => {
    const expected = computeDocumentStats(MARKDOWN);
    renderDocumentEditor("zh-CN");

    const stats = await screen.findByTestId("document-word-stats");
    expect(stats.textContent).toContain(`${expected.words} 词`);
    expect(stats.textContent).toContain(`${expected.readingMinutes} 分钟`);

    fireEvent.click(screen.getByTestId("document-toggle-outline"));
    const items = await screen.findAllByTestId("document-outline-item");
    expect(items).toHaveLength(2);
    expect(items[0]?.getAttribute("aria-current")).toBe("location");
    expect(items[1]?.getAttribute("aria-current")).toBeNull();

    fireEvent.click(items[1]!);
    await waitFor(() =>
      expect(screen.queryByTestId("document-outline-popover")).toBeNull(),
    );

    fireEvent.click(screen.getByTestId("document-toggle-outline"));
    const reopened = await screen.findAllByTestId("document-outline-item");
    expect(reopened[0]?.getAttribute("aria-current")).toBeNull();
    expect(reopened[1]?.getAttribute("aria-current")).toBe("location");
  });

  it("renders English word stats and outline chrome with zero CJK leakage", async () => {
    const expected = computeDocumentStats(MARKDOWN);
    render(
      <LocaleProvider>
        <LocaleSwitchEditor />
      </LocaleProvider>,
    );

    expect(screen.getByTestId("document-word-stats").textContent).toContain(
      `${expected.words} 词`,
    );
    fireEvent.click(screen.getByTestId("switch-locale-en"));

    const header = screen.getByTestId("document-editor-header");
    expect(header.textContent ?? "").not.toMatch(CJK_RE);
    const stats = screen.getByTestId("document-word-stats");
    expect(stats.textContent).toContain(`${expected.words} words`);
    expect(stats.textContent).toContain(`${expected.readingMinutes} min`);
    expect(stats.textContent ?? "").not.toMatch(CJK_RE);

    expect(
      screen.getByTestId("document-toggle-outline").getAttribute("aria-label"),
    ).toBe("Document outline");
    fireEvent.click(screen.getByTestId("document-toggle-outline"));
    const popover = await screen.findByTestId("document-outline-popover");
    expect(popover.getAttribute("aria-label")).toBe("Document outline");
    expect(popover.textContent).toContain("Document outline");
  });

  it("preserves selected active outline heading in source mode on tall documents", async () => {
    const filler = Array.from({ length: 30 }, (_, index) => `Line ${index + 1} content.`).join("\n");
    const tallMarkdown = [
      "# Top Section",
      "",
      filler,
      "",
      "## Middle Section",
      "",
      filler,
      "",
      "## Final Section",
      "",
      "Closing notes.",
    ].join("\n");
    renderDocumentEditor("en", tallMarkdown);

    fireEvent.click(screen.getByTestId("document-more-menu"));
    fireEvent.click(await screen.findByTestId("document-menu-source"));
    const source = (await screen.findByTestId("document-source")) as HTMLTextAreaElement;
    expect(source.tagName).toBe("TEXTAREA");

    fireEvent.click(screen.getByTestId("document-toggle-outline"));
    const items = await screen.findAllByTestId("document-outline-item");
    expect(items).toHaveLength(3);
    fireEvent.click(items[1]!);
    fireEvent.scroll(source);

    fireEvent.click(screen.getByTestId("document-toggle-outline"));
    const reopened = await screen.findAllByTestId("document-outline-item");
    expect(reopened[1]?.getAttribute("aria-current")).toBe("location");
    expect(reopened[0]?.getAttribute("aria-current")).toBeNull();
  });
});

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(body === null ? null : JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" },
  });
}

describe("Ticket 04 v11 decomposed NotificationSettingsPanel", () => {
  it("renders Badge/Button/shadcn markup and updates delivery preferences", async () => {
    window.localStorage.setItem("muse.locale", "zh-CN");
    let settings = {
      enabled: true,
      webPushEnabled: true,
      webhookEnabled: true,
      events: {
        approvalCreated: true,
        waitingTakeover: true,
        budgetExceeded: true,
        runCompleted: true,
        routinePaused: true,
      },
      quietHoursEnabled: false,
      quietStart: "23:00",
      quietEnd: "08:00",
      dedupWindowMinutes: 5,
      updatedAt: "2026-03-15T07:00:00.000Z",
    };
    const calls: Array<{ method: string; url: string; body?: string }> = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = String(input);
        const method = init?.method ?? "GET";
        const body = typeof init?.body === "string" ? init.body : undefined;
        calls.push({ method, url, body });
        if (url === "/api/notifications/settings" && method === "PUT") {
          const patch = JSON.parse(body ?? "{}") as Record<string, unknown>;
          settings = { ...settings, ...patch };
          return jsonResponse({ settings, vapidPublicKey: "BOrKey-1234567890" });
        }
        if (url === "/api/notifications/settings") {
          return jsonResponse({ settings, vapidPublicKey: "BOrKey-1234567890" });
        }
        if (url === "/api/notifications/webhooks") {
          return jsonResponse({
            webhooks: [
              {
                id: "wh1",
                name: "Bark phone",
                url: "https://api.day.app/your-key",
                enabled: true,
                template: null,
                headerNames: ["Authorization"],
                createdAt: "2026-03-15T07:00:00.000Z",
                updatedAt: "2026-03-15T07:00:00.000Z",
              },
            ],
          });
        }
        if (url.startsWith("/api/notifications/logs")) {
          return jsonResponse({
            logs: [
              {
                id: 1,
                channel: "web_push",
                event: "approvalCreated",
                target: "browser",
                status: "sent",
                statusCode: 200,
                error: null,
                deepLink: null,
                threadId: null,
                runId: null,
                approvalId: null,
                createdAt: "2026-03-15T07:01:02.000Z",
              },
            ],
          });
        }
        if (url === "/api/heartbeat/settings") {
          return jsonResponse({
            enabled: true,
            intervalMinutes: 30,
            nextCheckAt: null,
            lastCheckedAt: null,
            updatedAt: "2026-03-15T07:00:00.000Z",
          });
        }
        if (url === "/api/settings/owner") {
          return jsonResponse({
            timezone: "Asia/Shanghai",
            updatedAt: "2026-03-15T07:00:00.000Z",
          });
        }
        return jsonResponse({ error: { message: "not found" } }, 404);
      }),
    );
    render(
      <LocaleProvider>
        <NotificationSettingsPanel />
      </LocaleProvider>,
    );

    await screen.findByTestId("notifications-panel");
    const pushStatus = await screen.findByTestId("web-push-status");
    expect(pushStatus.tagName).toBe("SPAN");
    expect(pushStatus.className).toContain("text-caption-");
    expect(
      screen.getByTestId("notification-toggle-webPushEnabled").tagName,
    ).toBe("BUTTON");

    const toggle = screen.getByTestId("notification-toggle-webPushEnabled");
    expect(toggle.getAttribute("data-enabled")).toBe("true");
    expect(toggle.getAttribute("aria-pressed")).toBe("true");
    fireEvent.click(toggle);
    await waitFor(() => {
      const updated = screen.getByTestId("notification-toggle-webPushEnabled");
      expect(updated.getAttribute("data-enabled")).toBe("false");
      expect(updated.getAttribute("aria-pressed")).toBe("false");
    });
    expect(
      calls.some(
        (call) =>
          call.method === "PUT" &&
          call.url === "/api/notifications/settings" &&
          call.body?.includes('"webPushEnabled":false'),
      ),
    ).toBe(true);

    const webhookCard = await screen.findByTestId("webhook-card");
    expect(webhookCard.textContent).toContain("Bark phone");
    expect(webhookCard.textContent).toContain("已启用");
    const log = await screen.findByTestId("notification-log");
    expect(log.textContent).toContain("已发送");
  });

  it("renders decomposed notification chrome in canonical English", async () => {
    window.localStorage.setItem("muse.locale", "en");
    const settings = {
      enabled: true,
      webPushEnabled: true,
      webhookEnabled: true,
      events: {
        approvalCreated: true,
        waitingTakeover: true,
        budgetExceeded: true,
        runCompleted: true,
        routinePaused: true,
      },
      quietHoursEnabled: false,
      quietStart: "23:00",
      quietEnd: "08:00",
      dedupWindowMinutes: 5,
      updatedAt: "2026-03-15T07:00:00.000Z",
    };
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL) => {
        const url = String(input);
        if (url === "/api/notifications/settings") {
          return jsonResponse({ settings, vapidPublicKey: "BOrKey-1234567890" });
        }
        if (url === "/api/notifications/webhooks") {
          return jsonResponse({ webhooks: [] });
        }
        if (url.startsWith("/api/notifications/logs")) {
          return jsonResponse({ logs: [] });
        }
        if (url === "/api/heartbeat/settings") {
          return jsonResponse({
            enabled: true,
            intervalMinutes: 30,
            nextCheckAt: null,
            lastCheckedAt: null,
            updatedAt: "2026-03-15T07:00:00.000Z",
          });
        }
        if (url === "/api/settings/owner") {
          return jsonResponse({
            timezone: "Asia/Shanghai",
            updatedAt: "2026-03-15T07:00:00.000Z",
          });
        }
        return jsonResponse({ error: { message: "not found" } }, 404);
      }),
    );
    render(
      <LocaleProvider>
        <NotificationSettingsPanel />
      </LocaleProvider>,
    );
    await screen.findByTestId("notifications-panel");
    expect(
      screen.getByRole("heading", { name: "Notifications & proactive alerts" }),
    ).toBeTruthy();
    expect(screen.getAllByTestId("web-push-status")[0]?.textContent).toMatch(
      /Subscribed|Not subscribed/,
    );
    expect(
      screen.getByTestId("notification-toggle-webPushEnabled").textContent,
    ).toContain("Web Push");
    expect(
      screen.getByText("No notifications dispatched yet."),
    ).toBeTruthy();
  });

  it("requests Notification permission before fetching VAPID key when enabling Web Push", async () => {
    window.localStorage.setItem("muse.locale", "en");
    const callOrder: string[] = [];
    const requestPermission = vi.fn(async () => {
      callOrder.push("requestPermission");
      return "denied" as NotificationPermission;
    });
    vi.stubGlobal("Notification", { requestPermission });
    vi.stubGlobal("PushManager", function PushManager() {});
    Object.defineProperty(navigator, "serviceWorker", {
      configurable: true,
      value: {
        getRegistration: vi.fn(async () => undefined),
        register: vi.fn(async () => undefined),
        ready: Promise.resolve({}),
      },
    });
    const settings = {
      enabled: true,
      webPushEnabled: true,
      webhookEnabled: true,
      events: {
        approvalCreated: true,
        waitingTakeover: true,
        budgetExceeded: true,
        runCompleted: true,
        routinePaused: true,
      },
      quietHoursEnabled: false,
      quietStart: "23:00",
      quietEnd: "08:00",
      dedupWindowMinutes: 5,
      updatedAt: "2026-03-15T07:00:00.000Z",
    };
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL) => {
        const url = String(input);
        if (url === "/api/notifications/vapid-public-key") {
          callOrder.push("vapidPublicKey");
          return jsonResponse({ vapidPublicKey: "BOrKey-1234567890" });
        }
        if (url === "/api/notifications/settings") {
          return jsonResponse({ settings, vapidPublicKey: "BOrKey-1234567890" });
        }
        if (url === "/api/notifications/webhooks") return jsonResponse({ webhooks: [] });
        if (url.startsWith("/api/notifications/logs")) return jsonResponse({ logs: [] });
        if (url === "/api/heartbeat/settings") {
          return jsonResponse({
            enabled: true,
            intervalMinutes: 30,
            nextCheckAt: null,
            lastCheckedAt: null,
            updatedAt: "2026-03-15T07:00:00.000Z",
          });
        }
        if (url === "/api/settings/owner") {
          return jsonResponse({ timezone: "Asia/Shanghai", updatedAt: "2026-03-15T07:00:00.000Z" });
        }
        return jsonResponse({ error: { message: "not found" } }, 404);
      }),
    );
    render(
      <LocaleProvider>
        <NotificationSettingsPanel />
      </LocaleProvider>,
    );
    const toggle = await screen.findByTestId("web-push-toggle");
    fireEvent.click(toggle);
    await waitFor(() => expect(requestPermission).toHaveBeenCalledTimes(1));
    expect(callOrder).toEqual(["requestPermission"]);
  });
});

describe("Ticket 04 v11 decomposed MemoryView", () => {
  function installMemoryFetch() {
    const memories = [
      {
        id: 1,
        content: "Owner prefers concise answers.",
        category: "preference" as const,
        pinned: true,
        sourceThreadId: null,
        sourceRunId: null,
        hasEmbedding: false,
        createdAt: "2026-03-15T07:00:00.000Z",
        updatedAt: "2026-03-15T07:00:00.000Z",
      },
      {
        id: 2,
        content: "Launch checklist lives in the library.",
        category: "fact" as const,
        pinned: false,
        sourceThreadId: "main",
        sourceRunId: null,
        hasEmbedding: false,
        createdAt: "2026-03-15T07:00:00.000Z",
        updatedAt: "2026-03-15T07:00:00.000Z",
      },
    ];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL) => {
        const url = String(input);
        if (url.startsWith("/api/memories")) {
          return jsonResponse({ memories });
        }
        if (url === "/api/settings/memory") {
          return jsonResponse({
            autoExtract: true,
            embedding: { provider: "openai", model: "text-embedding-3-small", configured: true },
          });
        }
        return jsonResponse({ error: { message: "not found" } }, 404);
      }),
    );
  }

  it("renders Badge summary pills, InputGroup search, EmptyState and import panel", async () => {
    installMemoryFetch();
    render(
      <LocaleProvider>
        <MemoryView />
      </LocaleProvider>,
    );
    const cards = await screen.findAllByTestId("memory-card");
    expect(cards).toHaveLength(2);

    const autoStatus = screen.getByTestId("memory-auto-extract-status");
    expect(autoStatus.tagName).toBe("SPAN");
    expect(autoStatus.className).toContain("text-caption-");
    expect(screen.getByTestId("memory-embedding-status").textContent).toContain(
      "混合检索已启用",
    );
    expect(cards[0]?.textContent).toContain("核心档案");

    const search = screen.getByTestId("memory-search");
    expect(search.parentElement?.className).toContain("relative flex");
    fireEvent.change(search, { target: { value: "zzzz-no-match" } });
    expect(
      await screen.findByText("没有符合筛选条件的记忆。"),
    ).toBeTruthy();
    fireEvent.change(search, { target: { value: "launch" } });
    expect(screen.getAllByTestId("memory-card")).toHaveLength(1);

    fireEvent.click(screen.getByTestId("memory-import-toggle"));
    await screen.findByTestId("memory-import-panel");
    const close = screen.getByLabelText("关闭导入面板");
    expect(close.tagName).toBe("BUTTON");
    fireEvent.click(close);
    await waitFor(() =>
      expect(screen.queryByTestId("memory-import-panel")).toBeNull(),
    );
  });

  it("renders canonical English memory chrome when locale is en", async () => {
    window.localStorage.setItem("muse.locale", "en");
    installMemoryFetch();
    render(
      <LocaleProvider>
        <MemoryView />
      </LocaleProvider>,
    );
    await screen.findAllByTestId("memory-card");
    expect(screen.getByRole("heading", { name: "Memory" })).toBeTruthy();
    expect(screen.getByPlaceholderText("Search memories…")).toBeTruthy();
  });
});

describe("Ticket 04 v11 decomposed UsageView", () => {
  function usageFixture() {
    return {
      budget: {
        maxStepsPerRun: 16,
        maxCostPerRunUsd: 5,
        dailyBudgetUsd: 25,
        monthlyBudgetUsd: 200,
        updatedAt: "2026-03-15T07:00:00.000Z",
      },
      totals: { inputTokens: 1000, outputTokens: 500, costUsd: 1.25, calls: 4 },
      today: {
        date: "2026-03-15",
        inputTokens: 100,
        outputTokens: 50,
        costUsd: 0.25,
        calls: 1,
        limitUsd: 25,
        ratio: 0.01,
        exceeded: false,
      },
      month: {
        month: "2026-03",
        inputTokens: 1000,
        outputTokens: 500,
        costUsd: 12.5,
        calls: 4,
        limitUsd: 200,
        ratio: 0.0625,
        exceeded: false,
      },
      byDay: [
        {
          date: "2026-03-15",
          inputTokens: 100,
          outputTokens: 50,
          costUsd: 0.25,
          calls: 1,
        },
      ],
      byModel: [],
      byRole: [
        {
          role: "reasoning",
          inputTokens: 100,
          outputTokens: 50,
          costUsd: 0.25,
          calls: 1,
        },
      ],
      byThread: [
        {
          threadId: "main",
          threadTitle: "Main Chat",
          inputTokens: 100,
          outputTokens: 50,
          costUsd: 0.25,
          calls: 1,
        },
      ],
      byRoutine: [
        {
          routineId: null,
          inputTokens: 50,
          outputTokens: 25,
          costUsd: 0.1,
          calls: 1,
        },
      ],
    };
  }

  function installUsageFetch() {
    const calls: Array<{ method: string; url: string; body?: string }> = [];
    const overview = usageFixture();
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = String(input);
        const method = init?.method ?? "GET";
        const body = typeof init?.body === "string" ? init.body : undefined;
        calls.push({ method, url, body });
        if (url === "/api/usage/overview") return jsonResponse(overview);
        if (url === "/api/usage/budgets" && method === "PUT") {
          return jsonResponse({ budget: overview.budget });
        }
        return jsonResponse({ error: { message: "not found" } }, 404);
      }),
    );
    return calls;
  }

  it("renders Badge status, FormField budget inputs and EmptyState breakdowns", async () => {
    const calls = installUsageFetch();
    render(
      <LocaleProvider>
        <UsageView />
      </LocaleProvider>,
    );

    const today = await screen.findByTestId("usage-budget-today");
    const status = within(today).getByText("预算内");
    expect(status.tagName).toBe("SPAN");
    expect(status.className).toContain("text-caption-");

    const maxSteps = screen.getByLabelText("单次任务最大步数");
    expect(maxSteps.getAttribute("data-testid")).toBe("budget-max-steps");
    fireEvent.change(maxSteps, { target: { value: "18" } });
    fireEvent.click(screen.getByTestId("budget-save"));
    await waitFor(() =>
      expect(
        calls.some(
          (call) =>
            call.method === "PUT" &&
            call.url === "/api/usage/budgets" &&
            call.body?.includes('"maxStepsPerRun":18'),
        ),
      ).toBe(true),
    );

    expect(
      within(screen.getByTestId("usage-by-model")).getByText(
        "暂无模型调用记录。",
      ),
    ).toBeTruthy();
    expect(screen.getByTestId("usage-by-day-row").getAttribute("data-date")).toBe(
      "2026-03-15",
    );
  });

  it("renders canonical English usage chrome and empty states", async () => {
    window.localStorage.setItem("muse.locale", "en");
    installUsageFetch();
    render(
      <LocaleProvider>
        <UsageView />
      </LocaleProvider>,
    );
    await screen.findByTestId("usage-dashboard");
    expect(
      screen.getByRole("heading", {
        name: "Token usage & budget guardrails",
      }),
    ).toBeTruthy();
    expect(screen.getAllByText("Within budget")).toHaveLength(2);
    expect(
      within(screen.getByTestId("usage-by-model")).getByText(
        "No model calls recorded yet.",
      ),
    ).toBeTruthy();
    expect(
      within(screen.getByTestId("usage-by-routine")).getByText("Unattributed"),
    ).toBeTruthy();
  });
});
