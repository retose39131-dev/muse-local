import { useEffect, useState } from "react";
import type { CalendarAgendaEventDto } from "@muse/shared";
import { CalendarDays, RefreshCw } from "lucide-react";
import { formatCalendarTimeRange } from "../../lib/calendar-agenda";
import type { Locale } from "../../lib/i18n";
import { AlertBanner } from "../ui/alert-banner";
import { Badge } from "../ui/badge";
import { Button } from "../ui/button";
import { EmptyState } from "../ui/empty-state";
import { Spinner } from "../ui/spinner";
import {
  CalendarEventDetail,
  type CalendarEventDetailProps,
} from "./calendar-event-detail";

export { CalendarEventDetail, type CalendarEventDetailProps };

export interface CalendarAgendaPanelProps {
  title: string;
  loading?: boolean;
  refreshing?: boolean;
  connected?: boolean;
  events?: CalendarAgendaEventDto[];
  selectedId?: string | null;
  locale?: Locale;
  timeZone?: string;
  error?: string | null;
  loadingLabel?: string;
  refreshLabel?: string;
  emptyTitle?: string;
  emptyDescription?: string;
  connectLabel?: string;
  backLabel?: string;
  discussLabel?: string;
  prepareLabel?: string;
  untitledLabel?: string;
  noDescriptionLabel?: string;
  noAttendeesLabel?: string;
  attendeesLabel?: string;
  locationLabel?: string;
  descriptionLabel?: string;
  redactedNoticeFallbackLabel?: string;
  formatAttendeeCount?: (count: number) => string;
  formatStatus?: (status: string) => string;
  onRefresh?: () => void;
  onConnect?: () => void;
  onSelectEvent?: (event: CalendarAgendaEventDto) => void;
  onBack?: () => void;
  onDiscuss?: (event: CalendarAgendaEventDto) => void;
  onPrepareAgenda?: (event: CalendarAgendaEventDto) => void;
}

export function CalendarAgendaPanel({
  title,
  loading = false,
  refreshing = false,
  connected = true,
  events = [],
  selectedId,
  locale,
  timeZone,
  error,
  loadingLabel = "Loading calendar…",
  refreshLabel = "Refresh agenda",
  emptyTitle = "No upcoming events",
  emptyDescription,
  connectLabel = "Connect Calendar",
  backLabel = "Back",
  discussLabel = "Discuss with Muse",
  prepareLabel = "Prepare agenda",
  untitledLabel = "Untitled event",
  noDescriptionLabel = "No description provided.",
  noAttendeesLabel = "None",
  attendeesLabel = "Attendees",
  locationLabel = "Location",
  descriptionLabel = "Description",
  redactedNoticeFallbackLabel = "Sentinel redacted sensitive content from this event.",
  formatAttendeeCount = (count) => `${count} attendees`,
  formatStatus,
  onRefresh,
  onConnect,
  onSelectEvent,
  onBack,
  onDiscuss,
  onPrepareAgenda,
}: CalendarAgendaPanelProps) {
  const [internalSelectedId, setInternalSelectedId] = useState<string | null>(
    null,
  );
  const selectionControlled = selectedId !== undefined;
  const activeSelectedId = selectionControlled ? selectedId : internalSelectedId;
  const selectedEvent = connected
    ? events.find((event) => event.id === activeSelectedId) ?? null
    : null;

  useEffect(() => {
    if (selectionControlled || internalSelectedId === null) return;
    if (!connected || !events.some((event) => event.id === internalSelectedId)) {
      setInternalSelectedId(null);
    }
  }, [connected, events, internalSelectedId, selectionControlled]);

  const handleSelectEvent = (event: CalendarAgendaEventDto) => {
    if (!selectionControlled) setInternalSelectedId(event.id);
    onSelectEvent?.(event);
  };

  const handleBack = () => {
    if (!selectionControlled) setInternalSelectedId(null);
    onBack?.();
  };

  return (
    <section data-testid="calendar-agenda-panel" className="flex flex-col">
      <div className="flex items-center gap-1.5">
        <h3 className="text-title-3-medium text-text-primary">{title}</h3>
        {onRefresh ? (
          <Button
            type="button"
            variant="ghost"
            size="sm"
            className="ml-auto"
            data-testid="calendar-agenda-refresh"
            aria-busy={refreshing}
            disabled={refreshing || loading}
            onClick={onRefresh}
          >
            {refreshing ? (
              <Spinner data-icon="inline-start" />
            ) : (
              <RefreshCw data-icon="inline-start" />
            )}
            {refreshLabel}
          </Button>
        ) : null}
      </div>

      {error ? (
        <AlertBanner tone="error" testId="calendar-agenda-error" className="mt-3">
          {error}
        </AlertBanner>
      ) : null}

      {loading ? (
        <div
          data-testid="calendar-agenda-loading"
          className="mt-4 flex items-center gap-2 text-caption-1 text-text-secondary"
        >
          <Spinner size="sm" />
          <span>{loadingLabel}</span>
        </div>
      ) : !connected ? (
        <EmptyState
          testId="calendar-agenda-disconnected"
          icon={CalendarDays}
          title={emptyTitle}
          description={emptyDescription}
          action={
            onConnect ? (
              <Button
                type="button"
                size="sm"
                data-testid="calendar-agenda-connect"
                onClick={onConnect}
              >
                {connectLabel}
              </Button>
            ) : undefined
          }
        />
      ) : selectedEvent ? (
        <CalendarEventDetail
          event={selectedEvent}
          locale={locale}
          timeZone={timeZone}
          backLabel={backLabel}
          discussLabel={discussLabel}
          prepareLabel={prepareLabel}
          untitledLabel={untitledLabel}
          noDescriptionLabel={noDescriptionLabel}
          noAttendeesLabel={noAttendeesLabel}
          attendeesLabel={attendeesLabel}
          locationLabel={locationLabel}
          descriptionLabel={descriptionLabel}
          redactedNoticeFallbackLabel={redactedNoticeFallbackLabel}
          formatStatus={formatStatus}
          onBack={handleBack}
          onDiscuss={onDiscuss}
          onPrepareAgenda={onPrepareAgenda}
        />
      ) : events.length === 0 ? (
        <EmptyState
          testId="calendar-agenda-empty"
          icon={CalendarDays}
          title={emptyTitle}
          description={emptyDescription}
          className="py-8"
        />
      ) : (
        <ul className="mt-3 flex flex-col gap-0.5">
          {events.map((event, index) => (
            <li key={`${event.id || "event"}-${index}`}>
              <button
                type="button"
                data-testid="calendar-agenda-item"
                onClick={() => handleSelectEvent(event)}
                className="flex w-full flex-col gap-1 rounded-10 p-2 text-left transition-colors duration-150 hover:bg-fill-secondary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
              >
                <span className="flex items-start justify-between gap-2">
                  <span className="min-w-0 flex-1 truncate text-footnote-medium text-text-primary">
                    {event.summary || untitledLabel}
                  </span>
                  {event.attendees.length > 0 ? (
                    <Badge
                      tone="neutral"
                      size="sm"
                      data-testid="calendar-agenda-attendee-count"
                    >
                      {formatAttendeeCount(event.attendees.length)}
                    </Badge>
                  ) : null}
                </span>
                <span className="truncate text-caption-1 text-text-secondary">
                  {formatCalendarTimeRange(
                    event.start,
                    event.end,
                    locale,
                    timeZone,
                  )}
                </span>
                {event.location ? (
                  <span className="truncate text-caption-1 text-text-secondary">
                    {event.location}
                  </span>
                ) : null}
              </button>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
