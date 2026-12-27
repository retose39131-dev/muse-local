import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type {
  CalendarAgendaEventDto,
  CalendarAgendaResponse,
} from "@muse/shared";
import { LocaleProvider } from "../src/lib/i18n";
import { DrawerEmailTab } from "../src/components/assistant/drawer-email-tab";
import { useCalendarAgenda } from "../src/hooks/use-calendar-agenda";
import type { EmailInboxController } from "../src/hooks/use-email-inbox";

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" },
  });
}

const EMAIL_CONTROLLER: EmailInboxController = {
  connected: true,
  loading: false,
  refreshing: false,
  error: null,
  messages: [],
  refresh: async () => undefined,
  loadMessageDetail: async () => undefined,
  cancelDetailLoad: () => undefined,
  loadingDetailId: null,
  detailError: null,
};

function CalendarAgendaHarness({
  onOpenSettings,
  onSendPrompt,
}: {
  onOpenSettings: (tab?: "connectors") => void;
  onSendPrompt: (prompt: string) => void;
}) {
  const calendarAgenda = useCalendarAgenda({ enabled: true });
  return (
    <DrawerEmailTab
      emailInbox={EMAIL_CONTROLLER}
      calendarAgenda={calendarAgenda}
      onOpenSettings={onOpenSettings}
      onSendPrompt={onSendPrompt}
    />
  );
}

function stubCalendarFetch(response: () => CalendarAgendaResponse) {
  const calls: string[] = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.startsWith("/api/connectors/calendar/events")) {
        calls.push(url);
        return jsonResponse(response());
      }
      return jsonResponse({ error: { message: "not found" } }, 404);
    }),
  );
  return calls;
}

const REDACTED_EVENT: CalendarAgendaEventDto = {
  id: "evt-redacted",
  summary: "季度计划评审",
  description:
    "议程：Q1 里程碑复盘\n登录验证码：[已脱敏验证码]\n重置链接：[已脱敏密码重置链接]",
  location: "会议室 A",
  start: "2026-12-28T09:00:00.000Z",
  end: "2026-12-28T10:30:00.000Z",
  htmlLink: "https://calendar.google.com/event?eid=evt-redacted",
  status: "confirmed",
  attendees: ["alice@example.com", "bob@example.com"],
  redacted: true,
  redactionNotice: "安全过滤：已脱敏日历日程中的敏感内容（一次性验证码、密码重置链接）。",
};

const CLEAN_EVENT: CalendarAgendaEventDto = {
  id: "evt-clean",
  summary: "团队同步",
  description: "每周同步进度",
  location: "线上会议",
  start: "2026-12-29",
  end: "2026-12-30",
  htmlLink: null,
  status: "tentative",
  attendees: [],
  redacted: false,
  redactionNotice: null,
};

beforeEach(() => {
  window.localStorage.setItem("muse.locale", "zh-CN");
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  window.localStorage.clear();
});

