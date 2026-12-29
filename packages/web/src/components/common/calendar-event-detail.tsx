import type { CalendarAgendaEventDto } from "@muse/shared";
import { ArrowLeft, ClipboardList, MessageSquare } from "lucide-react";
import { formatCalendarTimeRange } from "../../lib/calendar-agenda";
import type { Locale } from "../../lib/i18n";
import { AlertBanner } from "../ui/alert-banner";
import { Badge } from "../ui/badge";
import { Button } from "../ui/button";

export interface CalendarEventDetailProps {
  event: CalendarAgendaEventDto;
  locale?: Locale;
  timeZone?: string;
  backLabel: string;
  discussLabel: string;
  prepareLabel: string;
  untitledLabel: string;
  noDescriptionLabel: string;
  noAttendeesLabel: string;
  attendeesLabel: string;
  locationLabel: string;
  descriptionLabel: string;
  redactedNoticeFallbackLabel: string;
  formatStatus?: (status: string) => string;
  onBack: () => void;
  onDiscuss?: (event: CalendarAgendaEventDto) => void;
  onPrepareAgenda?: (event: CalendarAgendaEventDto) => void;
}

/** Pure presentational detail view for a selected Google Calendar event. */
export function CalendarEventDetail({
  event,
  locale,
  timeZone,
  backLabel,
  discussLabel,
  prepareLabel,
  untitledLabel,
  noDescriptionLabel,
  noAttendeesLabel,
  attendeesLabel,
  locationLabel,
  descriptionLabel,
  redactedNoticeFallbackLabel,
  formatStatus,
  onBack,
  onDiscuss,
  onPrepareAgenda,
}: CalendarEventDetailProps) {
  return (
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
          onClick={onBack}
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
            {event.summary || untitledLabel}
          </h4>
          {event.status ? (
            <Badge tone="outline" size="sm">
              {formatStatus ? formatStatus(event.status) : event.status}
            </Badge>
          ) : null}
        </div>
        <p
          data-testid="calendar-detail-time"
          className="text-caption-1 text-text-secondary"
        >
          {formatCalendarTimeRange(event.start, event.end, locale, timeZone)}
        </p>
        {event.location ? (
          <p
            data-testid="calendar-detail-location"
            className="break-words text-caption-1 text-text-secondary"
          >
            {locationLabel}: {event.location}
          </p>
        ) : null}
      </div>

      {event.redacted ? (
        <AlertBanner tone="info" testId="calendar-detail-redacted-notice">
          {event.redactionNotice || redactedNoticeFallbackLabel}
        </AlertBanner>
      ) : null}

      <div className="flex flex-col gap-1">
        <span className="text-caption-2 font-medium text-text-tertiary">
          {attendeesLabel}
        </span>
        {event.attendees.length > 0 ? (
          <ul
            data-testid="calendar-detail-attendees"
            className="flex flex-wrap gap-1"
          >
            {event.attendees.map((attendee, index) => (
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
          {event.description || noDescriptionLabel}
        </p>
      </div>

      <div className="flex flex-wrap gap-2">
        <Button
          type="button"
          size="sm"
          data-testid="calendar-detail-discuss"
          disabled={!onDiscuss}
          onClick={() => onDiscuss?.(event)}
        >
          <MessageSquare data-icon="inline-start" />
          {discussLabel}
        </Button>
        <Button
          type="button"
          variant="secondary"
          size="sm"
          data-testid="calendar-detail-prepare"
          disabled={!onPrepareAgenda}
          onClick={() => onPrepareAgenda?.(event)}
        >
          <ClipboardList data-icon="inline-start" />
          {prepareLabel}
        </Button>
      </div>
    </div>
  );
}
