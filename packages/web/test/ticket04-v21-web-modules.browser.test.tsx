import { useState, type FormEvent } from "react";
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { CalendarAgendaEventDto, WebhookDto } from "@muse/shared";
import {
  CalendarAgendaPanel,
  CalendarEventDetail,
} from "../src/components/common/calendar-agenda-panel";
import { CalendarEventDetail as ExtractedCalendarEventDetail } from "../src/components/common/calendar-event-detail";
import {
  WebhookForm,
  WebhookListItem,
  WebhookSectionCard,
  type WebhookActionsModel,
  type WebhookFormModel,
} from "../src/components/notifications/webhook-section-card";
import { WebhookForm as ExtractedWebhookForm } from "../src/components/notifications/webhook-form";
import { WebhookListItem as ExtractedWebhookListItem } from "../src/components/notifications/webhook-list-item";
import { LocaleProvider } from "../src/lib/i18n";

const REDACTED_EVENT: CalendarAgendaEventDto = {
  id: "evt-1",
  summary: "Quarterly Planning",
  description: "Review milestones and action items.",
  location: "Room A",
  start: "2026-12-29T09:00:00.000Z",
  end: "2026-12-29T10:30:00.000Z",
  htmlLink: "https://calendar.google.com/event?eid=evt-1",
  status: "confirmed",
  attendees: ["alice@example.com", "bob@example.com"],
  redacted: true,
  redactionNotice: "Sentinel removed sensitive invite fields.",
};

const MINIMAL_REDACTED_EVENT: CalendarAgendaEventDto = {
  id: "evt-2",
  summary: "",
  description: null,
  location: null,
  start: "2026-12-30",
  end: "2026-12-31",
  htmlLink: null,
  status: null,
  attendees: [],
  redacted: true,
  redactionNotice: null,
};

function assertCleanInlineStartIcon(
  button: HTMLElement,
  { spinning }: { spinning: boolean },
) {
  const icon = button.querySelector('svg[data-icon="inline-start"]');
  expect(
    icon,
    `${button.getAttribute("data-testid") ?? button.textContent} should render svg[data-icon="inline-start"]`,
  ).toBeTruthy();
  const className = icon?.getAttribute("class") ?? "";
  expect(className).not.toContain("size-3.5");
  expect(className).not.toContain("size-4");
  if (spinning) {
    expect(className).toContain("animate-spin");
  } else {
    expect(className).not.toContain("animate-spin");
  }
}

beforeEach(() => {
  window.localStorage.setItem("muse.locale", "en");
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  window.localStorage.clear();
});

