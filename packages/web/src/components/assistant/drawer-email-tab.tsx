import { useState } from "react";
import { CalendarDays, Mail } from "lucide-react";
import type { CalendarAgendaEventDto } from "@muse/shared";
import type { CalendarAgendaController } from "../../hooks/use-calendar-agenda";
import type { EmailInboxController } from "../../hooks/use-email-inbox";
import {
  buildEmailDiscussPrompt,
  buildEmailDraftReplyPrompt,
} from "../../hooks/use-drawer-email";
import type { EmailInboxItem } from "../../lib/email-inbox";
import { formatCalendarTimeRange } from "../../lib/calendar-agenda";
import { useI18n } from "../../lib/i18n";
import { CalendarAgendaPanel } from "../common/calendar-agenda-panel";
import { EmailInboxPanel } from "../common/email-inbox-panel";
import { SegmentedControl, type SegmentedOption } from "../ui/segmented-control";

type DrawerToolsView = "email" | "calendar";

const DISCONNECTED_CALENDAR_AGENDA: CalendarAgendaController = {
  loading: false,
  refreshing: false,
  connected: false,
  accountEmail: null,
  events: [],
  error: null,
  refresh: async () => undefined,
};

export interface DrawerEmailTabProps {
  emailInbox: EmailInboxController;
  calendarAgenda?: CalendarAgendaController;
  ownerTimezone?: string;
  onOpenSettings?: (tab?: "connectors") => void;
  onSendPrompt?: (prompt: string) => void;
  onDiscussEmail?: (item: EmailInboxItem) => void;
  onDraftReplyEmail?: (item: EmailInboxItem) => void;
}

