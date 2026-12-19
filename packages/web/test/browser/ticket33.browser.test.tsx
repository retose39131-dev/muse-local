import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { RoutineDto, ThreadDto } from "@muse/shared";
import { LocaleProvider } from "../../src/lib/i18n";
import { RoutinesView } from "../../src/components/views/routines-view";
import { NotificationSettingsPanel } from "../../src/components/views/notification-settings-panel";

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(body === null ? null : JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" },
  });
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
    name: "Gmail 账单通知",
    scheduleType: "cron",
    cronExpression: "0 */6 * * *",
    runAt: null,
    timezone: null,
    instruction: "汇总账单邮件。",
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

describe("Ticket 33 real browser proactive scheduling UI", () => {
  it("renders Clock/Bell schedules matching the drawer reference and creates a one-shot Reminder", async () => {
    let routines: RoutineDto[] = [
      makeRoutine(),
      makeRoutine({
        id: "r2",
        name: "NodeSeek NAT HK 开奖核对",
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
    expect(cards).toHaveLength(2);
    const recurringCard = cards[0]!;
    const oneShotCard = cards[1]!;
    expect(
      recurringCard
        .querySelector('[data-testid="routine-schedule-icon"] svg')
        ?.getAttribute("class"),
    ).toContain("lucide-clock");
    expect(
      oneShotCard
        .querySelector('[data-testid="routine-schedule-icon"] svg')
        ?.getAttribute("class"),
    ).toContain("lucide-bell");
    expect(
      recurringCard.querySelector('[data-testid="routine-cadence"]')
        ?.textContent,
    ).toBe("每6小时");
    expect(
      oneShotCard.querySelector('[data-testid="routine-cadence"]')?.textContent,
    ).toBe("一次");

    fireEvent.click(screen.getByTestId("routine-type-once"));
    fireEvent.change(screen.getByTestId("routine-name-input"), {
      target: { value: "寄快递提醒" },
    });
    fireEvent.change(screen.getByTestId("routine-run-at-input"), {
      target: { value: "2026-03-16T09:15" },
    });
    fireEvent.change(screen.getByTestId("routine-instruction-input"), {
      target: { value: "提醒我去寄快递。" },
    });
    fireEvent.click(screen.getByTestId("routine-submit"));
    await waitFor(() => expect(createdBodies).toHaveLength(1));
    expect(createdBodies[0]).toMatchObject({
      name: "寄快递提醒",
      scheduleType: "once",
      instruction: "提醒我去寄快递。",
    });
    expect(createdBodies[0]?.cronExpression).toBeUndefined();
  });

  it("saves anti-noise and Heartbeat settings from the real Notifications settings panel", async () => {
    const calls: Array<{ method: string; url: string; body: string }> = [];
    const notificationSettings = {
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
    let heartbeat = {
      enabled: true,
      intervalMinutes: 30,
      nextCheckAt: "2026-03-15T08:00:00.000Z",
      lastCheckedAt: null as string | null,
      updatedAt: "2026-03-15T07:00:00.000Z",
    };
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = String(input);
        const method = init?.method ?? "GET";
        const body = typeof init?.body === "string" ? init.body : "";
        calls.push({ method, url, body });
        if (url === "/api/notifications/settings" && method === "GET") {
          return jsonResponse({
            settings: notificationSettings,
            vapidPublicKey: "test-key",
          });
        }
        if (url === "/api/notifications/settings" && method === "PUT") {
          const parsed = JSON.parse(body || "{}") as Record<string, unknown>;
          return jsonResponse({
            settings: {
              ...notificationSettings,
              ...(typeof parsed.quietHoursEnabled === "boolean"
                ? { quietHoursEnabled: parsed.quietHoursEnabled }
                : {}),
              ...(typeof parsed.quietStart === "string"
                ? { quietStart: parsed.quietStart }
                : {}),
              ...(typeof parsed.quietEnd === "string"
                ? { quietEnd: parsed.quietEnd }
                : {}),
              ...(typeof parsed.dedupWindowMinutes === "number"
                ? { dedupWindowMinutes: parsed.dedupWindowMinutes }
                : {}),
            },
            vapidPublicKey: "test-key",
          });
        }
        if (url === "/api/notifications/webhooks") {
          return jsonResponse({ webhooks: [] });
        }
        if (url.startsWith("/api/notifications/logs")) {
          return jsonResponse({ logs: [] });
        }
        if (url === "/api/settings/owner") {
          return jsonResponse({
            timezone: "Asia/Shanghai",
            updatedAt: "2026-03-15T07:00:00.000Z",
          });
        }
        if (url === "/api/heartbeat/settings" && method === "GET") {
          return jsonResponse(heartbeat);
        }
        if (url === "/api/heartbeat/settings" && method === "PUT") {
          const parsed = JSON.parse(body || "{}") as {
            enabled?: boolean;
            intervalMinutes?: number;
          };
          heartbeat = {
            ...heartbeat,
            enabled: parsed.enabled ?? heartbeat.enabled,
            intervalMinutes:
              parsed.intervalMinutes ?? heartbeat.intervalMinutes,
            nextCheckAt: parsed.enabled === false ? null : heartbeat.nextCheckAt,
          };
          return jsonResponse(heartbeat);
        }
        return jsonResponse({ error: { message: "not found" } }, 404);
      }),
    );
    render(
      <LocaleProvider>
        <NotificationSettingsPanel />
      </LocaleProvider>,
    );
    await screen.findByTestId("anti-noise-settings-card");
    await screen.findByTestId("heartbeat-settings-card");
    fireEvent.click(screen.getByTestId("anti-noise-enabled"));
    fireEvent.change(screen.getByTestId("anti-noise-start"), {
      target: { value: "22:30" },
    });
    fireEvent.change(screen.getByTestId("anti-noise-end"), {
      target: { value: "07:30" },
    });
    fireEvent.change(screen.getByTestId("anti-noise-dedup"), {
      target: { value: "12" },
    });
    fireEvent.click(screen.getByTestId("anti-noise-save"));
    await waitFor(() =>
      expect(
        calls.some(
          (call) =>
            call.method === "PUT" &&
            call.url === "/api/notifications/settings" &&
            call.body.includes('"dedupWindowMinutes":12'),
        ),
      ).toBe(true),
    );

    fireEvent.change(screen.getByTestId("heartbeat-interval-input"), {
      target: { value: "45" },
    });
    fireEvent.click(screen.getByTestId("heartbeat-enabled-toggle"));
    fireEvent.click(screen.getByTestId("heartbeat-save"));
    await waitFor(() =>
      expect(
        calls.some(
          (call) =>
            call.method === "PUT" &&
            call.url === "/api/heartbeat/settings" &&
            call.body.includes('"intervalMinutes":45') &&
            call.body.includes('"enabled":false'),
        ),
      ).toBe(true),
    );
  });
});
