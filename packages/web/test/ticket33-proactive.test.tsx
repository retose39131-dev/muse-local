import { act, fireEvent, render, renderHook, screen, waitFor } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { HeartbeatSettingsDto, RoutineDto, ThreadDto } from "@muse/shared";
import { LocaleProvider } from "../src/lib/i18n";
import {
  describeCronSchedule,
  describeRoutineCadence,
  formatScheduleTime,
  fromDateTimeLocalInput,
  toDateTimeLocalInput,
} from "../src/lib/schedule";
import { RoutinesView } from "../src/components/views/routines-view";
import {
  ScheduledTasksDialog,
  type ScheduledTaskItem,
} from "../src/components/common/scheduled-tasks-dialog";
import { OwnerTimezoneCard } from "../src/components/settings/owner-timezone-card";
import { AntiNoiseSettingsCard } from "../src/components/settings/anti-noise-settings-card";
import { HeartbeatSettingsCard } from "../src/components/settings/heartbeat-settings-card";
import { useOwnerSettings } from "../src/hooks/use-owner-settings";
import { useHeartbeatSettings } from "../src/hooks/use-heartbeat-settings";
import { useNotifications } from "../src/hooks/use-notifications";
import { queueRoutineEditDraft } from "../src/lib/routine-edit-draft";

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(body === null ? null : JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" },
  });
}

function wrapper({ children }: { children: ReactNode }) {
  return <LocaleProvider>{children}</LocaleProvider>;
}

const THREADS: ThreadDto[] = [
  {
    id: "main",
    kind: "main",
    title: "Main Chat",
    pinned: true,
    titleManuallySet: false,
    archived: false,
    createdAt: "2026-03-01T00:00:00.000Z",
    updatedAt: "2026-03-01T00:00:00.000Z",
  },
];

function makeRoutine(overrides: Partial<RoutineDto> = {}): RoutineDto {
  return {
    id: "r1",
    name: "每6小时简报",
    scheduleType: "cron",
    cronExpression: "0 */6 * * *",
    runAt: null,
    timezone: null,
    instruction: "汇总重要邮件。",
    threadId: "main",
    enabled: true,
    consecutiveFailures: 0,
    failureThreshold: 3,
    pausedReason: null,
    lastRunId: null,
    lastRunAt: null,
    lastStatus: null,
    lastError: null,
    nextRunAt: "2026-03-16T00:00:00.000Z",
    completedAt: null,
    createdAt: "2026-03-15T00:00:00.000Z",
    updatedAt: "2026-03-15T00:00:00.000Z",
    ...overrides,
  };
}

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  window.localStorage.clear();
});

describe("Ticket 33 schedule helpers", () => {
  it("describes Cron cadence and one-shots in localized friendly labels", () => {
    expect(describeCronSchedule("0 */6 * * *", "zh-CN")).toBe("每6小时");
    expect(describeCronSchedule("0 */6 * * *", "en")).toBe("Every 6h");
    expect(describeCronSchedule("0 8 * * *", "zh-CN")).toBe("每天 8:00");
    expect(describeCronSchedule("*/15 * * * *", "zh-CN")).toBe("每15分钟");
    expect(describeRoutineCadence("once", null, "zh-CN")).toBe("一次");
    expect(describeRoutineCadence("once", null, "en")).toBe("One-time");
    expect(describeRoutineCadence("cron", "0 */6 * * *", "zh-CN")).toBe(
      "每6小时",
    );
  });

  it("formats next-run timestamps relative to the Owner timezone", () => {
    const now = new Date("2026-03-15T10:00:00.000Z");
    expect(
      formatScheduleTime(
        "2026-03-16T00:00:00.000Z",
        "zh-CN",
        "Asia/Shanghai",
        now,
      ),
    ).toBe("明天 8:00");
    expect(
      formatScheduleTime(
        "2026-03-15T11:30:00.000Z",
        "zh-CN",
        "Asia/Shanghai",
        now,
      ),
    ).toBe("今天 19:30");
  });

  it("round-trips datetime-local values in the Owner timezone", () => {
    const iso = "2026-03-16T00:30:00.000Z";
    expect(toDateTimeLocalInput(iso, "Asia/Shanghai")).toBe(
      "2026-03-16T08:30",
    );
    expect(fromDateTimeLocalInput("2026-03-16T08:30", "Asia/Shanghai")).toBe(
      iso,
    );
    expect(toDateTimeLocalInput(iso, "America/New_York")).toBe(
      "2026-03-15T20:30",
    );
    expect(fromDateTimeLocalInput("2026-03-16T08:30", "America/New_York")).toBe(
      "2026-03-16T12:30:00.000Z",
    );
    expect(fromDateTimeLocalInput("")).toBeNull();
  });
});