describe("Ticket 04 v21 CalendarAgendaPanel & CalendarEventDetail", () => {
  it("re-exports CalendarEventDetail identically from calendar-agenda-panel", () => {
    expect(CalendarEventDetail).toBe(ExtractedCalendarEventDetail);
  });

  it("renders list items, refresh busy state with clean inline Spinner, and navigates list to detail actions", async () => {
    const onRefresh = vi.fn();
    const onBack = vi.fn();
    const onDiscuss = vi.fn();
    const onPrepareAgenda = vi.fn();

    const { rerender } = render(
      <LocaleProvider>
        <CalendarAgendaPanel
          title="Upcoming agenda"
          events={[REDACTED_EVENT, MINIMAL_REDACTED_EVENT]}
          locale="en"
          timeZone="UTC"
          formatStatus={(status) => `Status:${status}`}
          onRefresh={onRefresh}
          onBack={onBack}
          onDiscuss={onDiscuss}
          onPrepareAgenda={onPrepareAgenda}
        />
      </LocaleProvider>,
    );

    expect(screen.getByTestId("calendar-agenda-panel")).toBeTruthy();
    const refreshBtn = screen.getByTestId("calendar-agenda-refresh") as HTMLButtonElement;
    expect(refreshBtn.disabled).toBe(false);
    expect(refreshBtn.getAttribute("aria-busy")).toBe("false");
    assertCleanInlineStartIcon(refreshBtn, { spinning: false });
    fireEvent.click(refreshBtn);
    expect(onRefresh).toHaveBeenCalledTimes(1);

    const items = screen.getAllByTestId("calendar-agenda-item");
    expect(items).toHaveLength(2);
    expect(items[0]?.textContent).toContain("Quarterly Planning");
    expect(items[0]?.textContent).toContain("Room A");
    expect(
      screen.getByTestId("calendar-agenda-attendee-count").textContent,
    ).toContain("2 attendees");
    expect(items[1]?.textContent).toContain("Untitled event");

    rerender(
      <LocaleProvider>
        <CalendarAgendaPanel
          title="Upcoming agenda"
          refreshing={true}
          events={[REDACTED_EVENT, MINIMAL_REDACTED_EVENT]}
          locale="en"
          timeZone="UTC"
          formatStatus={(status) => `Status:${status}`}
          onRefresh={onRefresh}
          onBack={onBack}
          onDiscuss={onDiscuss}
          onPrepareAgenda={onPrepareAgenda}
        />
      </LocaleProvider>,
    );

    const busyRefresh = screen.getByTestId("calendar-agenda-refresh") as HTMLButtonElement;
    expect(busyRefresh.disabled).toBe(true);
    expect(busyRefresh.getAttribute("aria-busy")).toBe("true");
    assertCleanInlineStartIcon(busyRefresh, { spinning: true });

    // Open rich redacted event detail
    fireEvent.click(screen.getAllByTestId("calendar-agenda-item")[0]!);
    expect(await screen.findByTestId("calendar-agenda-detail")).toBeTruthy();
    expect(screen.getByTestId("calendar-detail-summary").textContent).toBe(
      "Quarterly Planning",
    );
    expect(screen.getByTestId("calendar-agenda-detail").textContent).toContain(
      "Status:confirmed",
    );
    expect(screen.getByTestId("calendar-detail-time").textContent).toContain(
      "09:00",
    );
    expect(screen.getByTestId("calendar-detail-location").textContent).toContain(
      "Room A",
    );
    expect(
      screen.getByTestId("calendar-detail-redacted-notice").textContent,
    ).toContain("Sentinel removed sensitive invite fields.");
    expect(screen.getByTestId("calendar-detail-attendees").textContent).toContain(
      "alice@example.com",
    );
    expect(screen.getByTestId("calendar-detail-description").textContent).toBe(
      "Review milestones and action items.",
    );

    const discussBtn = screen.getByTestId("calendar-detail-discuss");
    const prepareBtn = screen.getByTestId("calendar-detail-prepare");
    const backBtn = screen.getByTestId("calendar-detail-back");
    assertCleanInlineStartIcon(discussBtn, { spinning: false });
    assertCleanInlineStartIcon(prepareBtn, { spinning: false });
    assertCleanInlineStartIcon(backBtn, { spinning: false });

    fireEvent.click(discussBtn);
    expect(onDiscuss).toHaveBeenCalledWith(REDACTED_EVENT);
    fireEvent.click(prepareBtn);
    expect(onPrepareAgenda).toHaveBeenCalledWith(REDACTED_EVENT);
    fireEvent.click(backBtn);
    expect(onBack).toHaveBeenCalledTimes(1);
    await waitFor(() =>
      expect(screen.queryByTestId("calendar-agenda-detail")).toBeNull(),
    );

    // Open minimal redacted event detail to verify fallback labels
    fireEvent.click(screen.getAllByTestId("calendar-agenda-item")[1]!);
    await screen.findByTestId("calendar-agenda-detail");
    expect(screen.getByTestId("calendar-detail-summary").textContent).toBe(
      "Untitled event",
    );
    expect(screen.queryByTestId("calendar-detail-location")).toBeNull();
    expect(
      screen.getByTestId("calendar-detail-redacted-notice").textContent,
    ).toContain("Sentinel redacted sensitive content from this event.");
    expect(screen.queryByTestId("calendar-detail-attendees")).toBeNull();
    expect(screen.getByTestId("calendar-agenda-detail").textContent).toContain(
      "None",
    );
    expect(screen.getByTestId("calendar-detail-description").textContent).toBe(
      "No description provided.",
    );
  });

  it("handles loading, error, disconnected, empty, and auto-deselect states", async () => {
    const onConnect = vi.fn();
    const { rerender } = render(
      <LocaleProvider>
        <CalendarAgendaPanel
          title="Upcoming agenda"
          loading={true}
          error="Fetch failed"
          events={[]}
          onConnect={onConnect}
        />
      </LocaleProvider>,
    );

    expect(screen.getByTestId("calendar-agenda-error").textContent).toContain(
      "Fetch failed",
    );
    expect(screen.getByTestId("calendar-agenda-loading")).toBeTruthy();

    rerender(
      <LocaleProvider>
        <CalendarAgendaPanel
          title="Upcoming agenda"
          connected={false}
          events={[REDACTED_EVENT]}
          onConnect={onConnect}
        />
      </LocaleProvider>,
    );
    expect(screen.getByTestId("calendar-agenda-disconnected")).toBeTruthy();
    fireEvent.click(screen.getByTestId("calendar-agenda-connect"));
    expect(onConnect).toHaveBeenCalledTimes(1);

    rerender(
      <LocaleProvider>
        <CalendarAgendaPanel
          title="Upcoming agenda"
          connected={true}
          events={[]}
        />
      </LocaleProvider>,
    );
    expect(screen.getByTestId("calendar-agenda-empty")).toBeTruthy();

    rerender(
      <LocaleProvider>
        <CalendarAgendaPanel
          title="Upcoming agenda"
          connected={true}
          events={[REDACTED_EVENT]}
        />
      </LocaleProvider>,
    );
    fireEvent.click(screen.getByTestId("calendar-agenda-item"));
    await screen.findByTestId("calendar-agenda-detail");

    // Removing the selected event auto-deselects back to the list/empty state.
    rerender(
      <LocaleProvider>
        <CalendarAgendaPanel
          title="Upcoming agenda"
          connected={true}
          events={[MINIMAL_REDACTED_EVENT]}
        />
      </LocaleProvider>,
    );
    await waitFor(() =>
      expect(screen.queryByTestId("calendar-agenda-detail")).toBeNull(),
    );
    expect(screen.getAllByTestId("calendar-agenda-item")).toHaveLength(1);

    // Disconnecting after re-selecting also clears internal selection.
    fireEvent.click(screen.getByTestId("calendar-agenda-item"));
    await screen.findByTestId("calendar-agenda-detail");
    rerender(
      <LocaleProvider>
        <CalendarAgendaPanel
          title="Upcoming agenda"
          connected={false}
          events={[MINIMAL_REDACTED_EVENT]}
        />
      </LocaleProvider>,
    );
    expect(screen.getByTestId("calendar-agenda-disconnected")).toBeTruthy();
    rerender(
      <LocaleProvider>
        <CalendarAgendaPanel
          title="Upcoming agenda"
          connected={true}
          events={[MINIMAL_REDACTED_EVENT]}
        />
      </LocaleProvider>,
    );
    await waitFor(() =>
      expect(screen.queryByTestId("calendar-agenda-detail")).toBeNull(),
    );
  });
});