describe("Ticket 02 v9 Drawer Calendar agenda switcher", () => {
  it("keeps Inbox as the default view and switches to a disconnected Calendar state with a connect CTA", async () => {
    const calls = stubCalendarFetch(() => ({
      connected: false,
      accountEmail: null,
      events: [],
    }));
    const onOpenSettings = vi.fn();
    const onSendPrompt = vi.fn();
    render(
      <LocaleProvider>
        <CalendarAgendaHarness
          onOpenSettings={onOpenSettings}
          onSendPrompt={onSendPrompt}
        />
      </LocaleProvider>,
    );

    expect(screen.getByTestId("assistant-email-panel")).toBeTruthy();
    expect(
      screen.getByTestId("drawer-tools-tab-email").getAttribute("aria-selected"),
    ).toBe("true");
    expect(
      screen
        .getByTestId("drawer-tools-tab-calendar")
        .getAttribute("aria-selected"),
    ).toBe("false");
    expect(screen.queryByTestId("calendar-agenda-panel")).toBeNull();

    fireEvent.click(screen.getByTestId("drawer-tools-tab-calendar"));
    const disconnected = await screen.findByTestId(
      "calendar-agenda-disconnected",
    );
    expect(disconnected.textContent).toContain("尚未连接 Google 日历");
    expect(calls.length).toBeGreaterThanOrEqual(1);
    expect(calls[0]).toBe("/api/connectors/calendar/events");

    fireEvent.click(screen.getByTestId("calendar-agenda-connect"));
    expect(onOpenSettings).toHaveBeenCalledWith("connectors");

    fireEvent.click(screen.getByTestId("drawer-tools-tab-email"));
    expect(screen.getByTestId("assistant-email-panel")).toBeTruthy();
    expect(screen.queryByTestId("calendar-agenda-panel")).toBeNull();
  });

  it("renders agenda items, detail metadata, redaction notices and Discuss/Prepare prompts", async () => {
    const calls = stubCalendarFetch(() => ({
      connected: true,
      accountEmail: "owner@example.com",
      events: [REDACTED_EVENT, CLEAN_EVENT],
    }));
    const onOpenSettings = vi.fn();
    const onSendPrompt = vi.fn();
    render(
      <LocaleProvider>
        <CalendarAgendaHarness
          onOpenSettings={onOpenSettings}
          onSendPrompt={onSendPrompt}
        />
      </LocaleProvider>,
    );

    fireEvent.click(screen.getByTestId("drawer-tools-tab-calendar"));
    const items = await screen.findAllByTestId("calendar-agenda-item");
    expect(items).toHaveLength(2);
    expect(items[0]!.textContent).toContain("季度计划评审");
    expect(items[0]!.textContent).toContain("会议室 A");
    expect(items[0]!.textContent).toContain("2");
    expect(items[1]!.textContent).toContain("团队同步");
    expect(items[1]!.textContent).toContain("全天");
    expect(items[1]!.textContent).not.toContain("30");
    expect(items[1]!.textContent).toContain("线上会议");

    fireEvent.click(items[0]!);
    const detail = await screen.findByTestId("calendar-agenda-detail");
    expect(detail.textContent).toContain("季度计划评审");
    expect(detail.textContent).toContain("已确认");
    expect(detail.textContent).not.toContain("confirmed");
    expect(detail.textContent).toContain("会议室 A");
    expect(detail.textContent).toContain("alice@example.com");
    expect(detail.textContent).toContain("bob@example.com");
    expect(screen.getByTestId("calendar-detail-description").textContent).toContain(
      "议程：Q1 里程碑复盘",
    );
    expect(
      screen.getByTestId("calendar-detail-redacted-notice").textContent,
    ).toContain("安全过滤：已脱敏日历日程中的敏感内容");

    fireEvent.click(screen.getByTestId("calendar-detail-back"));
    await waitFor(() =>
      expect(screen.queryByTestId("calendar-agenda-detail")).toBeNull(),
    );
    expect(screen.getAllByTestId("calendar-agenda-item")).toHaveLength(2);

    fireEvent.click(screen.getAllByTestId("calendar-agenda-item")[0]!);
    await screen.findByTestId("calendar-agenda-detail");
    fireEvent.click(screen.getByTestId("calendar-detail-discuss"));
    expect(onSendPrompt).toHaveBeenCalledTimes(1);
    const discussPrompt = onSendPrompt.mock.calls[0]?.[0] as string;
    expect(discussPrompt).toContain("季度计划评审");
    expect(discussPrompt).toContain("议程：Q1 里程碑复盘");
    expect(discussPrompt).toContain("会议室 A");
    expect(discussPrompt).toContain("alice@example.com");
    expect(discussPrompt).toContain("讨论");

    fireEvent.click(screen.getByTestId("calendar-detail-prepare"));
    expect(onSendPrompt).toHaveBeenCalledTimes(2);
    const preparePrompt = onSendPrompt.mock.calls[1]?.[0] as string;
    expect(preparePrompt).toContain("季度计划评审");
    expect(preparePrompt).toContain("议程：Q1 里程碑复盘");
    expect(preparePrompt).toContain("会议室 A");
    expect(preparePrompt).toContain("alice@example.com");
    expect(preparePrompt).toContain("议程");
    expect(calls.length).toBeGreaterThanOrEqual(1);
  });

  it("refreshes the agenda and resets cleanly when the connected account switches", async () => {
    let payload: CalendarAgendaResponse = {
      connected: true,
      accountEmail: "owner@example.com",
      events: [REDACTED_EVENT],
    };
    const calls = stubCalendarFetch(() => payload);
    const onOpenSettings = vi.fn();
    const onSendPrompt = vi.fn();
    render(
      <LocaleProvider>
        <CalendarAgendaHarness
          onOpenSettings={onOpenSettings}
          onSendPrompt={onSendPrompt}
        />
      </LocaleProvider>,
    );

    fireEvent.click(screen.getByTestId("drawer-tools-tab-calendar"));
    const items = await screen.findAllByTestId("calendar-agenda-item");
    expect(items).toHaveLength(1);
    expect(items[0]!.textContent).toContain("季度计划评审");

    const callsBeforeRefresh = calls.length;
    payload = {
      connected: true,
      accountEmail: "second@example.com",
      events: [
        {
          ...CLEAN_EVENT,
          id: "evt-switched",
          summary: "账号切换后的同步",
        },
      ],
    };
    fireEvent.click(screen.getByTestId("calendar-agenda-refresh"));
    await waitFor(() =>
      expect(screen.getByTestId("calendar-agenda-item").textContent).toContain(
        "账号切换后的同步",
      ),
    );
    expect(calls.length).toBeGreaterThan(callsBeforeRefresh);
    expect(screen.queryByText("季度计划评审")).toBeNull();
  });
});
