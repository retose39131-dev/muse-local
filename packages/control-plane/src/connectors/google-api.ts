import {
  GoogleTransport,
  type GoogleTokenResponse,
  type GoogleWorkspaceEndpoints,
} from "./google-transport.js";
import type {
  CalendarEventSummary,
  GmailMessageDetail,
  GmailMessagePayloadInput,
  GmailMessageSummary,
} from "./google-mime.js";
import { GmailApi } from "./google-gmail-api.js";
import { CalendarApi } from "./google-calendar-api.js";

export {
  DEFAULT_GOOGLE_WORKSPACE_ENDPOINTS,
  GOOGLE_WORKSPACE_SCOPES,
  GoogleApiError,
  resolveGoogleWorkspaceEndpoints,
  type GoogleTokenResponse,
  type GoogleWorkspaceEndpoints,
} from "./google-transport.js";
export {
  buildGmailRawMessage,
  type CalendarEventSummary,
  type GmailMessageDetail,
  type GmailMessagePayloadInput,
  type GmailMessageSummary,
} from "./google-mime.js";

export class GoogleApiClient {
  readonly endpoints: GoogleWorkspaceEndpoints;
  private readonly transport: GoogleTransport;
  private readonly gmail: GmailApi;
  private readonly calendar: CalendarApi;

  constructor(endpoints: GoogleWorkspaceEndpoints) {
    this.transport = new GoogleTransport(endpoints);
    this.gmail = new GmailApi(this.transport);
    this.calendar = new CalendarApi(this.transport);
    this.endpoints = this.transport.endpoints;
  }

  exchangeAuthorizationCode(
    input: {
      clientId: string;
      clientSecret: string;
      code: string;
      redirectUri: string;
    },
    signal?: AbortSignal,
  ): Promise<GoogleTokenResponse> {
    return this.transport.exchangeAuthorizationCode(input, signal);
  }

  refreshAccessToken(
    input: {
      clientId: string;
      clientSecret: string;
      refreshToken: string;
    },
    signal?: AbortSignal,
  ): Promise<GoogleTokenResponse> {
    return this.transport.refreshAccessToken(input, signal);
  }

  revokeToken(token: string, signal?: AbortSignal): Promise<void> {
    return this.transport.revokeToken(token, signal);
  }

  fetchUserInfo(
    accessToken: string,
    signal?: AbortSignal,
  ): Promise<{ email: string | null }> {
    return this.transport.fetchUserInfo(accessToken, signal);
  }

  gmailListMessages(
    accessToken: string,
    input: { query?: string; maxResults: number },
    signal?: AbortSignal,
  ): Promise<GmailMessageSummary[]> {
    return this.gmail.listMessages(accessToken, input, signal);
  }

  gmailGetMessage(
    accessToken: string,
    messageId: string,
    signal?: AbortSignal,
  ): Promise<GmailMessageDetail> {
    return this.gmail.getMessage(accessToken, messageId, signal);
  }

  gmailCreateDraft(
    accessToken: string,
    input: GmailMessagePayloadInput,
    signal?: AbortSignal,
  ): Promise<Record<string, unknown>> {
    return this.gmail.createDraft(accessToken, input, signal);
  }

  gmailSendMessage(
    accessToken: string,
    input: GmailMessagePayloadInput,
    signal?: AbortSignal,
  ): Promise<Record<string, unknown>> {
    return this.gmail.sendMessage(accessToken, input, signal);
  }

  gmailModifyMessage(
    accessToken: string,
    input: {
      messageId: string;
      addLabelIds?: string[];
      removeLabelIds?: string[];
    },
    signal?: AbortSignal,
  ): Promise<Record<string, unknown>> {
    return this.gmail.modifyMessage(accessToken, input, signal);
  }

  gmailDeleteMessage(
    accessToken: string,
    messageId: string,
    signal?: AbortSignal,
  ): Promise<void> {
    return this.gmail.deleteMessage(accessToken, messageId, signal);
  }

  calendarListEvents(
    accessToken: string,
    input: {
      timeMin?: string;
      timeMax?: string;
      query?: string;
      maxResults: number;
    },
    signal?: AbortSignal,
  ): Promise<CalendarEventSummary[]> {
    return this.calendar.listEvents(accessToken, input, signal);
  }

  calendarFreeBusy(
    accessToken: string,
    input: { timeMin: string; timeMax: string; calendarId: string },
    signal?: AbortSignal,
  ): Promise<Record<string, unknown>> {
    return this.calendar.freeBusy(accessToken, input, signal);
  }

  calendarCreateEvent(
    accessToken: string,
    body: Record<string, unknown>,
    signal?: AbortSignal,
  ): Promise<Record<string, unknown>> {
    return this.calendar.createEvent(accessToken, body, signal);
  }

  calendarUpdateEvent(
    accessToken: string,
    eventId: string,
    body: Record<string, unknown>,
    signal?: AbortSignal,
  ): Promise<Record<string, unknown>> {
    return this.calendar.updateEvent(accessToken, eventId, body, signal);
  }

  calendarDeleteEvent(
    accessToken: string,
    eventId: string,
    signal?: AbortSignal,
  ): Promise<void> {
    return this.calendar.deleteEvent(accessToken, eventId, signal);
  }
}
