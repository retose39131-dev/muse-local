import { createRef } from "react";
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  GOAL_CATEGORIES,
  type GoalDto,
  type PermissionOverviewItem,
  type RoutineDto,
} from "@muse/shared";
import { LocaleProvider, useI18n } from "../src/lib/i18n";
import {
  PermissionsDetailView,
  type PermissionsDetailCallbacks,
  type PermissionsDetailData,
} from "../src/components/settings/permissions/permissions-detail-pages";
import type { PermissionDetailId } from "../src/components/settings/permissions/permissions-view-model";
import { GoalsView } from "../src/components/views/goals-view";

const CJK_RE = /[\u3400-\u4dbf\u4e00-\u9fff\uf900-\ufaff]/;

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(body === null ? null : JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" },
  });
}

function overviewItem(
  id: string,
  name: string,
  detail: string | null,
  effect: PermissionOverviewItem["effect"],
  referenceId?: string,
): PermissionOverviewItem {
  return {
    id,
    name,
    detail,
    effect,
    referenceId: referenceId ?? id,
  };
}

function detailData(
  overrides: Partial<PermissionsDetailData> = {},
): PermissionsDetailData {
  return {
    connectorItems: [
      overviewItem(
        "gmail:read",
        "gmail (read)",
        "Default permission",
        "allow",
      ),
      overviewItem("mcp:notes", "Notes MCP", "http · connected · 1 tool", null),
    ],
    toolPolicyItems: [
      overviewItem(
        "p-tool",
        "Tool write",
        "target=custom_write · path=docs/a.md",
        "allow",
      ),
    ],
    websiteItems: [
      overviewItem("p-site", "example.com", "Allow site", "allow"),
    ],
    spaceItems: [
      overviewItem("space-1", "Quarterly report", "report.html", null),
    ],
    routineItems: [
      overviewItem("r1", "Morning report", "0 9 * * *", null),
    ],
    domains: [
      {
        id: "d1",
        domain: "direct.example.com",
        description: "Local gateway",
        enabled: true,
        createdAt: "2026-07-01T09:00:00.000Z",
        updatedAt: "2026-07-01T09:00:00.000Z",
      },
    ],
    domainDraft: "",
    busy: false,
    notice: null,
    domainInputRef: createRef<HTMLInputElement>(),
    ...overrides,
  };
}

function detailCallbacks(
  overrides: Partial<PermissionsDetailCallbacks> = {},
): PermissionsDetailCallbacks {
  return {
    onBack: vi.fn(),
    onOpenTab: vi.fn(),
    onOpenLibrary: vi.fn(),
    onOpenPolicyEditor: vi.fn(),
    onDomainDraftChange: vi.fn(),
    onAddDomain: vi.fn(),
    onDeleteDomain: vi.fn(),
    ...overrides,
  };
}

function renderDetail(
  detail: PermissionDetailId,
  data: PermissionsDetailData,
  callbacks: PermissionsDetailCallbacks,
  locale: "zh-CN" | "en" = "zh-CN",
) {
  window.localStorage.setItem("muse.locale", locale);
  return render(
    <LocaleProvider>
      <PermissionsDetailView
        detail={detail}
        data={data}
        callbacks={callbacks}
      />
    </LocaleProvider>,
  );
}

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  window.localStorage.clear();
});

