import { useEffect, useState } from "react";
import type { CalendarAgendaEventDto } from "@muse/shared";
import { ArrowLeft, CalendarDays, ClipboardList, MessageSquare, RefreshCw } from "lucide-react";
import { formatCalendarTimeRange } from "../../lib/calendar-agenda";
import type { Locale } from "../../lib/i18n";
import { AlertBanner } from "../ui/alert-banner";
import { Badge } from "../ui/badge";
import { Button } from "../ui/button";
import { EmptyState } from "../ui/empty-state";
import { Spinner } from "../ui/spinner";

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
            disabled={refreshing || loading}
            onClick={onRefresh}
          >
            <RefreshCw data-icon="inline-start" />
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
        <div
          data-testid="calendar-agenda-detail"
          className="mt-3 flex flex-col gap-3"
        >
          <div>
            <Button
              type="button"
              variant="ghost"
              size="sm"
              data-testid="calendar-detail-back"
              className="-ml-2"
              onClick={handleBack}
            >
              <ArrowLeft data-icon="inline-start" />
              {backLabel}
            </Button>
          </div>

          <div className="flex flex-col gap-1.5">
            <div className="flex items-start justify-between gap-2">
              <h4
                data-testid="calendar-detail-summary"
                className="min-w-0 flex-1 text-subheadline-medium text-text-primary"
              >
                {selectedEvent.summary || untitledLabel}
              </h4>
              {selectedEvent.status ? (
                <Badge tone="outline" size="sm">
                  {formatStatus
                    ? formatStatus(selectedEvent.status)
                    : selectedEvent.status}
                </Badge>
              ) : null}
            </div>
            <p
              data-testid="calendar-detail-time"
              className="text-caption-1 text-text-secondary"
            >
              {formatCalendarTimeRange(
                selectedEvent.start,
                selectedEvent.end,
                locale,
                timeZone,
              )}
            </p>
            {selectedEvent.location ? (
              <p
                data-testid="calendar-detail-location"
                className="break-words text-caption-1 text-text-secondary"
              >
                {locationLabel}: {selectedEvent.location}
              </p>
            ) : null}
          </div>

          {selectedEvent.redacted ? (
            <AlertBanner tone="info" testId="calendar-detail-redacted-notice">
              {selectedEvent.redactionNotice || redactedNoticeFallbackLabel}
            </AlertBanner>
          ) : null}

          <div className="flex flex-col gap-1">
            <span className="text-caption-2 font-medium text-text-tertiary">
              {attendeesLabel}
            </span>
            {selectedEvent.attendees.length > 0 ? (
              <ul
                data-testid="calendar-detail-attendees"
                className="flex flex-wrap gap-1"
              >
                {selectedEvent.attendees.map((attendee, index) => (
                  <li key={`${attendee}-${index}`}>
                    <Badge tone="neutral" size="sm">
                      {attendee}
                    </Badge>
                  </li>
                ))}
              </ul>
            ) : (
              <span className="text-caption-1 text-text-secondary">
                {noAttendeesLabel}
              </span>
            )}
          </div>

          <div className="flex flex-col gap-1">
            <span className="text-caption-2 font-medium text-text-tertiary">
              {descriptionLabel}
            </span>
            <p
              data-testid="calendar-detail-description"
              className="whitespace-pre-wrap break-words text-footnote leading-5 text-text-secondary"
            >
              {selectedEvent.description || noDescriptionLabel}
            </p>
          </div>

          <div className="flex flex-wrap gap-2">
            <Button
              type="button"
              size="sm"
              data-testid="calendar-detail-discuss"
              onClick={() => onDiscuss?.(selectedEvent)}
            >
              <MessageSquare data-icon="inline-start" />
              {discussLabel}
            </Button>
            <Button
              type="button"
              variant="secondary"
              size="sm"
              data-testid="calendar-detail-prepare"
              onClick={() => onPrepareAgenda?.(selectedEvent)}
            >
              <ClipboardList data-icon="inline-start" />
              {prepareLabel}
            </Button>
          </div>
        </div>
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
                className="flex w-full flex-col gap-1 rounded-10 p-2 text-left transition-colors duration-150 hover:bg-fill-secondary"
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