describe("Ticket 33 Routines UI one-shot reminders and inline editing", () => {
  it("distinguishes recurring and one-shot icons/cadence and creates a one-shot Reminder", async () => {
    let routines: RoutineDto[] = [
      makeRoutine(),
      makeRoutine({
        id: "r2",
        name: "抽奖核对",
        scheduleType: "once",
        cronExpression: null,
        runAt: "2026-03-16T00:30:00.000Z",
        nextRunAt: "2026-03-16T00:30:00.000Z",
      }),
    ];
    const createdBodies: Array<Record<string, unknown>> = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = String(input);
        const method = init?.method ?? "GET";
        if (url === "/api/routines" && method === "GET") {
          return jsonResponse({ routines });
        }
        if (url === "/api/routines" && method === "POST") {
          const body = JSON.parse(String(init?.body ?? "{}")) as Record<
            string,
            unknown
          >;
          createdBodies.push(body);
          const created = makeRoutine({
            id: "r3",
            name: String(body.name),
            scheduleType: "once",
            cronExpression: null,
            runAt: String(body.runAt),
            nextRunAt: String(body.runAt),
            instruction: String(body.instruction),
          });
          routines = [created, ...routines];
          return jsonResponse({ routine: created }, 201);
        }
        if (url.startsWith("/api/threads")) {
          return jsonResponse({ threads: THREADS });
        }
        if (url === "/api/settings/owner") {
          return jsonResponse({
            timezone: "Asia/Shanghai",
            updatedAt: "2026-03-15T00:00:00.000Z",
          });
        }
        return jsonResponse({ error: { message: "not found" } }, 404);
      }),
    );
    render(
      <LocaleProvider>
        <RoutinesView />
      </LocaleProvider>,
    );
    const cards = await screen.findAllByTestId("routine-card");
    expect(cards[0]?.getAttribute("data-schedule-type")).toBe("cron");
    expect(cards[0]?.querySelector('[data-testid="routine-cadence"]')?.textContent).toBe(
      "每6小时",
    );
    expect(cards[0]?.querySelector('[data-testid="routine-schedule-icon"]')?.getAttribute("data-schedule-type")).toBe(
      "cron",
    );
    expect(cards[1]?.getAttribute("data-schedule-type")).toBe("once");
    expect(cards[1]?.querySelector('[data-testid="routine-cadence"]')?.textContent).toBe(
      "一次",
    );
    expect(cards[1]?.querySelector('[data-testid="routine-schedule-icon"]')?.getAttribute("data-schedule-type")).toBe(
      "once",
    );

    fireEvent.click(screen.getByTestId("routine-type-once"));
    expect(screen.getByTestId("routine-run-at-input")).toBeTruthy();
    fireEvent.change(screen.getByTestId("routine-name-input"), {
      target: { value: "寄快递" },
    });
    fireEvent.change(screen.getByTestId("routine-run-at-input"), {
      target: { value: "2026-03-16T08:30" },
    });
    fireEvent.change(screen.getByTestId("routine-instruction-input"), {
      target: { value: "提醒我去寄快递。" },
    });
    fireEvent.submit(screen.getByTestId("routine-form"));
    await waitFor(() => expect(createdBodies).toHaveLength(1));
    expect(createdBodies[0]).toMatchObject({
      name: "寄快递",
      scheduleType: "once",
      runAt: new Date("2026-03-16T08:30").toISOString(),
      instruction: "提醒我去寄快递。",
    });
    expect(createdBodies[0]?.cronExpression).toBeUndefined();
  });

  it("opens inline edit prefilled for a queued quick-edit draft and saves one-shot changes", async () => {
    let routine = makeRoutine({
      id: "r2",
      name: "寄快递",
      scheduleType: "once",
      cronExpression: null,
      runAt: "2026-03-16T08:30:00.000Z",
      nextRunAt: "2026-03-16T08:30:00.000Z",
      completedAt: "2026-03-16T08:30:00.000Z",
      enabled: false,
    });
    queueRoutineEditDraft("r2");
    const updateBodies: Array<Record<string, unknown>> = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = String(input);
        const method = init?.method ?? "GET";
        if (url === "/api/routines" && method === "GET") {
          return jsonResponse({ routines: [routine] });
        }
        if (url === "/api/routines/r2" && method === "PUT") {
          const body = JSON.parse(String(init?.body ?? "{}")) as Record<
            string,
            unknown
          >;
          updateBodies.push(body);
          routine = {
            ...routine,
            name: String(body.name),
            runAt: String(body.runAt),
            nextRunAt: String(body.runAt),
            completedAt: null,
            enabled: true,
          };
          return jsonResponse({ routine });
        }
        if (url.startsWith("/api/threads")) {
          return jsonResponse({ threads: THREADS });
        }
        if (url === "/api/settings/owner") {
          return jsonResponse({
            timezone: "Asia/Shanghai",
            updatedAt: "2026-03-15T00:00:00.000Z",
          });
        }
        return jsonResponse({ error: { message: "not found" } }, 404);
      }),
    );
    render(
      <LocaleProvider>
        <RoutinesView />
      </LocaleProvider>,
    );
    const editName = await screen.findByTestId("routine-edit-name-input");
    expect((editName as HTMLInputElement).value).toBe("寄快递");
    expect(
      (screen.getByTestId("routine-edit-run-at-input") as HTMLInputElement)
        .value,
    ).not.toBe("");
    fireEvent.change(screen.getByTestId("routine-edit-run-at-input"), {
      target: { value: "2026-03-17T09:00" },
    });
    fireEvent.click(screen.getByTestId("routine-edit-save"));
    await waitFor(() => expect(updateBodies).toHaveLength(1));
    expect(updateBodies[0]).toMatchObject({
      scheduleType: "once",
      runAt: new Date("2026-03-17T09:00").toISOString(),
    });
  });
});

