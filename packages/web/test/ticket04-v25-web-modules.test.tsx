import { act, fireEvent, render, renderHook, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  EmailInboxDetail as DirectEmailInboxDetail,
  type EmailInboxDetailProps,
} from "../src/components/common/email-inbox-detail";
import {
  EmailInboxDetail,
  EmailInboxPanel,
  type EmailInboxItem,
} from "../src/components/common/email-inbox-panel";
import {
  McpServerForm,
  McpTransportFields,
  type McpServerFormModel,
} from "../src/components/connectors/mcp-server-form";
import {
  McpTransportFields as DirectMcpTransportFields,
  type McpTransportFieldsProps,
} from "../src/components/connectors/mcp-transport-fields";
import {
  GOAL_CATEGORIES,
  GOAL_DEFAULT_CHECK_IN_CRON,
  type GoalDto,
  type UsageOverviewResponse,
} from "@muse/shared";
import {
  buildGoalMutationBody,
  emptyGoalForm as directEmptyGoalForm,
  partitionActiveGoals,
} from "../src/lib/goal-form-utils";
import {
  emptyGoalForm,
  useGoals,
  type GoalFormState,
} from "../src/hooks/use-goals";
import { LocaleProvider, setCurrentLocale } from "../src/lib/i18n";
import {
  UsageBreakdownList as DirectUsageBreakdownList,
  type UsageBreakdownListProps,
} from "../src/components/settings/usage-breakdown-list";
import {
  UsageBudgetForm as DirectUsageBudgetForm,
  BUDGET_FIELDS,
  type UsageBudgetFormProps,
} from "../src/components/settings/usage-budget-form";
import {
  UsageBreakdownList,
  UsageBudgetCard,
  UsageBudgetForm,
} from "../src/components/settings/usage-budget-card";
import { draftFromOverview } from "../src/hooks/use-usage";

function makeEmail(overrides: Partial<EmailInboxItem> = {}): EmailInboxItem {
  return {
    id: "msg-1",
    sender: "Alice <alice@example.com>",
    subject: "Weekly update",
    preview: "Short preview line",
    body: "Full email body content",
    time: "09:15",
    to: "owner@example.com",
    cc: "team@example.com",
    ...overrides,
  };
}

