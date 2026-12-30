import { StrictMode, type FormEvent, type ReactNode } from "react";
import { act, cleanup, render, renderHook, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type {
  BudgetSettingsResponse,
  UsageOverviewResponse,
} from "@muse/shared";
import { UsageBudgetCard } from "../src/components/settings/usage-budget-card";
import { draftFromOverview, useUsage } from "../src/hooks/use-usage";
import { LocaleProvider, setCurrentLocale } from "../src/lib/i18n";

const CJK_RE = /[\u3400-\u9fff]/;
const LOCALES: readonly ("zh-CN" | "en")[] = ["zh-CN", "en"];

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
      inputTokens: 1200,
      outputTokens: 400,
      costUsd: 0.12,
      calls: 4,
    },
    today: {
      date: "2026-12-30",
      inputTokens: 600,
      outputTokens: 200,
      costUsd: 0.06,
      calls: 2,
      limitUsd: budget.dailyBudgetUsd,
      ratio: budget.dailyBudgetUsd > 0 ? 0.06 / budget.dailyBudgetUsd : 0,
      exceeded: false,
    },
    month: {
      month: "2026-12",
      inputTokens: 1200,
      outputTokens: 400,
      costUsd: 0.12,
      calls: 4,
      limitUsd: budget.monthlyBudgetUsd,
      ratio: budget.monthlyBudgetUsd > 0 ? 0.12 / budget.monthlyBudgetUsd : 0,
      exceeded: false,
    },
    byDay: [
      {
        date: "2026-12-30",
        inputTokens: 600,
        outputTokens: 200,
        costUsd: 0.06,
        calls: 2,
      },
    ],
    byModel: [
      {
        provider: "openai",
        model: "gpt-4o",
        inputTokens: 1200,
        outputTokens: 400,
        costUsd: 0.12,
        calls: 4,
      },
    ],
    byRole: [
      {
        role: "reasoning",
        inputTokens: 1200,
        outputTokens: 400,
        costUsd: 0.12,
        calls: 4,
      },
    ],
    byThread: [
      {
        threadId: "main",
        threadTitle: "Main Chat",
        inputTokens: 1200,
        outputTokens: 400,
        costUsd: 0.12,
        calls: 4,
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

function setTestLocale(locale: "zh-CN" | "en") {
  window.localStorage.setItem("muse.locale", locale);
  setCurrentLocale(locale);
}

function makeWrapper(strict = false) {
  return function Wrapper({ children }: { children: ReactNode }) {
    const content = <LocaleProvider>{children}</LocaleProvider>;
    return strict ? <StrictMode>{content}</StrictMode> : content;
  };
}

function makeSubmitEvent(): Pick<FormEvent<HTMLFormElement>, "preventDefault"> {
  return { preventDefault: vi.fn() };
}

afterEach(() => {
  cleanup();
  window.localStorage.clear();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("Ticket 02 v25 Slice 1: useUsage concurrency, sequence, and unmount guards", () => {
  it("ignores stale out-of-order load() resolution and rejection and returns accurate booleans", async () => {
    setTestLocale("en");
    const first = makeDeferred<Response>();
    const second = makeDeferred<Response>();
    const thirdStale = makeDeferred<Response>();
    const fourthFresh = makeDeferred<Response>();
    let callCount = 0;

    vi.stubGlobal(
      "fetch",
      vi.fn((input: RequestInfo | URL) => {
        if (String(input) === "/api/usage/overview") {
          callCount += 1;
          if (callCount === 1) return first.promise;
          if (callCount === 2) return second.promise;
          if (callCount === 3) return thirdStale.promise;
          return fourthFresh.promise;
        }
        return Promise.resolve(makeJsonResponse({}));
      }),
    );

    const { result } = renderHook(() => useUsage(), {
      wrapper: makeWrapper(false),
    });
    expect(result.current.loading).toBe(true);

    let secondOk: boolean | undefined;
    await act(async () => {
      const secondPromise = result.current.load().then((ok) => {
        secondOk = ok;
        return ok;
      });
      second.resolve(makeJsonResponse(makeOverview({ maxStepsPerRun: 42 })));
      await secondPromise;
    });

    expect(secondOk).toBe(true);
    expect(result.current.loading).toBe(false);
    expect(result.current.overview?.budget.maxStepsPerRun).toBe(42);
    expect(result.current.draft?.maxStepsPerRun).toBe("42");

    await act(async () => {
      first.resolve(makeJsonResponse(makeOverview({ maxStepsPerRun: 9 })));
      await Promise.resolve();
    });
    expect(result.current.overview?.budget.maxStepsPerRun).toBe(42);
    expect(result.current.draft?.maxStepsPerRun).toBe("42");
    expect(result.current.notice).toBeNull();

    let staleRejectOk: boolean | undefined;
    let freshOk: boolean | undefined;
    await act(async () => {
      const stalePromise = result.current.load().then((ok) => {
        staleRejectOk = ok;
        return ok;
      });
      const freshPromise = result.current.load().then((ok) => {
        freshOk = ok;
        return ok;
      });
      fourthFresh.resolve(makeJsonResponse(makeOverview({ maxStepsPerRun: 64 })));
      await freshPromise;
      thirdStale.reject(new Error("stale network failure"));
      await stalePromise;
    });

    expect(freshOk).toBe(true);
    expect(staleRejectOk).toBe(false);
    expect(result.current.overview?.budget.maxStepsPerRun).toBe(64);
    expect(result.current.notice).toBeNull();
  });

  it("loads cleanly under React StrictMode double-mount and guards unmounted async work", async () => {
    setTestLocale("en");
    let overviewCalls = 0;
    vi.stubGlobal(
      "fetch",
      vi.fn((input: RequestInfo | URL) => {
        if (String(input) === "/api/usage/overview") {
          overviewCalls += 1;
          return Promise.resolve(
            makeJsonResponse(makeOverview({ maxStepsPerRun: 18 })),
          );
        }
        return Promise.resolve(makeJsonResponse({}));
      }),
    );

    const strictView = renderHook(() => useUsage(), {
      wrapper: makeWrapper(true),
    });
    await waitFor(() => {
      expect(strictView.result.current.loading).toBe(false);
      expect(strictView.result.current.overview?.budget.maxStepsPerRun).toBe(18);
    });
    expect(overviewCalls).toBeGreaterThanOrEqual(1);
    strictView.unmount();

    const pendingLoad = makeDeferred<Response>();
    const pendingPut = makeDeferred<Response>();
    let postSaveOverviewCalls = 0;
    let mode: "initial" | "load" | "save" = "initial";

    vi.stubGlobal(
      "fetch",
      vi.fn((input: RequestInfo | URL, init?: RequestInit) => {
        const url = String(input);
        const method = init?.method ?? "GET";
        if (url === "/api/usage/overview" && method === "GET") {
          if (mode === "initial") {
            return Promise.resolve(
              makeJsonResponse(makeOverview({ maxStepsPerRun: 20 })),
            );
          }
          if (mode === "load") return pendingLoad.promise;
          postSaveOverviewCalls += 1;
          return Promise.resolve(makeJsonResponse(makeOverview()));
        }
        if (url === "/api/usage/budgets" && method === "PUT") {
          return pendingPut.promise;
        }
        return Promise.resolve(makeJsonResponse({}));
      }),
    );

    const unmountedView = renderHook(() => useUsage(), {
      wrapper: makeWrapper(false),
    });
    await waitFor(() => expect(unmountedView.result.current.loading).toBe(false));

    mode = "load";
    let loadAfterUnmount: boolean | undefined;
    act(() => {
      void unmountedView.result.current.load().then((ok) => {
        loadAfterUnmount = ok;
      });
    });
    mode = "save";
    act(() => {
      void unmountedView.result.current.handleSaveBudgets(makeSubmitEvent());
    });
    unmountedView.unmount();

    await act(async () => {
      pendingLoad.reject(new Error("late load error"));
      pendingPut.resolve(makeJsonResponse(makeBudgetResponse({ maxStepsPerRun: 30 })));
      await Promise.resolve();
      await Promise.resolve();
    });

    expect(loadAfterUnmount).toBe(false);
    expect(postSaveOverviewCalls).toBe(0);
  });

  it("prevents duplicate concurrent budget saves with a synchronous busyRef lock", async () => {
    setTestLocale("en");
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

    const { result } = renderHook(() => useUsage(), {
      wrapper: makeWrapper(false),
    });
    await waitFor(() => expect(result.current.loading).toBe(false));

    act(() => {
      if (!result.current.draft) throw new Error("Draft should be loaded");
      result.current.setDraft({ ...result.current.draft, maxStepsPerRun: "32" });
    });

    act(() => {
      void result.current.handleSaveBudgets(makeSubmitEvent());
      void result.current.handleSaveBudgets(makeSubmitEvent());
    });

    expect(putCalls).toBe(1);
    expect(result.current.saving).toBe(true);

    await act(async () => {
      putDeferred.resolve(makeJsonResponse(makeBudgetResponse({ maxStepsPerRun: 32 })));
      reloadDeferred.resolve(makeJsonResponse(makeOverview({ maxStepsPerRun: 32 })));
      await Promise.resolve();
    });

    await waitFor(() => {
      expect(result.current.saving).toBe(false);
      expect(result.current.notice).toEqual({
        kind: "ok",
        text: "Budget thresholds saved.",
      });
    });

    vi.stubGlobal(
      "fetch",
      vi.fn((input: RequestInfo | URL, init?: RequestInit) => {
        const url = String(input);
        const method = init?.method ?? "GET";
        if (url === "/api/usage/budgets" && method === "PUT") {
          putCalls += 1;
          return Promise.resolve(makeJsonResponse(makeBudgetResponse({ maxStepsPerRun: 35 })));
        }
        if (url === "/api/usage/overview" && method === "GET") {
          return Promise.resolve(makeJsonResponse(makeOverview({ maxStepsPerRun: 35 })));
        }
        return Promise.resolve(makeJsonResponse({}));
      }),
    );

    await act(async () => {
      await result.current.handleSaveBudgets(makeSubmitEvent());
    });
    expect(putCalls).toBe(2);
    expect(result.current.overview?.budget.maxStepsPerRun).toBe(35);
  });

  it("does not overwrite a post-save reload failure with a false success notice", async () => {
    setTestLocale("zh-CN");
    let overviewCalls = 0;

    vi.stubGlobal(
      "fetch",
      vi.fn((input: RequestInfo | URL, init?: RequestInit) => {
        const url = String(input);
        const method = init?.method ?? "GET";
        if (url === "/api/usage/overview" && method === "GET") {
          overviewCalls += 1;
          if (overviewCalls === 1) {
            return Promise.resolve(makeJsonResponse(makeOverview({ maxStepsPerRun: 20 })));
          }
          return Promise.resolve(
            makeJsonResponse(
              { error: { message: "Unable to load usage overview." } },
              500,
            ),
          );
        }
        if (url === "/api/usage/budgets" && method === "PUT") {
          return Promise.resolve(makeJsonResponse(makeBudgetResponse({ maxStepsPerRun: 28 })));
        }
        return Promise.resolve(makeJsonResponse({}));
      }),
    );

    const { result } = renderHook(() => useUsage(), {
      wrapper: makeWrapper(false),
    });
    await waitFor(() => expect(result.current.loading).toBe(false));

    await act(async () => {
      await result.current.handleSaveBudgets(makeSubmitEvent());
    });

    expect(result.current.saving).toBe(false);
    expect(result.current.notice).toEqual({
      kind: "error",
      text: "无法加载用量总览。",
    });
  });

  for (const locale of LOCALES) {
    it(`localizes load, validation, and save error notices cleanly in ${locale}`, async () => {
      setTestLocale(locale);
      let shouldFailLoad = true;
      vi.stubGlobal(
        "fetch",
        vi.fn((input: RequestInfo | URL, init?: RequestInit) => {
          const url = String(input);
          const method = init?.method ?? "GET";
          if (url === "/api/usage/overview" && method === "GET") {
            if (shouldFailLoad) {
              return Promise.resolve(
                makeJsonResponse(
                  { error: { message: "Unable to load usage overview." } },
                  500,
                ),
              );
            }
            return Promise.resolve(makeJsonResponse(makeOverview()));
          }
          if (url === "/api/usage/budgets" && method === "PUT") {
            return Promise.resolve(
              makeJsonResponse(
                { error: { message: "Unable to reach Muse Local Control Plane." } },
                503,
              ),
            );
          }
          return Promise.resolve(makeJsonResponse({}));
        }),
      );

      const { result } = renderHook(() => useUsage(), {
        wrapper: makeWrapper(false),
      });
      await waitFor(() => expect(result.current.loading).toBe(false));
      expect(result.current.notice).toEqual({
        kind: "error",
        text:
          locale === "zh-CN"
            ? "无法加载用量总览。"
            : "Unable to load usage overview.",
      });
      if (locale === "en") expect(result.current.notice?.text).not.toMatch(CJK_RE);

      shouldFailLoad = false;
      await act(async () => {
        const loaded = await result.current.load();
        expect(loaded).toBe(true);
      });
      expect(result.current.notice).toBeNull();

      act(() => {
        if (!result.current.draft) throw new Error("Draft should exist");
        result.current.setDraft({ ...result.current.draft, dailyBudgetUsd: "-5" });
      });
      await act(async () => {
        await result.current.handleSaveBudgets(makeSubmitEvent());
      });
      expect(result.current.notice).toEqual({
        kind: "error",
        text:
          locale === "zh-CN"
            ? "请输入有效的正整数步数阈值和非负 USD 预算。"
            : "Enter valid positive thresholds for steps and non-negative USD budgets.",
      });
      if (locale === "en") expect(result.current.notice?.text).not.toMatch(CJK_RE);

      act(() => {
        if (!result.current.draft) throw new Error("Draft should exist");
        result.current.setDraft({ ...result.current.draft, dailyBudgetUsd: "10" });
      });
      await act(async () => {
        await result.current.handleSaveBudgets(makeSubmitEvent());
      });
      expect(result.current.notice).toEqual({
        kind: "error",
        text:
          locale === "zh-CN"
            ? "无法连接到 Muse 本地控制面。"
            : "Unable to reach Muse Local Control Plane.",
      });
      if (locale === "en") expect(result.current.notice?.text).not.toMatch(CJK_RE);
    });
  }
});

describe("Ticket 02 v25 Slice 2: UsageBudgetCard Skeleton loading, EmptyState, and visible notice", () => {
  for (const locale of LOCALES) {
    it(`renders accessible Skeleton loading placeholders in ${locale}`, () => {
      setTestLocale(locale);
      render(
        <LocaleProvider>
          <UsageBudgetCard
            overview={null}
            draft={null}
            loading={true}
            saving={false}
            notice={null}
            onDraftChange={vi.fn()}
            onSaveBudgets={vi.fn()}
          />
        </LocaleProvider>,
      );

      const loading = screen.getByTestId("usage-budget-loading");
      expect(loading.getAttribute("role")).toBe("status");
      expect(loading.getAttribute("aria-busy")).toBe("true");
      expect(loading.getAttribute("aria-label")).toBe(
        locale === "zh-CN" ? "正在加载用量与预算…" : "Loading usage and budgets…",
      );
      expect(loading.querySelectorAll(".animate-pulse-soft").length).toBeGreaterThanOrEqual(2);
      expect(screen.queryByTestId("usage-budget-unavailable")).toBeNull();
      expect(screen.queryByTestId("usage-budget-form")).toBeNull();
    });

    it(`renders EmptyState and keeps usage-notice visible when overview fails in ${locale}`, () => {
      setTestLocale(locale);
      const noticeText =
        locale === "zh-CN" ? "无法加载用量总览。" : "Unable to load usage overview.";
      render(
        <LocaleProvider>
          <UsageBudgetCard
            overview={null}
            draft={null}
            loading={false}
            saving={false}
            notice={{ kind: "error", text: noticeText }}
            onDraftChange={vi.fn()}
            onSaveBudgets={vi.fn()}
          />
        </LocaleProvider>,
      );

      expect(screen.queryByTestId("usage-budget-loading")).toBeNull();
      const unavailable = screen.getByTestId("usage-budget-unavailable");
      expect(unavailable.textContent).toContain(noticeText);
      const notice = screen.getByTestId("usage-notice");
      expect(notice.textContent).toBe(noticeText);
    });
  }

  it("renders saving state with aria-busy, disabled button, and Spinner", () => {
    setTestLocale("en");
    const overview = makeOverview();
    render(
      <LocaleProvider>
        <UsageBudgetCard
          overview={overview}
          draft={draftFromOverview(overview)}
          loading={false}
          saving={true}
          notice={null}
          onDraftChange={vi.fn()}
          onSaveBudgets={vi.fn()}
        />
      </LocaleProvider>,
    );

    const saveButton = screen.getByTestId("budget-save");
    expect(saveButton.getAttribute("aria-busy")).toBe("true");
    expect(saveButton.hasAttribute("disabled")).toBe(true);
    expect(saveButton.querySelector("svg.animate-spin")).toBeTruthy();
  });
});
