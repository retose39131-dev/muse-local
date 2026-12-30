import { useState, type FormEvent } from "react";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  GOAL_DEFAULT_CHECK_IN_CRON,
  type GoalDto,
  type McpTransportKind,
  type UsageOverviewResponse,
} from "@muse/shared";
import {
  EmailInboxPanel,
  type EmailInboxItem,
} from "../src/components/common/email-inbox-panel";
import {
  McpServerForm,
  type McpServerFormModel,
} from "../src/components/connectors/mcp-server-form";
import { UsageBudgetCard } from "../src/components/settings/usage-budget-card";
import { emptyGoalForm, useGoals } from "../src/hooks/use-goals";
import { draftFromOverview, type UsageBudgetDraft } from "../src/hooks/use-usage";
import { LocaleProvider, setCurrentLocale } from "../src/lib/i18n";

function jsonResponse(body: unknown, status = 200): Response {
  if (status === 204) return new Response(null, { status });
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" },
  });
}

function createDeferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((res) => {
    resolve = res;
  });
  return { promise, resolve };
}

function setTestLocale(locale: "zh-CN" | "en") {
  window.localStorage.setItem("muse.locale", locale);
  setCurrentLocale(locale);
}

function parseTransportKind(value: string): McpTransportKind {
  if (value === "stdio" || value === "sse") return value;
  return "http";
}

function McpFormHarness({
  busy = null,
}: {
  busy?: string | null;
}) {
  const [name, setName] = useState("Notes MCP");
  const [transport, setTransport] = useState<McpTransportKind>("http");
  const [url, setUrl] = useState("https://mcp.example.com/mcp");
  const [headersText, setHeadersText] = useState("");
  const [command, setCommand] = useState("node");
  const [argsText, setArgsText] = useState("server.mjs");
  const [envText, setEnvText] = useState("");
  const [clearHeaders, setClearHeaders] = useState(false);
  const [clearEnv, setClearEnv] = useState(false);

  const form: McpServerFormModel = {
    name,
    onNameChange: setName,
    transport,
    onTransportChange: setTransport,
    url,
    onUrlChange: setUrl,
    headersText,
    onHeadersTextChange: (value) => {
      setHeadersText(value);
      if (value.trim().length > 0) setClearHeaders(false);
    },
    command,
    onCommandChange: setCommand,
    argsText,
    onArgsTextChange: setArgsText,
    envText,
    onEnvTextChange: (value) => {
      setEnvText(value);
      if (value.trim().length > 0) setClearEnv(false);
    },
    editingHeaderNames: ["Authorization"],
    editingEnvNames: ["MCP_SECRET"],
    clearHeaders,
    onClearHeadersChange: setClearHeaders,
    clearEnv,
    onClearEnvChange: setClearEnv,
  };

  return (
    <McpServerForm
      editingId="mcp-1"
      busy={busy}
      form={form}
      onSubmit={(event: FormEvent<HTMLFormElement>) => event.preventDefault()}
      onCancelEdit={() => undefined}
    />
  );
}

function makeUsageOverview(): UsageOverviewResponse {
  return {
    budget: {
      maxStepsPerRun: 25,
      maxCostPerRunUsd: 2,
      dailyBudgetUsd: 10,
      monthlyBudgetUsd: 100,
      updatedAt: "2026-12-30T09:00:00.000Z",
    },
    totals: {
      inputTokens: 1200,
      outputTokens: 300,
      costUsd: 0.45,
      calls: 5,
    },
    today: {
      date: "2026-12-30",
      inputTokens: 600,
      outputTokens: 150,
      costUsd: 0.2,
      calls: 2,
      limitUsd: 10,
      ratio: 0.02,
      exceeded: false,
    },
    month: {
      month: "2026-12",
      inputTokens: 1200,
      outputTokens: 300,
      costUsd: 0.45,
      calls: 5,
      limitUsd: 100,
      ratio: 0.0045,
      exceeded: false,
    },
    byDay: [
      {
        date: "2026-12-30",
        inputTokens: 600,
        outputTokens: 150,
        costUsd: 0.2,
        calls: 2,
      },
    ],
    byModel: [
      {
        provider: "openai",
        model: "gpt-4o",
        inputTokens: 1200,
        outputTokens: 300,
        costUsd: 0.45,
        calls: 5,
      },
    ],
    byRole: [],
    byThread: [
      {
        threadId: "main",
        threadTitle: "Main Chat",
        inputTokens: 1200,
        outputTokens: 300,
        costUsd: 0.45,
        calls: 5,
      },
    ],
    byRoutine: [],
  };
}