export function DrawerEmailTab({
  emailInbox,
  calendarAgenda = DISCONNECTED_CALENDAR_AGENDA,
  ownerTimezone,
  onOpenSettings,
  onSendPrompt,
  onDiscussEmail,
  onDraftReplyEmail,
}: DrawerEmailTabProps) {
  const { t, locale } = useI18n();
  const [view, setView] = useState<DrawerToolsView>("email");
  const [selectedId, setSelectedId] = useState<string | null>(null);

  const viewOptions: Array<SegmentedOption<DrawerToolsView>> = [
    {
      id: "email",
      label: t("Inbox"),
      icon: Mail,
      testId: "drawer-tools-tab-email",
    },
    {
      id: "calendar",
      label: t("Calendar"),
      icon: CalendarDays,
      testId: "drawer-tools-tab-calendar",
    },
  ];

  const sendCalendarPrompt = (
    event: CalendarAgendaEventDto,
    mode: "discuss" | "prepare",
  ) => {
    const timeRange =
      formatCalendarTimeRange(event.start, event.end, locale, ownerTimezone) ||
      t("Time not specified");
    const vars = {
      summary: event.summary || t("Untitled event"),
      timeRange,
      location: event.location || t("None"),
      attendees: event.attendees.join(", ") || t("None"),
      description: event.description || t("No description provided."),
    };
    onSendPrompt?.(
      mode === "discuss"
        ? t(
            "Help me review and discuss this calendar event: {summary}\nWhen: {timeRange}\nLocation: {location}\nAttendees: {attendees}\n\n{description}",
            vars,
          )
        : t(
            "Help me prepare a meeting agenda for this calendar event: {summary}\nWhen: {timeRange}\nLocation: {location}\nAttendees: {attendees}\n\n{description}",
            vars,
          ),
    );
  };

  return (
    <div data-testid="assistant-email-panel" className="flex flex-col gap-3">
      <SegmentedControl
        options={viewOptions}
        value={view}
        onChange={setView}
        ariaLabel={t("Email and tools")}
        testId="drawer-tools-switcher"
        size="sm"
      />
      {view === "email" ? (
        <EmailInboxPanel
          title={t("Inbox")}
          settingsLabel={t("Email settings")}
          loading={emailInbox.loading}
          refreshing={emailInbox.refreshing}
          connected={emailInbox.connected}
          items={emailInbox.messages}
          selectedId={selectedId}
          detailLoading={
            selectedId !== null && emailInbox.loadingDetailId === selectedId
          }
          detailError={emailInbox.detailError}
          detailLoadingLabel={t("Loading email body…")}
          detailErrorLabel={t(
            "Unable to load full email. Showing the preview instead.",
          )}
          redactedNoticeFallbackLabel={t(
            "Sentinel redacted sensitive content from this email.",
          )}
          recipientsLabel={t("Recipients")}
          ccLabel={t("Cc")}
          error={emailInbox.error}
          emptyTitle={
            emailInbox.error
              ? t("Unable to load Gmail inbox")
              : emailInbox.connected
                ? t("No messages yet")
                : t("Gmail inbox not connected")
          }
          emptyDescription={t(
            "Connect Gmail to see recent messages here and click one to discuss it with Muse.",
          )}
          connectLabel={t("Connect Gmail")}
          backLabel={t("Back to inbox")}
          discussLabel={t("Discuss with Muse")}
          draftReplyLabel={t("Draft reply")}
          refreshLabel={t("Refresh inbox")}
          onRefresh={() => {
            void emailInbox.refresh();
            if (selectedId) {
              void emailInbox.loadMessageDetail(selectedId, { force: true });
            }
          }}
          onConnect={() => onOpenSettings?.("connectors")}
          onOpenSettings={() => onOpenSettings?.("connectors")}
          onSelectItem={(item) => {
            setSelectedId(item.id);
            void emailInbox.loadMessageDetail(item.id);
          }}
          onBack={() => {
            emailInbox.cancelDetailLoad?.();
            setSelectedId(null);
          }}
          onDiscuss={(item) => {
            if (onDiscussEmail) {
              onDiscussEmail(item);
              return;
            }
            if (onSendPrompt) {
              onSendPrompt(buildEmailDiscussPrompt(t, item));
            }
          }}
          onDraftReply={(item) => {
            if (onDraftReplyEmail) {
              onDraftReplyEmail(item);
              return;
            }
            if (onSendPrompt) {
              onSendPrompt(buildEmailDraftReplyPrompt(t, item));
            }
          }}
        />
      ) : (
        <CalendarAgendaPanel
          title={t("Upcoming agenda")}
          loading={calendarAgenda.loading}
          refreshing={calendarAgenda.refreshing}
          connected={calendarAgenda.connected}
          events={calendarAgenda.events}
          locale={locale}
          timeZone={ownerTimezone}
          error={calendarAgenda.error}
          loadingLabel={t("Loading calendar…")}
          refreshLabel={t("Refresh agenda")}
          emptyTitle={
            calendarAgenda.error
              ? t("Unable to load calendar agenda")
              : calendarAgenda.connected
                ? t("No upcoming events")
                : t("Calendar not connected")
          }
          emptyDescription={t(
            "Connect Google Calendar to see upcoming events here and discuss or prepare agendas with Muse.",
          )}
          connectLabel={t("Connect Calendar")}
          backLabel={t("Back to agenda")}
          discussLabel={t("Discuss with Muse")}
          prepareLabel={t("Prepare agenda")}
          untitledLabel={t("Untitled event")}
          noDescriptionLabel={t("No description provided.")}
          noAttendeesLabel={t("None")}
          attendeesLabel={t("Attendees")}
          locationLabel={t("Location")}
          descriptionLabel={t("Description")}
          redactedNoticeFallbackLabel={t(
            "Sentinel redacted sensitive content from this event.",
          )}
          formatAttendeeCount={(count) =>
            t("{count} attendees", { count })
          }
          formatStatus={(status) => {
            switch (status.toLowerCase()) {
              case "confirmed":
                return t("confirmed");
              case "tentative":
                return t("tentative");
              case "cancelled":
                return t("cancelled");
              default:
                return status;
            }
          }}
          onRefresh={() => {
            void calendarAgenda.refresh();
          }}
          onConnect={() => onOpenSettings?.("connectors")}
          onDiscuss={(event) => sendCalendarPrompt(event, "discuss")}
          onPrepareAgenda={(event) => sendCalendarPrompt(event, "prepare")}
        />
      )}
    </div>
  );
}