const WEBHOOK_ACTIVE: WebhookDto = {
  id: "wh-1",
  name: "Bark phone",
  url: "https://hooks.example/bark",
  enabled: true,
  template: '{"title":"{{title}}"}',
  headerNames: ["Authorization", "X-Trace"],
  createdAt: "2026-12-29T00:00:00.000Z",
  updatedAt: "2026-12-29T00:00:00.000Z",
};

const WEBHOOK_PAUSED: WebhookDto = {
  id: "wh-2",
  name: "Backup hook",
  url: "https://hooks.example/backup",
  enabled: false,
  template: null,
  headerNames: [],
  createdAt: "2026-12-29T00:00:00.000Z",
  updatedAt: "2026-12-29T00:00:00.000Z",
};

function WebhookControlledHarness({
  webhooks = [WEBHOOK_ACTIVE, WEBHOOK_PAUSED],
  busy = null,
  onSubmit = vi.fn((event: FormEvent<HTMLFormElement>) => event.preventDefault()),
  onToggle = vi.fn(),
  onTest = vi.fn(),
  onDelete = vi.fn(),
}: {
  webhooks?: WebhookDto[];
  busy?: string | null;
  onSubmit?: (event: FormEvent<HTMLFormElement>) => void;
  onToggle?: (webhook: WebhookDto) => void;
  onTest?: (webhook: WebhookDto) => void;
  onDelete?: (webhook: WebhookDto) => void;
}) {
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editingHeaderNames, setEditingHeaderNames] = useState<string[]>([]);
  const [name, setName] = useState("");
  const [url, setUrl] = useState("");
  const [template, setTemplate] = useState("");
  const [headersText, setHeadersText] = useState("");
  const [clearHeaders, setClearHeaders] = useState(false);

  const form: WebhookFormModel = {
    editingId,
    editingHeaderNames,
    name,
    onNameChange: setName,
    url,
    onUrlChange: setUrl,
    template,
    onTemplateChange: setTemplate,
    headersText,
    onHeadersTextChange: (value) => {
      setHeadersText(value);
      if (value.trim().length > 0) setClearHeaders(false);
    },
    clearHeaders,
    onClearHeadersChange: setClearHeaders,
  };

  const actions: WebhookActionsModel = {
    onSubmit,
    onEdit: (webhook) => {
      setEditingId(webhook.id);
      setEditingHeaderNames(webhook.headerNames);
      setName(webhook.name);
      setUrl(webhook.url);
      setTemplate(webhook.template ?? "");
      setHeadersText("");
      setClearHeaders(false);
    },
    onCancelEdit: () => {
      setEditingId(null);
      setEditingHeaderNames([]);
      setName("");
      setUrl("");
      setTemplate("");
      setHeadersText("");
      setClearHeaders(false);
    },
    onToggle,
    onTest,
    onDelete,
  };

  return (
    <WebhookSectionCard
      webhooks={webhooks}
      busy={busy}
      form={form}
      actions={actions}
    />
  );
}

