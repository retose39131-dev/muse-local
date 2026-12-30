import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type {
  BudgetSettingsResponse,
  UsageOverviewResponse,
} from "@muse/shared";
import { UsageBudgetCard } from "../src/components/settings/usage-budget-card";
import { useUsage } from "../src/hooks/use-usage";
import { LocaleProvider, setCurrentLocale } from "../src/lib/i18n";

function makeJsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" },
  });
}

function makeDeferred<T>() {
  let resolve!: (value: T | PromiseLike<T>) => void;
  let reject!: (reason?: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

function makeOverview(
  budgetOverrides: Partial<UsageOverviewResponse["budget"]> = {},
): UsageOverviewResponse {
  const budget: UsageOverviewResponse["budget"] = {
    maxStepsPerRun: 20,
    maxCostPerRunUsd: 1,
    dailyBudgetUsd: 5,
    monthlyBudgetUsd: 50,
    updatedAt: "2026-12-30T00:00:00.000Z",
    ...budgetOverrides,
  };
  return {
    budget,
    totals: {
      inputTokens: 1500,
      outputTokens: 500,
      costUsd: 0.15,
      calls: 5,
    },
    today: {
      date: "2026-12-30",
      inputTokens: 750,
      outputTokens: 250,
      costUsd: 0.08,
      calls: 3,
      limitUsd: budget.dailyBudgetUsd,
      ratio: budget.dailyBudgetUsd > 0 ? 0.08 / budget.dailyBudgetUsd : 0,
      exceeded: false,
    },
    month: {
      month: "2026-12",
      inputTokens: 1500,
      outputTokens: 500,
      costUsd: 0.15,
      calls: 5,
      limitUsd: budget.monthlyBudgetUsd,
      ratio: budget.monthlyBudgetUsd > 0 ? 0.15 / budget.monthlyBudgetUsd : 0,
      exceeded: false,
    },
    byDay: [
      {
        date: "2026-12-30",
        inputTokens: 750,
        outputTokens: 250,
        costUsd: 0.08,
        calls: 3,
      },
    ],
    byModel: [
      {
        provider: "openai",
        model: "gpt-4o",
        inputTokens: 1500,
        outputTokens: 500,
        costUsd: 0.15,
        calls: 5,
      },
    ],
    byRole: [
      {
        role: "reasoning",
        inputTokens: 1500,
        outputTokens: 500,
        costUsd: 0.15,
        calls: 5,
      },
    ],
    byThread: [
      {
        threadId: "main",
        threadTitle: "Main Chat",
        inputTokens: 1500,
        outputTokens: 500,
        costUsd: 0.15,
        calls: 5,
      },
    ],
    byRoutine: [],
  };
}

function makeBudgetResponse(
  budgetOverrides: Partial<UsageOverviewResponse["budget"]> = {},
): BudgetSettingsResponse {
  return {
    budget: {
      maxStepsPerRun: 20,
      maxCostPerRunUsd: 1,
      dailyBudgetUsd: 5,
      monthlyBudgetUsd: 50,
      updatedAt: "2026-12-30T00:00:00.000Z",
      ...budgetOverrides,
    },
  };
}

function UsageBudgetHarness() {
  const usage = useUsage();
  return (
    <div className="p-4">
      <button
        type="button"
        data-testid="harness-reload-usage"
        onClick={() => void usage.load()}
      >
        Reload
      </button>
      <UsageBudgetCard
        overview={usage.overview}
        draft={usage.draft}
        loading={usage.loading}
        saving={usage.saving}
        notice={usage.notice}
        onDraftChange={usage.setDraft}
        onSaveBudgets={usage.handleSaveBudgets}
      />
    </div>
  );
}

afterEach(() => {
  cleanup();
  window.localStorage.clear();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("Ticket 02 v25 browser: UsageBudgetCard loading skeleton, failure recovery, and save roundtrip", () => {
  it("transitions from Skeleton loading to visible error recovery, then renders live overview on retry", async () => {
    window.localStorage.setItem("muse.locale", "en");
    setCurrentLocale("en");
    const firstLoad = makeDeferred<Response>();
    let overviewCalls = 0;

    vi.stubGlobal(
      "fetch",
      vi.fn((input: RequestInfo | URL, init?: RequestInit) => {
        const url = String(input);
        const method = init?.method ?? "GET";
        if (url === "/api/usage/overview" && method === "GET") {
          overviewCalls += 1;
          if (overviewCalls === 1) return firstLoad.promise;
          return Promise.resolve(makeJsonResponse(makeOverview({ maxStepsPerRun: 24 })));
        }
        return Promise.resolve(makeJsonResponse({}));
      }),
    );

    render(
      <LocaleProvider>
        <UsageBudgetHarness />
      </LocaleProvider>,
    );

    const loading = screen.getByTestId("usage-budget-loading");
    expect(loading.getAttribute("role")).toBe("status");
    expect(loading.getAttribute("aria-busy")).toBe("true");
    expect(loading.querySelectorAll(".animate-pulse-soft").length).toBeGreaterThanOrEqual(2);

    await act(async () => {
      firstLoad.resolve(
        makeJsonResponse(
          { error: { message: "Unable to load usage overview." } },
          500,
        ),
      );
      await Promise.resolve();
    });

    await waitFor(() => {
      expect(screen.queryByTestId("usage-budget-loading")).toBeNull();
      expect(screen.getByTestId("usage-budget-unavailable").textContent).toContain(
        "Unable to load usage overview.",
      );
      expect(screen.getByTestId("usage-notice").textContent).toBe(
        "Unable to load usage overview.",
      );
    });

    fireEvent.click(screen.getByTestId("harness-reload-usage"));

    await waitFor(() => {
      expect(screen.queryByTestId("usage-budget-unavailable")).toBeNull();
      expect(screen.getByTestId("usage-budget-form")).toBeTruthy();
    });
    const maxSteps = screen.getByTestId("budget-max-steps");
    expect(maxSteps instanceof HTMLInputElement ? maxSteps.value : "").toBe("24");
  });

  it("shows aria-busy and Spinner during save, blocks double-submit, and completes roundtrip", async () => {
    window.localStorage.setItem("muse.locale", "en");
    setCurrentLocale("en");
    const putDeferred = makeDeferred<Response>();
    const reloadDeferred = makeDeferred<Response>();
    let putCalls = 0;
    let overviewCalls = 0;

    vi.stubGlobal(
      "fetch",
      vi.fn((input: RequestInfo | URL, init?: RequestInit) => {
        const url = String(input);
        const method = init?.method ?? "GET";
        if (url === "/api/usage/overview" && method === "GET") {
          overviewCalls += 1;
          return overviewCalls === 1
            ? Promise.resolve(makeJsonResponse(makeOverview({ maxStepsPerRun: 20 })))
            : reloadDeferred.promise;
        }
        if (url === "/api/usage/budgets" && method === "PUT") {
          putCalls += 1;
          return putDeferred.promise;
        }
        return Promise.resolve(makeJsonResponse({}));
      }),
    );

    render(
      <LocaleProvider>
        <UsageBudgetHarness />
      </LocaleProvider>,
    );

    const maxSteps = await screen.findByTestId("budget-max-steps");
    const form = screen.getByTestId("usage-budget-form");
    const saveButton = screen.getByTestId("budget-save");

    fireEvent.change(maxSteps, { target: { value: "32" } });
    fireEvent.click(saveButton);

    await waitFor(() => {
      expect(saveButton.getAttribute("aria-busy")).toBe("true");
      expect(saveButton.hasAttribute("disabled")).toBe(true);
      expect(saveButton.querySelector("svg.animate-spin")).toBeTruthy();
    });

    // Submitting again while saving must not fire a second PUT request.
    fireEvent.submit(form);
    expect(putCalls).toBe(1);

    await act(async () => {
      putDeferred.resolve(makeJsonResponse(makeBudgetResponse({ maxStepsPerRun: 32 })));
      reloadDeferred.resolve(makeJsonResponse(makeOverview({ maxStepsPerRun: 32 })));
      await Promise.resolve();
    });

    await waitFor(() => {
      expect(saveButton.getAttribute("aria-busy")).toBe("false");
      expect(screen.getByTestId("usage-notice").textContent).toBe(
        "Budget thresholds saved.",
      );
    });
    expect(maxSteps instanceof HTMLInputElement ? maxSteps.value : "").toBe("32");
  });
});
