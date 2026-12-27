import type { GoogleTransport } from "./google-transport.js";
import {
  normalizeCalendarEvent,
  type CalendarEventSummary,
} from "./google-mime.js";

export class CalendarApi {
  constructor(private readonly transport: GoogleTransport) {}

  private path(path: string): string {
    return this.transport.baseUrl(
      this.transport.endpoints.calendarBaseUrl,
      path,
    );
  }

  async listEvents(
    accessToken: string,
    input: {
      timeMin?: string;
      timeMax?: string;
      query?: string;
      maxResults: number;
    },
    signal?: AbortSignal,
  ): Promise<CalendarEventSummary[]> {
    const params = new URLSearchParams({
      singleEvents: "true",
      orderBy: "startTime",
      maxResults: String(input.maxResults),
    });
    if (input.timeMin) params.set("timeMin", input.timeMin);
    if (input.timeMax) params.set("timeMax", input.timeMax);
    if (input.query?.trim()) params.set("q", input.query.trim());
    const payload = await this.transport.request<Record<string, unknown>>({
      url: this.path(`/calendars/primary/events?${params.toString()}`),
      headers: { authorization: `Bearer ${accessToken}` },
      context: "Google Calendar list events",
      signal,
    });
    const items = Array.isArray(payload.items) ? payload.items : [];
    return items.map(normalizeCalendarEvent);
  }

  async freeBusy(
    accessToken: string,
    input: { timeMin: string; timeMax: string; calendarId: string },
    signal?: AbortSignal,
  ): Promise<Record<string, unknown>> {
    return this.transport.request<Record<string, unknown>>({
      url: this.path("/freeBusy"),
      method: "POST",
      headers: {
        authorization: `Bearer ${accessToken}`,
        "content-type": "application/json",
      },
      body: JSON.stringify({
        timeMin: input.timeMin,
        timeMax: input.timeMax,
        items: [{ id: input.calendarId }],
      }),
      context: "Google Calendar free/busy",
      signal,
    });
  }

  async createEvent(
    accessToken: string,
    body: Record<string, unknown>,
    signal?: AbortSignal,
  ): Promise<Record<string, unknown>> {
    const payload = await this.transport.request<Record<string, unknown>>({
      url: this.path("/calendars/primary/events"),
      method: "POST",
      headers: {
        authorization: `Bearer ${accessToken}`,
        "content-type": "application/json",
      },
      body: JSON.stringify(body),
      context: "Google Calendar create event",
      signal,
    });
    return { event: normalizeCalendarEvent(payload), raw: payload };
  }

  async updateEvent(
    accessToken: string,
    eventId: string,
    body: Record<string, unknown>,
    signal?: AbortSignal,
  ): Promise<Record<string, unknown>> {
    const payload = await this.transport.request<Record<string, unknown>>({
      url: this.path(
        `/calendars/primary/events/${encodeURIComponent(eventId)}`,
      ),
      method: "PATCH",
      headers: {
        authorization: `Bearer ${accessToken}`,
        "content-type": "application/json",
      },
      body: JSON.stringify(body),
      context: "Google Calendar update event",
      signal,
    });
    return { event: normalizeCalendarEvent(payload), raw: payload };
  }

  async deleteEvent(
    accessToken: string,
    eventId: string,
    signal?: AbortSignal,
  ): Promise<void> {
    await this.transport.request<Record<string, unknown>>({
      url: this.path(
        `/calendars/primary/events/${encodeURIComponent(eventId)}`,
      ),
      method: "DELETE",
      headers: { authorization: `Bearer ${accessToken}` },
      context: "Google Calendar delete event",
      signal,
    });
  }
}