function UsageCardHarness({
  initialOverview,
  onSavePromise,
}: {
  initialOverview: UsageOverviewResponse | null;
  onSavePromise?: Promise<void>;
}) {
  const [draft, setDraft] = useState<UsageBudgetDraft | null>(
    initialOverview ? draftFromOverview(initialOverview) : null,
  );
  const [saving, setSaving] = useState(false);

  return (
    <UsageBudgetCard
      overview={initialOverview}
      draft={draft}
      loading={false}
      saving={saving}
      notice={
        initialOverview
          ? null
          : { kind: "error", text: "Unable to load usage overview." }
      }
      onDraftChange={setDraft}
      onSaveBudgets={async (event) => {
        event.preventDefault();
        setSaving(true);
        if (onSavePromise) {
          await onSavePromise;
        }
        setSaving(false);
      }}
    />
  );
}

function makeGoal(id: string, overrides: Partial<GoalDto> = {}): GoalDto {
  return {
    id,
    title: `Goal ${id}`,
    description: null,
    kind: "goal",
    category: "productivity",
    status: "active",
    checkInCron: null,
    routineId: null,
    progress: 0,
    lastCheckInAt: null,
    createdAt: "2026-12-30T00:00:00.000Z",
    updatedAt: "2026-12-30T00:00:00.000Z",
    ...overrides,
  };
}

function GoalsHarness() {
  const goals = useGoals();
  return (
    <div>
      <span data-testid="goals-loading">{goals.loading ? "yes" : "no"}</span>
      <span data-testid="goals-notice">{goals.notice?.text ?? ""}</span>
      <span data-testid="goals-tracking-count">{goals.tracking.length}</span>
      <span data-testid="goals-long-count">{goals.longGoals.length}</span>
      <button
        type="button"
        data-testid="goals-create-with-routine"
        onClick={() =>
          void goals.submitGoal({
            ...emptyGoalForm("tracking", "health"),
            title: "Morning walk",
            createRoutine: true,
          })
        }
      >
        Create
      </button>
      {goals.goals.map((goal) => (
        <div key={goal.id} data-testid={`goal-row-${goal.id}`}>
          <span data-testid={`goal-status-${goal.id}`}>{goal.status}</span>
          <button
            type="button"
            data-testid={`goal-toggle-status-${goal.id}`}
            onClick={() => void goals.toggleStatus(goal)}
          >
            Complete
          </button>
          <button
            type="button"
            data-testid={`goal-toggle-pause-${goal.id}`}
            onClick={() => void goals.togglePause(goal)}
          >
            Pause
          </button>
          <button
            type="button"
            data-testid={`goal-link-routine-${goal.id}`}
            onClick={() => void goals.linkRoutine(goal)}
          >
            Link
          </button>
          <button
            type="button"
            data-testid={`goal-delete-${goal.id}`}
            onClick={() => void goals.handleDelete(goal)}
          >
            Delete
          </button>
        </div>
      ))}
    </div>
  );
}

class NoopWebSocket {
  onopen: ((ev: Event) => void) | null = null;
  onmessage: ((ev: MessageEvent) => void) | null = null;
  onerror: ((ev: Event) => void) | null = null;
  onclose: ((ev: CloseEvent) => void) | null = null;
  close = vi.fn();
  constructor(_url: string) {}
}