describe("Ticket 33 ScheduledTasksDialog icons, cadence and quick edit", () => {
  it("shows Clock/Bell cadence and calls the edit handler", () => {
    const onEditTask = vi.fn();
    const tasks: ScheduledTaskItem[] = [
      {
        id: "r1",
        title: "Gmail 账单通知",
        relative: "明天 2:06",
        cadence: "每6小时",
        scheduleType: "cron",
      },
      {
        id: "r2",
        title: "NodeSeek 开奖核对",
        relative: "明天 8:30",
        cadence: "一次",
        scheduleType: "once",
      },
    ];
    render(
      <ScheduledTasksDialog
        open
        title="预定任务"
        closeLabel="关闭"
        editLabel="编辑"
        tasks={tasks}
        onEditTask={onEditTask}
        onClose={() => undefined}
      />,
    );
    const rows = screen.getAllByTestId("scheduled-task-row");
    expect(rows[0]?.getAttribute("data-schedule-type")).toBe("cron");
    expect(rows[1]?.getAttribute("data-schedule-type")).toBe("once");
    expect(screen.getAllByTestId("scheduled-task-cadence").map((node) => node.textContent)).toEqual([
      "每6小时",
      "一次",
    ]);
    fireEvent.click(screen.getAllByTestId("scheduled-task-edit")[1]!);
    expect(onEditTask).toHaveBeenCalledWith(tasks[1]);
  });
});