describe("Ticket 04 v12 decomposed PermissionsDetailView", () => {
  it("renders every subpage and wires callbacks in zh-CN with zero API coupling", () => {
    const fetchSpy = vi.fn();
    vi.stubGlobal("fetch", fetchSpy);
    const callbacks = detailCallbacks();

    let view = renderDetail("connectors", detailData(), callbacks);
    expect(screen.getByTestId("permissions-detail-title").textContent).toBe(
      "连接器",
    );
    expect(
      screen.getByTestId("permissions-detail-connectors").textContent,
    ).toContain("gmail (read)");
    expect(
      screen.getByTestId("permissions-detail-tool-policies").textContent,
    ).toContain("Tool write");
    fireEvent.click(screen.getByTestId("permissions-manage-connectors"));
    expect(callbacks.onOpenTab).toHaveBeenCalledWith("connectors");
    fireEvent.click(screen.getByTestId("permissions-open-gmail:read"));
    expect(callbacks.onOpenTab).toHaveBeenCalledTimes(2);
    fireEvent.click(screen.getByTestId("permissions-edit-p-tool"));
    expect(callbacks.onOpenPolicyEditor).toHaveBeenCalledWith(
      "connectors",
      "edit",
      "p-tool",
    );
    fireEvent.click(screen.getByTestId("permissions-new-tool-policy"));
    expect(callbacks.onOpenPolicyEditor).toHaveBeenCalledWith(
      "connectors",
      "new",
    );
    fireEvent.click(screen.getByTestId("permissions-detail-back"));
    expect(callbacks.onBack).toHaveBeenCalled();
    view.unmount();

    view = renderDetail("websites", detailData(), callbacks);
    expect(screen.getByTestId("permissions-detail-title").textContent).toBe(
      "网站",
    );
    expect(
      screen.getByTestId("permissions-detail-websites").textContent,
    ).toContain("example.com");
    fireEvent.click(screen.getByTestId("permissions-edit-p-site"));
    expect(callbacks.onOpenPolicyEditor).toHaveBeenCalledWith(
      "websites",
      "edit",
      "p-site",
    );
    fireEvent.click(screen.getByTestId("permissions-new-website-policy"));
    expect(callbacks.onOpenPolicyEditor).toHaveBeenCalledWith(
      "websites",
      "new",
    );
    view.unmount();

    view = renderDetail("spaces", detailData(), callbacks);
    expect(screen.getByTestId("permissions-detail-title").textContent).toBe(
      "空间",
    );
    expect(
      screen.getByTestId("permissions-detail-spaces").textContent,
    ).toContain("Quarterly report");
    fireEvent.click(screen.getByTestId("permissions-open-space-1"));
    fireEvent.click(screen.getByTestId("permissions-open-library"));
    expect(callbacks.onOpenLibrary).toHaveBeenCalledTimes(2);
    view.unmount();

    view = renderDetail("routines", detailData(), callbacks);
    expect(screen.getByTestId("permissions-detail-title").textContent).toBe(
      "定时任务",
    );
    expect(
      screen.getByTestId("permissions-detail-routines").textContent,
    ).toContain("Morning report");
    fireEvent.click(screen.getByTestId("permissions-open-r1"));
    fireEvent.click(screen.getByTestId("permissions-manage-routines"));
    expect(callbacks.onOpenTab).toHaveBeenCalledWith("notifications");
    expect(callbacks.onOpenTab).toHaveBeenCalledTimes(4);
    view.unmount();

    const inputRef = createRef<HTMLInputElement>();
    view = renderDetail(
      "direct_network",
      detailData({ domainDraft: "new.example.com", domainInputRef: inputRef }),
      callbacks,
    );
    expect(screen.getByTestId("permissions-detail-title").textContent).toBe(
      "直接网络协议",
    );
    const directPanel = screen.getByTestId("permissions-detail-direct-network");
    expect(directPanel.textContent).toContain("direct.example.com");
    expect(
      screen.getByTestId("permissions-detail-direct-network-controls"),
    ).toBeTruthy();
    const input = screen.getByTestId(
      "passthrough-domain-input",
    ) as HTMLInputElement;
    expect(input.getAttribute("aria-label")).toBe("直连网络域名");
    fireEvent.change(input, { target: { value: "edited.example.com" } });
    expect(callbacks.onDomainDraftChange).toHaveBeenCalledWith(
      "edited.example.com",
    );
    fireEvent.click(screen.getByTestId("passthrough-domain-add"));
    expect(callbacks.onAddDomain).toHaveBeenCalledTimes(1);
    const deleteButton = screen.getByTestId("passthrough-domain-delete");
    expect(deleteButton.getAttribute("aria-label")).toBe("删除");
    fireEvent.click(deleteButton);
    expect(callbacks.onDeleteDomain).toHaveBeenCalledWith("d1");
    view.unmount();

    const emptyCallbacks = detailCallbacks();
    view = renderDetail(
      "connectors",
      detailData({ connectorItems: [], toolPolicyItems: [] }),
      emptyCallbacks,
    );
    fireEvent.click(screen.getByTestId("permissions-empty-action-connectors"));
    expect(emptyCallbacks.onOpenTab).toHaveBeenCalledWith("connectors");
    fireEvent.click(screen.getByTestId("permissions-new-tool-policy"));
    expect(emptyCallbacks.onOpenPolicyEditor).toHaveBeenCalledWith(
      "connectors",
      "new",
    );
    view.unmount();

    view = renderDetail(
      "websites",
      detailData({ websiteItems: [] }),
      emptyCallbacks,
    );
    fireEvent.click(screen.getByTestId("permissions-empty-action-websites"));
    expect(emptyCallbacks.onOpenPolicyEditor).toHaveBeenCalledWith(
      "websites",
      "new",
    );
    view.unmount();

    view = renderDetail(
      "spaces",
      detailData({ spaceItems: [] }),
      emptyCallbacks,
    );
    fireEvent.click(screen.getByTestId("permissions-empty-action-spaces"));
    expect(emptyCallbacks.onOpenLibrary).toHaveBeenCalledTimes(1);
    view.unmount();

    view = renderDetail(
      "routines",
      detailData({ routineItems: [] }),
      emptyCallbacks,
    );
    fireEvent.click(screen.getByTestId("permissions-empty-action-routines"));
    expect(emptyCallbacks.onOpenTab).toHaveBeenCalledWith("notifications");
    view.unmount();

    const emptyInputRef = createRef<HTMLInputElement>();
    view = renderDetail(
      "direct_network",
      detailData({ domains: [], domainInputRef: emptyInputRef }),
      emptyCallbacks,
    );
    fireEvent.click(
      screen.getByTestId("permissions-empty-action-direct_network"),
    );
    expect(document.activeElement).toBe(
      screen.getByTestId("passthrough-domain-input"),
    );
    view.unmount();

    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it("renders every subpage in canonical English with zero CJK leakage", () => {
    const expectedTitles: Record<PermissionDetailId, string> = {
      connectors: "Connectors",
      websites: "Websites",
      spaces: "Spaces",
      routines: "Scheduled tasks",
      direct_network: "Direct network protocol",
    };
    for (const detail of Object.keys(expectedTitles) as PermissionDetailId[]) {
      const callbacks = detailCallbacks();
      const view = renderDetail(detail, detailData(), callbacks, "en");
      expect(screen.getByTestId("permissions-detail-title").textContent).toBe(
        expectedTitles[detail],
      );
      expect(view.container.textContent ?? "").not.toMatch(CJK_RE);
      if (detail === "direct_network") {
        expect(
          screen
            .getByTestId("passthrough-domain-input")
            .getAttribute("aria-label"),
        ).toBe("Direct network domain");
        expect(
          screen.getByTestId("passthrough-domain-add").getAttribute("aria-label"),
        ).toBe("Add");
        expect(
          screen.getByTestId("passthrough-domain-delete").getAttribute("aria-label"),
        ).toBe("Delete");
      }
      if (detail === "connectors") {
        fireEvent.click(screen.getByTestId("permissions-new-tool-policy"));
        expect(callbacks.onOpenPolicyEditor).toHaveBeenCalledWith(
          "connectors",
          "new",
        );
      }
      view.unmount();
    }
  });
});

function makeRoutine(overrides: Partial<RoutineDto> = {}): RoutineDto {
  return {
    id: "r1",
    name: "Weekly review",
    scheduleType: "cron",
    cronExpression: "0 9 * * 1",
    runAt: null,
    timezone: null,
    instruction: "Review the week",
    threadId: "main",
    enabled: true,
    consecutiveFailures: 0,
    failureThreshold: 3,
    pausedReason: null,
    lastRunId: null,
    lastRunAt: null,
    lastStatus: null,
    lastError: null,
    nextRunAt: "2026-12-22T01:00:00.000Z",
    completedAt: null,
    createdAt: "2026-12-18T08:00:00.000Z",
    updatedAt: "2026-12-18T08:00:00.000Z",
    ...overrides,
  };
}

function makeGoal(overrides: Partial<GoalDto> = {}): GoalDto {
  return {
    id: "g1",
    title: "Weekly run",
    description: null,
    kind: "tracking",
    category: "health",
    status: "active",
    checkInCron: "0 9 * * 1",
    routineId: null,
    progress: 20,
    lastCheckInAt: "2026-12-18T09:00:00.000Z",
    createdAt: "2026-12-18T08:00:00.000Z",
    updatedAt: "2026-12-18T08:00:00.000Z",
    ...overrides,
  };
}

function GoalsLocaleHarness({
  onSendPrompt,
}: {
  onSendPrompt?: (prompt: string) => void;
}) {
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
      <GoalsView onSendPrompt={onSendPrompt} />
    </>
  );
}

function goalRow(id: string): HTMLElement {
  const row = document.querySelector<HTMLElement>(
    `[data-testid="goal-item"][data-goal-id="${id}"]`,
  );
  if (!row) throw new Error(`Missing goal row ${id}`);
  return row;
}

describe("Ticket 04 v12 decomposed GoalsView", () => {
  it("renders tracking/long-term sections, seven categories, quick-start and context menu actions bilingually", async () => {
    window.localStorage.setItem("muse.locale", "zh-CN");
    let goals: GoalDto[] = [
      makeGoal(),
      makeGoal({
        id: "g2",
        title: "Emergency fund",
        description: "Save more",
        kind: "goal",
        category: "finance",
        routineId: "r1",
        checkInCron: null,
        progress: 0,
        lastCheckInAt: null,
      }),
      makeGoal({
        id: "g3",
        title: "Promotion",
        kind: "goal",
        category: "career",
        status: "completed",
        checkInCron: null,
        routineId: null,
        progress: 0,
        lastCheckInAt: null,
      }),
    ];
    const routine = makeRoutine();
    const calls: Array<{ method: string; url: string; body?: unknown }> = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = String(input);
        const method = init?.method ?? "GET";
        const body =
          typeof init?.body === "string" ? JSON.parse(init.body) : undefined;
        calls.push({ method, url, body });
        if (url === "/api/goals" && method === "GET") {
          return jsonResponse({ goals });
        }
        if (url === "/api/routines" && method === "GET") {
          return jsonResponse({ routines: [routine] });
        }
        if (url === "/api/goals" && method === "POST") {
          const request = body as {
            title: string;
            description?: string | null;
            kind?: GoalDto["kind"];
            category?: GoalDto["category"];
            checkInCron?: string | null;
          };
          const created = makeGoal({
            id: "g-new",
            title: request.title,
            description: request.description ?? null,
            kind: request.kind ?? "goal",
            category: request.category ?? "other",
            status: "active",
            checkInCron: request.checkInCron ?? null,
            routineId: null,
            progress: 0,
            lastCheckInAt: null,
          });
          goals = [created, ...goals];
          return jsonResponse({ goal: created }, 201);
        }
        const match = /^\/api\/goals\/(.+)$/.exec(url);
        if (match && method === "PATCH") {
          const id = decodeURIComponent(match[1]!);
          const current = goals.find((goal) => goal.id === id);
          const updated = {
            ...(current ?? makeGoal({ id })),
            ...(body as Partial<GoalDto>),
          };
          goals = goals.map((goal) => (goal.id === id ? updated : goal));
          return jsonResponse({ goal: updated });
        }
        if (match && method === "DELETE") {
          const id = decodeURIComponent(match[1]!);
          goals = goals.filter((goal) => goal.id !== id);
          return jsonResponse(null, 204);
        }
        return jsonResponse({ error: { message: "not found" } }, 404);
      }),
    );

    const onSendPrompt = vi.fn();
    render(
      <LocaleProvider>
        <GoalsLocaleHarness onSendPrompt={onSendPrompt} />
      </LocaleProvider>,
    );
    await screen.findAllByTestId("goal-item");

    const tracking = screen.getByTestId("goals-tracking-section");
    const longTerm = screen.getByTestId("goals-long-section");
    expect(tracking.textContent).toContain("Weekly run");
    expect(tracking.textContent).not.toContain("Emergency fund");
    expect(longTerm.textContent).toContain("Emergency fund");
    expect(longTerm.textContent).toContain("Promotion");
    expect(longTerm.textContent).toContain("Weekly review");

    const visibleCategories = GOAL_CATEGORIES.filter((c) => c !== "other");
    for (const category of visibleCategories) {
      expect(screen.getByTestId(`goal-category-${category}`)).toBeTruthy();
    }
    expect(screen.getByTestId("goal-category-health").textContent).toContain(
      "健康",
    );
    expect(goalRow("g1").textContent).toContain("上次巡检");
    expect(goalRow("g1").textContent).toMatch(/\d+月\d+日/);

    fireEvent.click(within(goalRow("g1")).getByTestId("goal-more"));
    await screen.findByTestId("goal-menu-edit");
    expect(screen.getByTestId("goal-menu-pause")).toBeTruthy();
    expect(screen.getByTestId("goal-menu-track")).toBeTruthy();
    expect(screen.getByTestId("goal-menu-delete")).toBeTruthy();
    fireEvent.click(screen.getByTestId("goal-menu-pause"));
    await waitFor(() =>
      expect(
        calls.some(
          (call) =>
            call.method === "PATCH" &&
            call.url === "/api/goals/g1" &&
            (call.body as { status?: string }).status === "paused",
        ),
      ).toBe(true),
    );
    await waitFor(() =>
      expect(goalRow("g1").getAttribute("data-status")).toBe("paused"),
    );

    fireEvent.click(within(goalRow("g1")).getByTestId("goal-more"));
    await screen.findByTestId("goal-menu-pause");
    expect(screen.getByTestId("goal-menu-pause").textContent).toContain(
      "恢复目标",
    );
    fireEvent.click(screen.getByTestId("goal-menu-edit"));
    await screen.findByTestId("goal-create-form");
    expect(
      (screen.getByTestId("goal-title-input") as HTMLInputElement).value,
    ).toBe("Weekly run");
    fireEvent.click(screen.getByTestId("goal-dialog-close"));
    await waitFor(() =>
      expect(screen.queryByTestId("goal-create-form")).toBeNull(),
    );

    fireEvent.click(screen.getByTestId("goal-category-health"));
    const quickDialog = await screen.findByTestId("goal-quick-start-dialog");
    expect(quickDialog.textContent).toContain("创建健康目标");
    fireEvent.click(screen.getByTestId("goal-quick-cancel"));
    await waitFor(() =>
      expect(screen.queryByTestId("goal-quick-start-dialog")).toBeNull(),
    );

    fireEvent.click(screen.getByTestId("switch-locale-en"));
    await waitFor(() =>
      expect(screen.getByTestId("goals-long-section").textContent).toContain(
        "Long-term goals",
      ),
    );
    const goalsView = screen.getByTestId("goals-view");
    expect(goalsView.textContent ?? "").not.toMatch(CJK_RE);
    expect(goalRow("g1").textContent).toContain("Last check-in");
    expect(goalRow("g1").textContent).not.toMatch(CJK_RE);
    const expectedEnglishCategories = [
      "Health",
      "Relationships",
      "Finance",
      "Career",
      "Interests",
      "Productivity",
    ];
    visibleCategories.forEach((category, index) => {
      expect(
        screen.getByTestId(`goal-category-${category}`).textContent,
      ).toContain(expectedEnglishCategories[index]);
    });

    fireEvent.click(screen.getByTestId("goal-category-health"));
    const englishQuickDialog = await screen.findByTestId(
      "goal-quick-start-dialog",
    );
    expect(englishQuickDialog.textContent).toContain("Create Health goal");
    fireEvent.change(screen.getByTestId("goal-quick-title-input"), {
      target: { value: "Walk daily" },
    });
    fireEvent.click(screen.getByTestId("goal-quick-submit"));
    await waitFor(() =>
      expect(
        calls.some(
          (call) =>
            call.method === "POST" &&
            call.url === "/api/goals" &&
            (call.body as { title?: string }).title === "Walk daily" &&
            (call.body as { category?: string }).category === "health",
        ),
      ).toBe(true),
    );
    await waitFor(() =>
      expect(onSendPrompt).toHaveBeenCalledWith(
        expect.stringContaining("Walk daily"),
      ),
    );
    await waitFor(() =>
      expect(screen.queryByTestId("goal-quick-start-dialog")).toBeNull(),
    );
    expect(screen.getByTestId("goals-view").textContent ?? "").not.toMatch(
      CJK_RE,
    );

    fireEvent.click(within(goalRow("g1")).getByTestId("goal-more"));
    await screen.findByTestId("goal-menu-pause");
    expect(screen.getByTestId("goal-menu-pause").textContent).toContain(
      "Resume goal",
    );
    fireEvent.click(screen.getByTestId("goal-menu-pause"));
    await waitFor(() =>
      expect(
        calls.some(
          (call) =>
            call.method === "PATCH" &&
            call.url === "/api/goals/g1" &&
            (call.body as { status?: string }).status === "active",
        ),
      ).toBe(true),
    );

    fireEvent.click(within(goalRow("g3")).getByTestId("goal-more"));
    await screen.findByTestId("goal-menu-edit");
    expect(screen.getByTestId("goal-menu-edit").textContent).toContain(
      "Edit goal",
    );
    expect(screen.getByTestId("goal-menu-delete").textContent).toContain(
      "Delete goal",
    );
    expect(screen.queryByTestId("goal-menu-pause")).toBeNull();
    expect(screen.queryByTestId("goal-menu-track")).toBeNull();
    fireEvent.click(screen.getByTestId("goal-menu-delete"));
    await waitFor(() =>
      expect(
        calls.some(
          (call) => call.method === "DELETE" && call.url === "/api/goals/g3",
        ),
      ).toBe(true),
    );
    await waitFor(() =>
      expect(
        document.querySelector(
          '[data-testid="goal-item"][data-goal-id="g3"]',
        ),
      ).toBeNull(),
    );
  });
});