afterEach(() => {
  cleanup();
  window.localStorage.clear();
  setCurrentLocale("zh-CN");
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("Ticket 04 v25 browser: decomposed Web modules", () => {
  it("renders EmailInboxPanel loading/refresh a11y, focus-visible items, and EmailInboxDetail states in Chromium", () => {
    const email: EmailInboxItem = {
      id: "mail-1",
      sender: "Sentinel <sentinel@muse.local>",
      subject: "Security summary",
      preview: "All clear",
      body: "Detailed email body",
      time: "10:00",
      to: "owner@muse.local",
      redacted: true,
      redactionNotice: "Sensitive token removed",
    };
    const onDiscuss = vi.fn();
    const onDraftReply = vi.fn();
    const onRefresh = vi.fn();

    const { rerender } = render(
      <EmailInboxPanel
        title="Inbox"
        settingsLabel="Settings"
        refreshLabel="Refresh"
        loading={true}
        refreshing={true}
        onRefresh={onRefresh}
      />,
    );

    const loading = screen.getByTestId("email-inbox-loading");
    expect(loading.getAttribute("role")).toBe("status");
    expect(loading.getAttribute("aria-busy")).toBe("true");
    expect(screen.getByTestId("drawer-email-refresh").getAttribute("aria-busy")).toBe("true");

    rerender(
      <EmailInboxPanel
        title="Inbox"
        settingsLabel="Settings"
        refreshLabel="Refresh"
        loading={false}
        refreshing={false}
        items={[email]}
        detailLoading={true}
        detailError="Partial fetch error"
        onRefresh={onRefresh}
        onDiscuss={onDiscuss}
        onDraftReply={onDraftReply}
      />,
    );

    const item = screen.getByTestId("email-inbox-item");
    expect(item.className).toContain("focus-visible:ring-2");
    fireEvent.click(item);

    const detailLoading = screen.getByTestId("email-detail-loading");
    expect(detailLoading.getAttribute("role")).toBe("status");
    expect(detailLoading.getAttribute("aria-busy")).toBe("true");
    expect(screen.getByTestId("email-detail-redacted-notice").textContent).toBe(
      "Sensitive token removed",
    );
    expect(screen.getByTestId("email-detail-error").textContent).toContain(
      "Partial fetch error",
    );

    fireEvent.click(screen.getByTestId("email-detail-discuss"));
    fireEvent.click(screen.getByTestId("email-detail-draft-reply"));
    expect(onDiscuss).toHaveBeenCalledWith(email);
    expect(onDraftReply).toHaveBeenCalledWith(email);

    fireEvent.click(screen.getByTestId("email-detail-back"));
    expect(screen.queryByTestId("email-inbox-detail")).toBeNull();
    expect(screen.getByTestId("email-inbox-item")).toBeTruthy();
  });

  it("switches MCP http and stdio fields, toggles clear checkboxes, and shows submit busy spinner in Chromium", async () => {
    setTestLocale("en");
    const { rerender } = render(
      <LocaleProvider>
        <McpFormHarness />
      </LocaleProvider>,
    );

    const form = screen.getByTestId("mcp-server-form");
    expect(form.querySelector("svg")?.getAttribute("aria-hidden")).toBe("true");
    expect(screen.getByTestId("mcp-submit").className).not.toContain("rounded-lg");

    const clearHeaders = screen.getByTestId("mcp-clear-headers");
    fireEvent.click(clearHeaders);
    await waitFor(() =>
      expect(clearHeaders.getAttribute("aria-checked")).toBe("true"),
    );
    fireEvent.change(screen.getByTestId("mcp-headers-input"), {
      target: { value: "Authorization: Bearer fresh" },
    });
    await waitFor(() => {
      expect(clearHeaders.getAttribute("aria-checked")).toBe("false");
      expect(clearHeaders.hasAttribute("disabled")).toBe(true);
    });

    const select = screen.getByTestId("mcp-transport-select");
    fireEvent.change(select, { target: { value: parseTransportKind("stdio") } });
    const clearEnv = await screen.findByTestId("mcp-clear-env");
    fireEvent.click(clearEnv);
    await waitFor(() =>
      expect(clearEnv.getAttribute("aria-checked")).toBe("true"),
    );
    fireEvent.change(screen.getByTestId("mcp-env-input"), {
      target: { value: "MCP_SECRET=next" },
    });
    await waitFor(() => {
      expect(clearEnv.getAttribute("aria-checked")).toBe("false");
      expect(clearEnv.hasAttribute("disabled")).toBe(true);
    });

    rerender(
      <LocaleProvider>
        <McpFormHarness busy="update" />
      </LocaleProvider>,
    );
    const submit = screen.getByTestId("mcp-submit");
    expect(submit.getAttribute("aria-busy")).toBe("true");
    expect(submit.querySelector(".animate-spin")).toBeTruthy();
  });

  it("renders UsageBreakdownList rows, submits UsageBudgetForm with busy spinner, and keeps usage-notice visible on unavailable state", async () => {
    setTestLocale("en");
    const pendingSave = createDeferred<void>();
    const { rerender } = render(
      <LocaleProvider>
        <UsageCardHarness
          initialOverview={makeUsageOverview()}
          onSavePromise={pendingSave.promise}
        />
      </LocaleProvider>,
    );

    expect(screen.getByTestId("usage-by-day-row")).toBeTruthy();
    expect(screen.getByTestId("usage-by-model-row")).toBeTruthy();
    expect(screen.getByTestId("usage-by-thread-row").textContent).toContain("Main Chat");

    fireEvent.change(screen.getByTestId("budget-max-steps"), {
      target: { value: "50" },
    });
    fireEvent.submit(screen.getByTestId("usage-budget-form"));

    const saveBtn = screen.getByTestId("budget-save");
    await waitFor(() => {
      expect(saveBtn.getAttribute("aria-busy")).toBe("true");
      expect(saveBtn.querySelector(".animate-spin")).toBeTruthy();
    });
    await act(async () => {
      pendingSave.resolve();
      await Promise.resolve();
    });
    await waitFor(() =>
      expect(saveBtn.getAttribute("aria-busy")).toBe("false"),
    );

    rerender(
      <LocaleProvider>
        <UsageCardHarness initialOverview={null} />
      </LocaleProvider>,
    );
    expect(screen.getByTestId("usage-budget-unavailable")).toBeTruthy();
    expect(screen.getByTestId("usage-notice").textContent).toBe(
      "Unable to load usage overview.",
    );
  });

  it("executes useGoals create, toggleStatus, togglePause, linkRoutine, delete, and archived filtering in Chromium", async () => {
    setTestLocale("en");
    vi.stubGlobal("WebSocket", NoopWebSocket);
    let stored: GoalDto[] = [
      makeGoal("g-1", { status: "paused" }),
      makeGoal("g-arch", { status: "archived" }),
    ];
    const postBodies: string[] = [];

    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = String(input);
        const method = (init?.method ?? "GET").toUpperCase();
        if (url === "/api/goals" && method === "GET") {
          return jsonResponse({ goals: stored });
        }
        if (url === "/api/routines" && method === "GET") {
          return jsonResponse({ routines: [] });
        }
        if (url === "/api/goals" && method === "POST") {
          if (typeof init?.body === "string") postBodies.push(init.body);
          const created = makeGoal("g-track", {
            title: "Morning walk",
            kind: "tracking",
            category: "health",
            checkInCron: GOAL_DEFAULT_CHECK_IN_CRON,
          });
          stored = [...stored, created];
          return jsonResponse({ goal: created }, 201);
        }
        if (url === "/api/goals/g-1" && method === "PATCH") {
          const body = typeof init?.body === "string" ? init.body : "{}";
          const nextStatus = body.includes('"completed"')
            ? "completed"
            : body.includes('"paused"')
              ? "paused"
              : "active";
          const updated = makeGoal("g-1", {
            status: nextStatus,
            routineId: body.includes("checkInCron") ? "rtn-1" : null,
          });
          stored = stored.map((g) => (g.id === "g-1" ? updated : g));
          return jsonResponse({ goal: updated });
        }
        if (url === "/api/goals/g-1" && method === "DELETE") {
          stored = stored.filter((g) => g.id !== "g-1");
          return jsonResponse(null, 204);
        }
        return jsonResponse({ error: { message: "Unexpected" } }, 500);
      }),
    );

    render(
      <LocaleProvider>
        <GoalsHarness />
      </LocaleProvider>,
    );

    await waitFor(() =>
      expect(screen.getByTestId("goals-loading").textContent).toBe("no"),
    );
    expect(screen.getByTestId("goals-tracking-count").textContent).toBe("0");
    expect(screen.getByTestId("goals-long-count").textContent).toBe("1");

    fireEvent.click(screen.getByTestId("goals-create-with-routine"));
    await waitFor(() =>
      expect(screen.getByTestId("goals-tracking-count").textContent).toBe("1"),
    );
    expect(postBodies[0]).toContain(GOAL_DEFAULT_CHECK_IN_CRON);

    fireEvent.click(screen.getByTestId("goal-link-routine-g-1"));
    await waitFor(() =>
      expect(screen.getByTestId("goals-notice").textContent).toBe(
        "Tracking Routine created and linked.",
      ),
    );
    expect(screen.getByTestId("goal-status-g-1").textContent).toBe("active");

    fireEvent.click(screen.getByTestId("goal-toggle-status-g-1"));
    await waitFor(() =>
      expect(screen.getByTestId("goal-status-g-1").textContent).toBe("completed"),
    );

    fireEvent.click(screen.getByTestId("goal-toggle-pause-g-1"));
    await waitFor(() =>
      expect(screen.getByTestId("goal-status-g-1").textContent).toBe("paused"),
    );

    fireEvent.click(screen.getByTestId("goal-delete-g-1"));
    await waitFor(() =>
      expect(screen.queryByTestId("goal-row-g-1")).toBeNull(),
    );
    expect(screen.getByTestId("goals-notice").textContent).toBe("Goal deleted.");
  });
});