describe("Ticket 04 v21 WebhookSectionCard, WebhookForm & WebhookListItem", () => {
  it("re-exports WebhookForm and WebhookListItem identically", () => {
    expect(WebhookForm).toBe(ExtractedWebhookForm);
    expect(WebhookListItem).toBe(ExtractedWebhookListItem);
  });

  it("supports create, edit, clear-headers toggle, list actions, and clean busy spinners", async () => {
    const onSubmit = vi.fn((event: FormEvent<HTMLFormElement>) =>
      event.preventDefault(),
    );
    const onToggle = vi.fn();
    const onTest = vi.fn();
    const onDelete = vi.fn();

    const { rerender } = render(
      <LocaleProvider>
        <WebhookControlledHarness
          onSubmit={onSubmit}
          onToggle={onToggle}
          onTest={onTest}
          onDelete={onDelete}
        />
      </LocaleProvider>,
    );

    // Create mode
    const form = screen.getByTestId("webhook-form");
    expect(form.getAttribute("data-editing")).toBe("false");
    const submitBtn = screen.getByTestId("webhook-submit");
    expect(submitBtn.textContent).toContain("Add webhook");
    assertCleanInlineStartIcon(submitBtn, { spinning: false });

    fireEvent.change(screen.getByTestId("webhook-name-input"), {
      target: { value: "New hook" },
    });
    fireEvent.change(screen.getByTestId("webhook-url-input"), {
      target: { value: "https://hooks.example/new" },
    });
    fireEvent.change(screen.getByTestId("webhook-template-input"), {
      target: { value: '{"msg":"{{body}}"}' },
    });
    fireEvent.change(screen.getByTestId("webhook-headers-input"), {
      target: { value: "Authorization: Bearer abc" },
    });
    fireEvent.submit(form);
    expect(onSubmit).toHaveBeenCalledTimes(1);

    // List items render active + paused states and dispatch callbacks with exact DTOs
    const cards = screen.getAllByTestId("webhook-card");
    expect(cards).toHaveLength(2);
    expect(cards[0]?.getAttribute("data-webhook-id")).toBe("wh-1");
    expect(cards[0]?.getAttribute("data-enabled")).toBe("true");
    expect(cards[0]?.textContent).toContain("Authorization, X-Trace");
    expect(cards[1]?.getAttribute("data-webhook-id")).toBe("wh-2");
    expect(cards[1]?.getAttribute("data-enabled")).toBe("false");
    expect(cards[1]?.textContent).toContain("Paused");

    const firstCard = within(cards[0]!);
    fireEvent.click(firstCard.getByTestId("webhook-test"));
    expect(onTest).toHaveBeenCalledWith(WEBHOOK_ACTIVE);
    fireEvent.click(firstCard.getByTestId("webhook-toggle"));
    expect(onToggle).toHaveBeenCalledWith(WEBHOOK_ACTIVE);
    fireEvent.click(firstCard.getByTestId("webhook-delete"));
    expect(onDelete).toHaveBeenCalledWith(WEBHOOK_ACTIVE);

    // Edit mode + clear-headers checkbox disabled when replacement headers typed
    fireEvent.click(firstCard.getByTestId("webhook-edit"));
    await waitFor(() =>
      expect(form.getAttribute("data-editing")).toBe("true"),
    );
    expect(
      screen.getByText(
        "Saved Vault headers: Authorization, X-Trace — leave blank to keep them.",
      ),
    ).toBeTruthy();
    const clearCheckbox = screen.getByTestId("webhook-clear-headers");
    expect(clearCheckbox.getAttribute("aria-checked")).toBe("false");
    fireEvent.click(clearCheckbox);
    await waitFor(() =>
      expect(clearCheckbox.getAttribute("aria-checked")).toBe("true"),
    );
    fireEvent.change(screen.getByTestId("webhook-headers-input"), {
      target: { value: "X-Override: token" },
    });
    await waitFor(() => {
      expect(clearCheckbox.getAttribute("aria-checked")).toBe("false");
      expect(clearCheckbox.hasAttribute("disabled")).toBe(true);
    });
    fireEvent.click(screen.getByTestId("webhook-edit-cancel"));
    await waitFor(() =>
      expect(form.getAttribute("data-editing")).toBe("false"),
    );

    // Test busy state adds aria-busy and clean inline Spinner on webhook-test
    rerender(
      <LocaleProvider>
        <WebhookControlledHarness busy="test-wh-1" />
      </LocaleProvider>,
    );
    const firstBusyCard = within(screen.getAllByTestId("webhook-card")[0]!);
    const busyTestBtn = firstBusyCard.getByTestId(
      "webhook-test",
    ) as HTMLButtonElement;
    expect(busyTestBtn.disabled).toBe(true);
    expect(busyTestBtn.getAttribute("aria-busy")).toBe("true");
    assertCleanInlineStartIcon(busyTestBtn, { spinning: true });

    // Create busy state adds aria-busy on form and clean inline Spinner on submit
    rerender(
      <LocaleProvider>
        <WebhookControlledHarness busy="create-webhook" />
      </LocaleProvider>,
    );
    expect(screen.getByTestId("webhook-form").getAttribute("aria-busy")).toBe(
      "true",
    );
    assertCleanInlineStartIcon(screen.getByTestId("webhook-submit"), {
      spinning: true,
    });
  });
});
