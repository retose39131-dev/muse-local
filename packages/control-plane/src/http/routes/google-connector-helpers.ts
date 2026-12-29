import type {
  CalendarAgendaEventDto,
  GmailInboxMessageDto,
} from "@muse/shared";
import { GoogleApiError } from "../../connectors/google-api.js";
import type {
  CalendarEventSummary,
  GmailMessageSummary,
} from "../../connectors/google-mime.js";
import { ConnectorError } from "../../connectors/service.js";
import type { EmailRedactionSummary } from "../../sentinel/email-filter.js";
import type { ApiErrorStatus } from "../context.js";

const GMAIL_MESSAGE_ID_PATTERN = /^[A-Za-z0-9_-]{1,256}$/;
const DAY_MS = 86_400_000;

export function isValidGmailMessageId(value: string): boolean {
  return GMAIL_MESSAGE_ID_PATTERN.test(value);
}

export function parseBoundedIntegerQuery(
  raw: string | undefined,
  fallback: number,
  min: number,
  max: number,
): number | null {
  if (raw === undefined) return fallback;
  if (!/^\d+$/.test(raw)) return null;
  const value = Number(raw);
  if (!Number.isInteger(value) || value < min || value > max) return null;
  return value;
}

export function parseGmailInboxLimit(raw: string | undefined): number {
  const requested = Number(raw ?? "10");
  return Number.isInteger(requested) && requested > 0
    ? Math.min(requested, 20)
    : 10;
}

export function parseCalendarAgendaQuery(
  daysRaw: string | undefined,
  limitRaw: string | undefined,
):
  | { ok: true; days: number; limit: number }
  | { ok: false; message: string } {
  const days = parseBoundedIntegerQuery(daysRaw, 7, 1, 30);
  if (days === null) {
    return {
      ok: false,
      message: "days must be an integer between 1 and 30",
    };
  }
  const limit = parseBoundedIntegerQuery(limitRaw, 20, 1, 50);
  if (limit === null) {
    return {
      ok: false,
      message: "limit must be an integer between 1 and 50",
    };
  }
  return { ok: true, days, limit };
}

export function buildCalendarTimeWindow(
  nowMs: number,
  days: number,
): { timeMin: string; timeMax: string } {
  return {
    timeMin: new Date(nowMs).toISOString(),
    timeMax: new Date(nowMs + days * DAY_MS).toISOString(),
  };
}

export function calendarTimeValue(value: unknown): string | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    return null;
  }
  const record = value as Record<string, unknown>;
  if (typeof record.dateTime === "string" && record.dateTime.trim()) {
    return record.dateTime;
  }
  if (typeof record.date === "string" && record.date.trim()) {
    return record.date;
  }
  return null;
}

export function calendarAttendees(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  const attendees: string[] = [];
  for (const item of value) {
    if (typeof item === "string") {
      if (item.trim()) attendees.push(item.trim());
      continue;
    }
    if (!item || typeof item !== "object" || Array.isArray(item)) continue;
    const record = item as Record<string, unknown>;
    const email = typeof record.email === "string" ? record.email.trim() : "";
    const displayName =
      typeof record.displayName === "string" ? record.displayName.trim() : "";
    const label = email || displayName;
    if (label) attendees.push(label);
  }
  return attendees;
}

export function toGmailInboxMessageDto(
  message: GmailMessageSummary,
): GmailInboxMessageDto {
  return {
    id: message.id,
    threadId: message.threadId,
    sender: message.from ?? "",
    subject: message.subject ?? "",
    snippet: message.snippet ?? "",
    date: message.date,
  };
}

export function toCalendarAgendaEventDto(
  event: CalendarEventSummary,
  sanitized: Pick<CalendarEventSummary, "summary" | "description" | "location">,
  redactions: EmailRedactionSummary | null | undefined,
): CalendarAgendaEventDto {
  return {
    id: event.id ?? "",
    summary: sanitized.summary ?? "",
    description: sanitized.description,
    location: sanitized.location,
    start: calendarTimeValue(event.start),
    end: calendarTimeValue(event.end),
    htmlLink: event.htmlLink,
    status: event.status,
    attendees: calendarAttendees(event.attendees),
    redacted: Boolean(redactions && redactions.total > 0),
    redactionNotice: redactions?.notice ?? null,
  };
}

export function isGoogleDisconnectedError(error: unknown): boolean {
  return (
    error instanceof ConnectorError &&
    (error.code === "GOOGLE_NOT_CONNECTED" ||
      error.code === "GOOGLE_REAUTH_REQUIRED")
  );
}

export function mapGmailMessageError(error: unknown): {
  status: ApiErrorStatus;
  code: string;
  message: string;
} {
  if (error instanceof ConnectorError) {
    if (error.code === "GOOGLE_REAUTH_REQUIRED") {
      return { status: 409, code: error.code, message: error.message };
    }
    if (error.code === "GOOGLE_NOT_CONNECTED") {
      return { status: 404, code: error.code, message: error.message };
    }
    return { status: 502, code: error.code, message: error.message };
  }
  if (error instanceof GoogleApiError && error.status === 404) {
    return {
      status: 404,
      code: "GMAIL_MESSAGE_NOT_FOUND",
      message: "Gmail message was not found",
    };
  }
  return {
    status: 502,
    code: "GMAIL_MESSAGE_FAILED",
    message:
      error instanceof Error ? error.message : "Unable to load Gmail message",
  };
}

export function buildGoogleOAuthRedirectUrl(
  origin: string,
  outcome: { ok: true } | { ok: false; message: string },
): string {
  const path = outcome.ok
    ? "/?view=connectors&google=connected"
    : `/?view=connectors&google=error&message=${encodeURIComponent(outcome.message)}`;
  return new URL(path, origin).toString();
}