afterEach(() => {
  setCurrentLocale("zh-CN");
  window.localStorage.clear();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("Ticket 04 v25 Slice 1: EmailInboxPanel & EmailInboxDetail", () => {
  it("re-exports EmailInboxDetail identically from email-inbox-panel.tsx", () => {
    expect(EmailInboxDetail).toBe(DirectEmailInboxDetail);
    const propsCheck: EmailInboxDetailProps | null = null;
    expect(propsCheck).toBeNull();
  });

  it("renders accessible loading skeleton, refresh aria-busy, and focus-visible item styles", () => {
    const onRefresh = vi.fn();
    const { rerender } = render(
      <EmailInboxPanel
        title="Inbox"
        settingsLabel="Settings"
        refreshLabel="Refresh inbox"
        loading={true}
        refreshing={true}
        onRefresh={onRefresh}
      />,
    );

    const loading = screen.getByTestId("email-inbox-loading");
    expect(loading.getAttribute("role")).toBe("status");
    expect(loading.getAttribute("aria-busy")).toBe("true");
    expect(loading.querySelectorAll(".animate-pulse-soft").length).toBeGreaterThanOrEqual(4);

    const refreshBtn = screen.getByTestId("drawer-email-refresh");
    expect(refreshBtn.getAttribute("aria-busy")).toBe("true");
    expect(refreshBtn.hasAttribute("disabled")).toBe(true);

    rerender(
      <EmailInboxPanel
        title="Inbox"
        settingsLabel="Settings"
        refreshLabel="Refresh inbox"
        loading={false}
        refreshing={false}
        items={[makeEmail()]}
        onRefresh={onRefresh}
      />,
    );

    expect(screen.queryByTestId("email-inbox-loading")).toBeNull();
    expect(screen.getByTestId("drawer-email-refresh").getAttribute("aria-busy")).toBe("false");
    const itemBtn = screen.getByTestId("email-inbox-item");
    expect(itemBtn.className).toContain("focus-visible:outline-none");
    expect(itemBtn.className).toContain("focus-visible:ring-2");
    expect(itemBtn.className).toContain(
      "focus-visible:ring-[color-mix(in_srgb,var(--accent)_55%,transparent)]",
    );
  });

  it("handles disconnected, empty, and uncontrolled select-detail-back flows", () => {
    const onConnect = vi.fn();
    const onSelectItem = vi.fn();
    const onBack = vi.fn();
    const item = makeEmail();
    const { rerender } = render(
      <EmailInboxPanel
        title="Inbox"
        settingsLabel="Settings"
        connected={false}
        emptyTitle="Gmail not connected"
        emptyDescription="Connect Gmail first."
        connectLabel="Connect Gmail"
        onConnect={onConnect}
      />,
    );

    expect(screen.getByTestId("email-inbox-disconnected")).toBeTruthy();
    fireEvent.click(screen.getByTestId("email-inbox-connect"));
    expect(onConnect).toHaveBeenCalledTimes(1);

    rerender(
      <EmailInboxPanel
        title="Inbox"
        settingsLabel="Settings"
        connected={true}
        items={[]}
        emptyTitle="No messages yet"
      />,
    );
    expect(screen.getByTestId("email-inbox-empty")).toBeTruthy();

    rerender(
      <EmailInboxPanel
        title="Inbox"
        settingsLabel="Settings"
        connected={true}
        items={[item]}
        backLabel="Back to inbox"
        onSelectItem={onSelectItem}
        onBack={onBack}
      />,
    );

    fireEvent.click(screen.getByTestId("email-inbox-item"));
    expect(onSelectItem).toHaveBeenCalledWith(item);
    expect(screen.getByTestId("email-inbox-detail")).toBeTruthy();
    expect(screen.getByTestId("email-detail-subject").textContent).toBe("Weekly update");

    fireEvent.click(screen.getByTestId("email-detail-back"));
    expect(onBack).toHaveBeenCalledTimes(1);
    expect(screen.queryByTestId("email-inbox-detail")).toBeNull();
    expect(screen.getByTestId("email-inbox-item")).toBeTruthy();
  });

  it("renders EmailInboxDetail fields, redaction notices, loading/error states, and actions", () => {
    const onBack = vi.fn();
    const onDiscuss = vi.fn();
    const onDraftReply = vi.fn();
    const redactedItem = makeEmail({
      body: undefined,
      redacted: true,
      redactionNotice: "Custom Sentinel notice",
    });

    const { rerender } = render(
      <EmailInboxDetail
        item={redactedItem}
        detailLoading={true}
        detailError="Request timed out"
        detailLoadingLabel="Loading email body…"
        detailErrorLabel="Unable to load full email."
        redactedNoticeFallbackLabel="Fallback redaction notice"
        recipientsLabel="Recipients"
        ccLabel="Cc"
        backLabel="Back"
        discussLabel="Discuss with Muse"
        draftReplyLabel="Draft reply"
        onBack={onBack}
        onDiscuss={onDiscuss}
        onDraftReply={onDraftReply}
      />,
    );

    expect(screen.getByTestId("email-detail-sender").textContent).toBe(
      "Alice <alice@example.com>",
    );
    expect(screen.getByTestId("email-detail-time").textContent).toBe("09:15");
    expect(screen.getByTestId("email-detail-subject").textContent).toBe("Weekly update");
    expect(screen.getByTestId("email-detail-to").textContent).toBe(
      "Recipients: owner@example.com · Cc: team@example.com",
    );
    expect(screen.getByTestId("email-detail-redacted-notice").textContent).toBe(
      "Custom Sentinel notice",
    );
    expect(screen.getByTestId("email-detail-error").textContent).toContain(
      "Unable to load full email.",
    );
    expect(screen.getByTestId("email-detail-error").textContent).toContain(
      "Request timed out",
    );
    const detailLoading = screen.getByTestId("email-detail-loading");
    expect(detailLoading.getAttribute("role")).toBe("status");
    expect(detailLoading.getAttribute("aria-busy")).toBe("true");
    expect(detailLoading.querySelector(".animate-spin")).toBeTruthy();
    expect(screen.getByTestId("email-detail-body").textContent).toBe("Short preview line");

    fireEvent.click(screen.getByTestId("email-detail-back"));
    fireEvent.click(screen.getByTestId("email-detail-discuss"));
    fireEvent.click(screen.getByTestId("email-detail-draft-reply"));
    expect(onBack).toHaveBeenCalledTimes(1);
    expect(onDiscuss).toHaveBeenCalledWith(redactedItem);
    expect(onDraftReply).toHaveBeenCalledWith(redactedItem);

    rerender(
      <EmailInboxDetail
        item={makeEmail({ redactionNotice: null, redacted: true })}
        detailLoading={false}
        detailLoadingLabel="Loading email body…"
        detailErrorLabel="Unable to load full email."
        redactedNoticeFallbackLabel="Fallback redaction notice"
        recipientsLabel="Recipients"
        ccLabel="Cc"
        backLabel="Back"
        discussLabel="Discuss with Muse"
        draftReplyLabel="Draft reply"
        onBack={onBack}
        onDiscuss={onDiscuss}
        onDraftReply={onDraftReply}
      />,
    );

    expect(screen.getByTestId("email-detail-redacted-notice").textContent).toBe(
      "Fallback redaction notice",
    );
    expect(screen.queryByTestId("email-detail-loading")).toBeNull();
    expect(screen.getByTestId("email-detail-body").textContent).toBe("Full email body content");
  });
});

function makeMcpFormModel(
  overrides: Partial<McpServerFormModel> = {},
): McpServerFormModel {
  return {
    name: "Remote Notes",
    onNameChange: vi.fn(),
    transport: "http",
    onTransportChange: vi.fn(),
    url: "https://mcp.example.com/mcp",
    onUrlChange: vi.fn(),
    headersText: "",
    onHeadersTextChange: vi.fn(),
    command: "node",
    onCommandChange: vi.fn(),
    argsText: "",
    onArgsTextChange: vi.fn(),
    envText: "",
    onEnvTextChange: vi.fn(),
    editingHeaderNames: [],
    editingEnvNames: [],
    clearHeaders: false,
    onClearHeadersChange: vi.fn(),
    clearEnv: false,
    onClearEnvChange: vi.fn(),
    ...overrides,
  };
}

describe("Ticket 04 v25 Slice 2: McpServerForm & McpTransportFields", () => {
  it("re-exports McpTransportFields identically from mcp-server-form.tsx", () => {
    expect(McpTransportFields).toBe(DirectMcpTransportFields);
    const propsCheck: McpTransportFieldsProps | null = null;
    expect(propsCheck).toBeNull();
  });

  it("renders HTTP vs stdio fields and saved Vault secret clear checkboxes cleanly", () => {
    window.localStorage.setItem("muse.locale", "en");
    setCurrentLocale("en");
    const onClearHeadersChange = vi.fn();
    const onClearEnvChange = vi.fn();

    const { rerender } = render(
      <LocaleProvider>
        <McpTransportFields
          editingId="mcp-1"
          busy={null}
          form={makeMcpFormModel({
            transport: "http",
            editingHeaderNames: ["Authorization", "X-Api-Key"],
            onClearHeadersChange,
          })}
        />
      </LocaleProvider>,
    );

    expect(screen.getByTestId("mcp-url-input")).toBeTruthy();
    expect(screen.getByTestId("mcp-headers-input")).toBeTruthy();
    expect(screen.queryByTestId("mcp-command-input")).toBeNull();
    expect(
      screen.getByText("Saved Vault headers: Authorization, X-Api-Key — leave blank to keep them."),
    ).toBeTruthy();
    const clearHeaders = screen.getByTestId("mcp-clear-headers");
    expect(clearHeaders.hasAttribute("disabled")).toBe(false);
    fireEvent.click(clearHeaders);
    expect(onClearHeadersChange).toHaveBeenCalledWith(true);

    rerender(
      <LocaleProvider>
        <McpTransportFields
          editingId="mcp-1"
          busy={null}
          form={makeMcpFormModel({
            transport: "http",
            headersText: "Authorization: Bearer next",
            editingHeaderNames: ["Authorization"],
          })}
        />
      </LocaleProvider>,
    );
    expect(screen.getByTestId("mcp-clear-headers").hasAttribute("disabled")).toBe(true);

    rerender(
      <LocaleProvider>
        <McpTransportFields
          editingId="mcp-2"
          busy={null}
          form={makeMcpFormModel({
            transport: "stdio",
            editingEnvNames: ["MCP_TOKEN"],
            onClearEnvChange,
          })}
        />
      </LocaleProvider>,
    );
    expect(screen.getByTestId("mcp-command-input")).toBeTruthy();
    expect(screen.getByTestId("mcp-args-input")).toBeTruthy();
    expect(screen.getByTestId("mcp-env-input")).toBeTruthy();
    expect(screen.queryByTestId("mcp-url-input")).toBeNull();
    expect(
      screen.getByText("Saved Vault environment secrets: MCP_TOKEN — leave blank to keep them."),
    ).toBeTruthy();
    const clearEnv = screen.getByTestId("mcp-clear-env");
    expect(clearEnv.hasAttribute("disabled")).toBe(false);
    fireEvent.click(clearEnv);
    expect(onClearEnvChange).toHaveBeenCalledWith(true);

    rerender(
      <LocaleProvider>
        <McpTransportFields
          editingId="mcp-2"
          busy="update"
          form={makeMcpFormModel({
            transport: "stdio",
            editingEnvNames: ["MCP_TOKEN"],
          })}
        />
      </LocaleProvider>,
    );
    expect(screen.getByTestId("mcp-clear-env").hasAttribute("disabled")).toBe(true);
  });

  it("keeps glass Card, marks Plus aria-hidden, sets submit aria-busy, and drops h-8 rounded-lg button overrides", () => {
    window.localStorage.setItem("muse.locale", "en");
    setCurrentLocale("en");
    const onSubmit = vi.fn((event: React.FormEvent<HTMLFormElement>) => {
      event.preventDefault();
    });
    const onCancelEdit = vi.fn();
    const { rerender } = render(
      <LocaleProvider>
        <McpServerForm
          editingId="mcp-1"
          busy="update"
          form={makeMcpFormModel()}
          onSubmit={onSubmit}
          onCancelEdit={onCancelEdit}
        />
      </LocaleProvider>,
    );

    const form = screen.getByTestId("mcp-server-form");
    expect(form.className).toContain("rounded-2xl");
    expect(form.getAttribute("aria-busy")).toBe("true");
    expect(form.querySelector("svg")?.getAttribute("aria-hidden")).toBe("true");

    const submit = screen.getByTestId("mcp-submit");
    const cancel = screen.getByTestId("mcp-edit-cancel");
    expect(submit.getAttribute("aria-busy")).toBe("true");
    expect(submit.className).not.toContain("rounded-lg");
    expect(cancel.className).not.toContain("rounded-lg");
    expect(submit.querySelector(".animate-spin")).toBeTruthy();

    rerender(
      <LocaleProvider>
        <McpServerForm
          editingId="mcp-1"
          busy={null}
          form={makeMcpFormModel()}
          onSubmit={onSubmit}
          onCancelEdit={onCancelEdit}
        />
      </LocaleProvider>,
    );

    expect(screen.getByTestId("mcp-submit").getAttribute("aria-busy")).toBe("false");
    fireEvent.click(screen.getByTestId("mcp-edit-cancel"));
    expect(onCancelEdit).toHaveBeenCalledTimes(1);
    fireEvent.submit(screen.getByTestId("mcp-server-form"));
    expect(onSubmit).toHaveBeenCalledTimes(1);
  });
});

function makeUsageOverview(
  overrides: Partial<UsageOverviewResponse> = {},
): UsageOverviewResponse {
  return {
    budget: {
      maxStepsPerRun: 20,
      maxCostPerRunUsd: 1,
      dailyBudgetUsd: 5,
      monthlyBudgetUsd: 50,
      updatedAt: "2026-12-30T00:00:00.000Z",
    },
    totals: { inputTokens: 1000, outputTokens: 500, costUsd: 0.25, calls: 6 },
    today: {
      date: "2026-12-30",
      inputTokens: 500,
      outputTokens: 200,
      costUsd: 0.1,
      calls: 3,
      limitUsd: 5,
      ratio: 0.02,
      exceeded: false,
    },
    month: {
      month: "2026-12",
      inputTokens: 1000,
      outputTokens: 500,
      costUsd: 0.25,
      calls: 6,
      limitUsd: 50,
      ratio: 0.005,
      exceeded: false,
    },
    byDay: [
      { date: "2026-12-30", inputTokens: 100, outputTokens: 50, costUsd: 0.01, calls: 1 },
      { date: "2026-12-29", inputTokens: 100, outputTokens: 50, costUsd: 0.02, calls: 1 },
      { date: "2026-12-28", inputTokens: 100, outputTokens: 50, costUsd: 0.03, calls: 1 },
      { date: "2026-12-27", inputTokens: 100, outputTokens: 50, costUsd: 0.04, calls: 1 },
    ],
    byModel: [
      { provider: "openai", model: "gpt-4o", inputTokens: 100, outputTokens: 50, costUsd: 0.01, calls: 1 },
      { provider: "openai", model: "gpt-4o-mini", inputTokens: 100, outputTokens: 50, costUsd: 0.02, calls: 1 },
      { provider: "anthropic", model: "claude-sonnet", inputTokens: 100, outputTokens: 50, costUsd: 0.03, calls: 1 },
      { provider: "google", model: "gemini-pro", inputTokens: 100, outputTokens: 50, costUsd: 0.04, calls: 1 },
    ],
    byRole: [],
    byThread: [
      { threadId: "main", threadTitle: "Ignored", inputTokens: 100, outputTokens: 50, costUsd: 0.01, calls: 1 },
      { threadId: "side-1", threadTitle: "Research", inputTokens: 100, outputTokens: 50, costUsd: 0.02, calls: 1 },
      { threadId: null, threadTitle: null, inputTokens: 100, outputTokens: 50, costUsd: 0.03, calls: 1 },
      { threadId: "side-2", threadTitle: "Overflow", inputTokens: 100, outputTokens: 50, costUsd: 0.04, calls: 1 },
    ],
    byRoutine: [],
    ...overrides,
  };
}

describe("Ticket 04 v25 Slice 3: UsageBudgetCard, UsageBreakdownList & UsageBudgetForm", () => {
  it("re-exports UsageBreakdownList and UsageBudgetForm identically from usage-budget-card.tsx", () => {
    expect(UsageBreakdownList).toBe(DirectUsageBreakdownList);
    expect(UsageBudgetForm).toBe(DirectUsageBudgetForm);
    const breakdownPropsCheck: UsageBreakdownListProps | null = null;
    const formPropsCheck: UsageBudgetFormProps | null = null;
    expect(breakdownPropsCheck).toBeNull();
    expect(formPropsCheck).toBeNull();
    expect(BUDGET_FIELDS).toHaveLength(4);
  });

  it("caps breakdown rows at 3 per section, formats Main Chat/Unattributed, and shows empty state", () => {
    window.localStorage.setItem("muse.locale", "en");
    setCurrentLocale("en");
    const overview = makeUsageOverview();
    const { rerender } = render(
      <LocaleProvider>
        <UsageBreakdownList
          byDay={overview.byDay}
          byModel={overview.byModel}
          byThread={overview.byThread}
        />
      </LocaleProvider>,
    );

    expect(screen.getAllByTestId("usage-by-day-row")).toHaveLength(3);
    expect(screen.getAllByTestId("usage-by-model-row")).toHaveLength(3);
    const threadRows = screen.getAllByTestId("usage-by-thread-row");
    expect(threadRows).toHaveLength(3);
    expect(threadRows[0]?.textContent).toContain("Main Chat");
    expect(threadRows[1]?.textContent).toContain("Research");
    expect(threadRows[2]?.textContent).toContain("Unattributed");

    window.localStorage.setItem("muse.locale", "zh-CN");
    setCurrentLocale("zh-CN");
    rerender(
      <LocaleProvider key="zh-breakdown">
        <UsageBreakdownList byDay={[]} byModel={[]} byThread={overview.byThread} />
      </LocaleProvider>,
    );
    expect(screen.queryAllByTestId("usage-by-day-row")).toHaveLength(0);
    expect(screen.getAllByTestId("usage-by-thread-row")[0]?.textContent).toContain("主聊天");
    expect(screen.getByText("暂无用量记录。")).toBeTruthy();
  });

  it("renders UsageBudgetForm fields, updates draft, handles submit, and toggles busy spinner", () => {
    window.localStorage.setItem("muse.locale", "en");
    setCurrentLocale("en");
    const draft = draftFromOverview(makeUsageOverview());
    const onDraftChange = vi.fn();
    const onSaveBudgets = vi.fn((event: React.FormEvent<HTMLFormElement>) => {
      event.preventDefault();
    });

    const { rerender } = render(
      <LocaleProvider>
        <UsageBudgetForm
          draft={draft}
          saving={false}
          onDraftChange={onDraftChange}
          onSaveBudgets={onSaveBudgets}
        />
      </LocaleProvider>,
    );

    fireEvent.change(screen.getByTestId("budget-max-steps"), {
      target: { value: "40" },
    });
    expect(onDraftChange).toHaveBeenCalledWith({
      ...draft,
      maxStepsPerRun: "40",
    });

    const saveBtn = screen.getByTestId("budget-save");
    expect(saveBtn.getAttribute("aria-busy")).toBe("false");
    expect(saveBtn.querySelector(".animate-spin")).toBeNull();
    expect(saveBtn.querySelector("svg")?.getAttribute("aria-hidden")).toBe("true");
    fireEvent.submit(screen.getByTestId("usage-budget-form"));
    expect(onSaveBudgets).toHaveBeenCalledTimes(1);

    rerender(
      <LocaleProvider>
        <UsageBudgetForm
          draft={draft}
          saving={true}
          onDraftChange={onDraftChange}
          onSaveBudgets={onSaveBudgets}
        />
      </LocaleProvider>,
    );

    const busyBtn = screen.getByTestId("budget-save");
    expect(busyBtn.getAttribute("aria-busy")).toBe("true");
    expect(busyBtn.hasAttribute("disabled")).toBe(true);
    expect(busyBtn.querySelector(".animate-spin")).toBeTruthy();
  });

  it("preserves loading skeleton, unavailable EmptyState, outer usage-notice, and exceeded badges", () => {
    window.localStorage.setItem("muse.locale", "en");
    setCurrentLocale("en");
    const { rerender } = render(
      <LocaleProvider>
        <UsageBudgetCard
          overview={null}
          draft={null}
          loading={true}
          saving={false}
          notice={{ kind: "error", text: "Background warning" }}
          onDraftChange={vi.fn()}
          onSaveBudgets={vi.fn()}
        />
      </LocaleProvider>,
    );

    const loading = screen.getByTestId("usage-budget-loading");
    expect(loading.getAttribute("role")).toBe("status");
    expect(loading.getAttribute("aria-busy")).toBe("true");
    expect(screen.getByTestId("usage-notice").textContent).toBe("Background warning");

    rerender(
      <LocaleProvider>
        <UsageBudgetCard
          overview={null}
          draft={null}
          loading={false}
          saving={false}
          notice={{ kind: "error", text: "Load failed" }}
          onDraftChange={vi.fn()}
          onSaveBudgets={vi.fn()}
        />
      </LocaleProvider>,
    );

    expect(screen.getByTestId("usage-budget-unavailable")).toBeTruthy();
    expect(screen.getByTestId("usage-notice").textContent).toBe("Load failed");

    const exceededOverview = makeUsageOverview({
      today: {
        date: "2026-12-30",
        inputTokens: 500,
        outputTokens: 200,
        costUsd: 6,
        calls: 3,
        limitUsd: 5,
        ratio: 1.2,
        exceeded: true,
      },
      month: {
        month: "2026-12",
        inputTokens: 1000,
        outputTokens: 500,
        costUsd: 55,
        calls: 6,
        limitUsd: 50,
        ratio: 1.1,
        exceeded: true,
      },
    });
    rerender(
      <LocaleProvider>
        <UsageBudgetCard
          overview={exceededOverview}
          draft={draftFromOverview(exceededOverview)}
          loading={false}
          saving={false}
          notice={null}
          onDraftChange={vi.fn()}
          onSaveBudgets={vi.fn()}
        />
      </LocaleProvider>,
    );

    expect(screen.getByTestId("usage-budget-today").getAttribute("data-exceeded")).toBe("true");
    expect(screen.getByTestId("usage-budget-month").getAttribute("data-exceeded")).toBe("true");
    expect(screen.getByTestId("usage-by-thread")).toBeTruthy();
    expect(screen.getByTestId("usage-budget-form")).toBeTruthy();
  });
});

class NoopWebSocket {
  onopen: ((ev: Event) => void) | null = null;
  onmessage: ((ev: MessageEvent) => void) | null = null;
  onerror: ((ev: Event) => void) | null = null;
  onclose: ((ev: CloseEvent) => void) | null = null;
  close = vi.fn();
  constructor(_url: string) {}
}

function makeGoalDto(id: string, overrides: Partial<GoalDto> = {}): GoalDto {
  return {
    id,
    title: `Goal ${id}`,
    description: null,
    kind: "goal",
    category: "health",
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

function makeJsonResponse(body: unknown, status = 200): Response {
  if (status === 204) return new Response(null, { status });
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" },
  });
}

function GoalsFormHarness({
  initialForm,
}: {
  initialForm: GoalFormState;
}) {
  const goals = useGoals();
  return (
    <div>
      <button
        type="button"
        data-testid="harness-open-form"
        onClick={() => goals.setForm(initialForm)}
      >
        Open
      </button>
      <form data-testid="harness-goal-form" onSubmit={(e) => void goals.handleSubmit(e)}>
        <button type="submit" data-testid="harness-goal-submit">
          Submit
        </button>
      </form>
      <span data-testid="harness-form-state">{goals.form ? "open" : "closed"}</span>
      <span data-testid="harness-notice">{goals.notice?.text ?? ""}</span>
    </div>
  );
}

describe("Ticket 04 v25 Slice 4: useGoals & goal-form-utils", () => {
  it("re-exports emptyGoalForm identically and supports all 7 Goal categories", () => {
    expect(emptyGoalForm).toBe(directEmptyGoalForm);
    expect(GOAL_CATEGORIES).toHaveLength(7);
    expect(emptyGoalForm()).toEqual({
      id: null,
      title: "",
      description: "",
      kind: "goal",
      category: "other",
      checkInCron: "",
      routineId: "",
      createRoutine: false,
    });
    for (const category of GOAL_CATEGORIES) {
      const form: GoalFormState = emptyGoalForm("tracking", category);
      expect(form.kind).toBe("tracking");
      expect(form.category).toBe(category);
    }
  });

  it("builds trimmed goal mutation payloads with default cron only when requested without routineId", () => {
    expect(buildGoalMutationBody({ ...emptyGoalForm(), title: "   " })).toBeNull();

    expect(
      buildGoalMutationBody({
        ...emptyGoalForm("tracking", "finance"),
        title: "  Save $10k  ",
        description: "  Monthly transfer  ",
        checkInCron: "  ",
        routineId: "",
        createRoutine: true,
      }),
    ).toEqual({
      title: "Save $10k",
      description: "Monthly transfer",
      kind: "tracking",
      category: "finance",
      checkInCron: GOAL_DEFAULT_CHECK_IN_CRON,
      routineId: null,
    });

    expect(
      buildGoalMutationBody({
        ...emptyGoalForm("goal", "career"),
        title: "Ship v25",
        description: "   ",
        checkInCron: " 0 8 * * 2 ",
        routineId: "rtn-1",
        createRoutine: true,
      }),
    ).toEqual({
      title: "Ship v25",
      description: null,
      kind: "goal",
      category: "career",
      checkInCron: "0 8 * * 2",
      routineId: "rtn-1",
    });

    expect(
      buildGoalMutationBody({
        ...emptyGoalForm("goal", "health"),
        title: "Run 5k",
        routineId: "rtn-existing",
        createRoutine: true,
      }),
    ).toEqual({
      title: "Run 5k",
      description: null,
      kind: "goal",
      category: "health",
      checkInCron: null,
      routineId: "rtn-existing",
    });
  });

  it("partitions non-archived tracking and long-term goals while preserving order", () => {
    const t1 = makeGoalDto("t1", { kind: "tracking", status: "active" });
    const g1 = makeGoalDto("g1", { kind: "goal", status: "paused" });
    const archivedT = makeGoalDto("ta", { kind: "tracking", status: "archived" });
    const archivedG = makeGoalDto("ga", { kind: "goal", status: "archived" });
    const t2 = makeGoalDto("t2", { kind: "tracking", status: "completed" });
    const g2 = makeGoalDto("g2", { kind: "goal", status: "active" });

    expect(partitionActiveGoals([t1, archivedT, g1, archivedG, t2, g2])).toEqual({
      tracking: [t1, t2],
      longGoals: [g1, g2],
    });
  });

  it("drives create, update, validation, toggleStatus, togglePause, linkRoutine, handleDelete, and handleSubmit", async () => {
    window.localStorage.setItem("muse.locale", "en");
    setCurrentLocale("en");
    vi.stubGlobal("WebSocket", NoopWebSocket);
    let stored: GoalDto[] = [makeGoalDto("g-1", { status: "paused" })];
    const requests: Array<{ method: string; url: string; bodyText: string }> = [];

    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = String(input);
        const method = (init?.method ?? "GET").toUpperCase();
        const bodyText = typeof init?.body === "string" ? init.body : "";
        requests.push({ method, url, bodyText });

        if (url === "/api/goals" && method === "GET") {
          return makeJsonResponse({ goals: stored });
        }
        if (url === "/api/routines" && method === "GET") {
          return makeJsonResponse({ routines: [] });
        }
        if (url === "/api/goals" && method === "POST") {
          const created = makeGoalDto("g-2", { title: "Read daily" });
          stored = [...stored, created];
          return makeJsonResponse({ goal: created }, 201);
        }
        if (url === "/api/goals/g-1" && method === "PATCH") {
          const updated = makeGoalDto("g-1", { status: "active", routineId: "rtn-1" });
          stored = stored.map((g) => (g.id === "g-1" ? updated : g));
          return makeJsonResponse({ goal: updated });
        }
        if (url === "/api/goals/g-2" && method === "PATCH") {
          const updated = makeGoalDto("g-2", { title: "Read nightly" });
          stored = stored.map((g) => (g.id === "g-2" ? updated : g));
          return makeJsonResponse({ goal: updated });
        }
        if (url === "/api/goals/g-1" && method === "DELETE") {
          stored = stored.filter((g) => g.id !== "g-1");
          return makeJsonResponse(null, 204);
        }
        return makeJsonResponse({ error: { message: "Unexpected" } }, 500);
      }),
    );

    const { result } = renderHook(() => useGoals(), { wrapper: LocaleProvider });
    await waitFor(() => expect(result.current.loading).toBe(false));
    expect(result.current.longGoals.map((g) => g.id)).toEqual(["g-1"]);

    await act(async () => {
      const invalid = await result.current.submitGoal({ ...emptyGoalForm(), title: "  " });
      expect(invalid).toBeNull();
    });
    expect(result.current.notice).toEqual({
      kind: "error",
      text: "Goal title is required",
    });

    await act(async () => {
      await result.current.submitGoal({
        ...emptyGoalForm("goal", "interests"),
        title: "  Read daily  ",
        createRoutine: true,
      });
    });
    expect(
      requests.find((r) => r.method === "POST" && r.url === "/api/goals")?.bodyText,
    ).toBe(
      JSON.stringify({
        title: "Read daily",
        description: null,
        kind: "goal",
        category: "interests",
        checkInCron: GOAL_DEFAULT_CHECK_IN_CRON,
        routineId: null,
      }),
    );
    expect(result.current.notice).toEqual({ kind: "ok", text: "Goal created." });

    await act(async () => {
      await result.current.submitGoal({
        ...emptyGoalForm("goal", "interests"),
        id: "g-2",
        title: "Read nightly",
      });
    });
    expect(result.current.notice).toEqual({ kind: "ok", text: "Goal updated." });

    await act(async () => {
      await result.current.linkRoutine(makeGoalDto("g-1", { status: "paused" }));
    });
    expect(
      requests.filter((r) => r.method === "PATCH" && r.url === "/api/goals/g-1")[0]
        ?.bodyText,
    ).toBe(
      JSON.stringify({
        checkInCron: GOAL_DEFAULT_CHECK_IN_CRON,
        status: "active",
      }),
    );
    expect(result.current.notice).toEqual({
      kind: "ok",
      text: "Tracking Routine created and linked.",
    });

    await act(async () => {
      await result.current.toggleStatus(makeGoalDto("g-1", { status: "active" }));
    });
    await act(async () => {
      await result.current.togglePause(makeGoalDto("g-1", { status: "active" }));
    });
    await act(async () => {
      await result.current.handleDelete(makeGoalDto("g-1"));
    });
    expect(result.current.notice).toEqual({ kind: "ok", text: "Goal deleted." });

    render(
      <LocaleProvider>
        <GoalsFormHarness
          initialForm={{ ...emptyGoalForm("goal", "productivity"), title: "Plan week" }}
        />
      </LocaleProvider>,
    );
    fireEvent.click(screen.getByTestId("harness-open-form"));
    expect(screen.getByTestId("harness-form-state").textContent).toBe("open");
    fireEvent.submit(screen.getByTestId("harness-goal-form"));
    await waitFor(() =>
      expect(screen.getByTestId("harness-form-state").textContent).toBe("closed"),
    );
    expect(screen.getByTestId("harness-notice").textContent).toBe("Goal created.");
  });
});