describe("Ticket 33 Settings cards and hooks", () => {
  it("saves owner timezone, Heartbeat settings and anti-noise settings through hooks", async () => {
    const calls: Array<{ method: string; url: string; body?: string }> = [];
    let timezone = "Asia/Shanghai";
    let heartbeat: HeartbeatSettingsDto = {
      enabled: true,
      intervalMinutes: 30,
      nextCheckAt: "2026-03-15T08:00:00.000Z",
      lastCheckedAt: null,
      updatedAt: "2026-03-15T07:00:00.000Z",
    };
    let notificationSettings = {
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
      vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = String(input);
        const method = init?.method ?? "GET";
        const body = typeof init?.body === "string" ? init.body : undefined;
        calls.push({ method, url, body });
        if (url === "/api/settings/owner" && method === "GET") {
          return jsonResponse({
            timezone,
            updatedAt: "2026-03-15T07:00:00.000Z",
          });
        }
        if (url === "/api/settings/owner" && method === "PUT") {
          const parsed = JSON.parse(body ?? "{}") as { timezone: string };
          timezone = parsed.timezone;
          return jsonResponse({
            timezone,
            updatedAt: "2026-03-15T07:05:00.000Z",
          });
        }
        if (url === "/api/heartbeat/settings" && method === "GET") {
          return jsonResponse(heartbeat);
        }
        if (url === "/api/heartbeat/settings" && method === "PUT") {
          const parsed = JSON.parse(body ?? "{}") as Partial<HeartbeatSettingsDto>;
          heartbeat = {
            ...heartbeat,
            enabled: parsed.enabled ?? heartbeat.enabled,
            intervalMinutes:
              parsed.intervalMinutes ?? heartbeat.intervalMinutes,
            nextCheckAt: parsed.enabled === false ? null : heartbeat.nextCheckAt,
          };
          return jsonResponse(heartbeat);
        }
        if (url === "/api/notifications/settings" && method === "GET") {
          return jsonResponse({
            settings: notificationSettings,
            vapidPublicKey: "test-key",
          });
        }
        if (url === "/api/notifications/settings" && method === "PUT") {
          const parsed = JSON.parse(body ?? "{}") as Record<string, unknown>;
          notificationSettings = {
            ...notificationSettings,
            quietHoursEnabled:
              typeof parsed.quietHoursEnabled === "boolean"
                ? parsed.quietHoursEnabled
                : notificationSettings.quietHoursEnabled,
            quietStart:
              typeof parsed.quietStart === "string"
                ? parsed.quietStart
                : notificationSettings.quietStart,
            quietEnd:
              typeof parsed.quietEnd === "string"
                ? parsed.quietEnd
                : notificationSettings.quietEnd,
            dedupWindowMinutes:
              typeof parsed.dedupWindowMinutes === "number"
                ? parsed.dedupWindowMinutes
                : notificationSettings.dedupWindowMinutes,
          };
          return jsonResponse({
            settings: notificationSettings,
            vapidPublicKey: "test-key",
          });
        }
        if (url === "/api/notifications/webhooks") {
          return jsonResponse({ webhooks: [] });
        }
        if (url.startsWith("/api/notifications/logs")) {
          return jsonResponse({ logs: [] });
        }
        return jsonResponse({ error: { message: "not found" } }, 404);
      }),
    );

    const owner = renderHook(() => useOwnerSettings(), { wrapper });
    await waitFor(() => expect(owner.result.current.loading).toBe(false));
    act(() => owner.result.current.setTimezoneDraft("Asia/Tokyo"));
    await act(async () => {
      await owner.result.current.handleSave();
    });
    expect(owner.result.current.settings?.timezone).toBe("Asia/Tokyo");
    expect(owner.result.current.notice?.kind).toBe("ok");

    const hb = renderHook(() => useHeartbeatSettings(), { wrapper });
    await waitFor(() => expect(hb.result.current.loading).toBe(false));
    act(() => {
      hb.result.current.setEnabledDraft(false);
      hb.result.current.setIntervalDraft("60");
    });
    await act(async () => {
      await hb.result.current.handleSave();
    });
    expect(hb.result.current.settings).toMatchObject({
      enabled: false,
      intervalMinutes: 60,
      nextCheckAt: null,
    });

    const notifications = renderHook(() => useNotifications(), { wrapper });
    await waitFor(() =>
      expect(notifications.result.current.loading).toBe(false),
    );
    act(() =>
      notifications.result.current.setAntiNoiseDraft({
        quietHoursEnabled: true,
        quietStart: "23:30",
        quietEnd: "07:00",
        dedupWindowMinutes: "10",
      }),
    );
    await act(async () => {
      await notifications.result.current.handleSaveAntiNoise();
    });
    expect(notifications.result.current.antiNoiseNotice?.kind).toBe("ok");
    expect(notifications.result.current.settings?.settings).toMatchObject({
      quietHoursEnabled: true,
      quietStart: "23:30",
      quietEnd: "07:00",
      dedupWindowMinutes: 10,
    });
    expect(
      calls.some(
        (call) =>
          call.method === "PUT" &&
          call.url === "/api/notifications/settings" &&
          call.body?.includes('"dedupWindowMinutes":10'),
      ),
    ).toBe(true);
  });

  it("renders presentational settings cards and emits submit callbacks", () => {
    const onTimezoneChange = vi.fn();
    const onTimezoneSubmit = vi.fn();
    const tz = render(
      <LocaleProvider>
        <OwnerTimezoneCard
          timezone="Asia/Shanghai"
          timezoneDraft="Asia/Shanghai"
          timezoneOptions={["Asia/Shanghai", "Asia/Tokyo"]}
          loading={false}
          saving={false}
          notice={null}
          onTimezoneDraftChange={onTimezoneChange}
          onSubmit={onTimezoneSubmit}
        />
      </LocaleProvider>,
    );
    fireEvent.change(screen.getByTestId("owner-timezone-select"), {
      target: { value: "Asia/Tokyo" },
    });
    expect(onTimezoneChange).toHaveBeenCalledWith("Asia/Tokyo");
    fireEvent.click(screen.getByTestId("owner-timezone-save"));
    expect(onTimezoneSubmit).toHaveBeenCalledTimes(1);
    tz.unmount();

    const heartbeatSubmit = vi.fn();
    const hb = render(
      <LocaleProvider>
        <HeartbeatSettingsCard
          settings={{
            enabled: true,
            intervalMinutes: 30,
            nextCheckAt: "2026-03-15T08:00:00.000Z",
            lastCheckedAt: null,
            updatedAt: "2026-03-15T07:00:00.000Z",
          }}
          enabledDraft
          intervalDraft="30"
          timezone="Asia/Shanghai"
          loading={false}
          saving={false}
          notice={null}
          onEnabledChange={() => undefined}
          onIntervalChange={() => undefined}
          onSubmit={heartbeatSubmit}
        />
      </LocaleProvider>,
    );
    fireEvent.click(screen.getByTestId("heartbeat-save"));
    expect(heartbeatSubmit).toHaveBeenCalledTimes(1);
    hb.unmount();

    const noiseSubmit = vi.fn();
    const noise = render(
      <LocaleProvider>
        <AntiNoiseSettingsCard
          draft={{
            quietHoursEnabled: true,
            quietStart: "23:00",
            quietEnd: "08:00",
            dedupWindowMinutes: "5",
          }}
          timezone="Asia/Shanghai"
          saving={false}
          notice={null}
          onDraftChange={() => undefined}
          onSubmit={noiseSubmit}
        />
      </LocaleProvider>,
    );
    fireEvent.click(screen.getByTestId("anti-noise-save"));
    expect(noiseSubmit).toHaveBeenCalledTimes(1);
    expect(noise.getByTestId("anti-noise-start")).toBeTruthy();
  });
});
