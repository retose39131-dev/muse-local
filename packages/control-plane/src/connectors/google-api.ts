import type { EmailRedactionSummary } from "../sentinel/email-filter.js";

export interface GoogleWorkspaceEndpoints {
  authorizeUrl: string;
  tokenUrl: string;
  revokeUrl: string;
  userInfoUrl: string;
  gmailBaseUrl: string;
  calendarBaseUrl: string;
}

export const DEFAULT_GOOGLE_WORKSPACE_ENDPOINTS: GoogleWorkspaceEndpoints = {
  authorizeUrl: "https://accounts.google.com/o/oauth2/v2/auth",
  tokenUrl: "https://oauth2.googleapis.com/token",
  revokeUrl: "https://oauth2.googleapis.com/revoke",
  userInfoUrl: "https://www.googleapis.com/oauth2/v3/userinfo",
  gmailBaseUrl: "https://gmail.googleapis.com/gmail/v1/users/me",
  calendarBaseUrl: "https://www.googleapis.com/calendar/v3",
};

export const GOOGLE_WORKSPACE_SCOPES = [
  "openid",
  "email",
  "https://www.googleapis.com/auth/gmail.modify",
  "https://www.googleapis.com/auth/gmail.send",
  "https://www.googleapis.com/auth/calendar",
] as const;

export function resolveGoogleWorkspaceEndpoints(
  overrides: Partial<GoogleWorkspaceEndpoints> = {},
): GoogleWorkspaceEndpoints {
  return {
    ...DEFAULT_GOOGLE_WORKSPACE_ENDPOINTS,
    ...Object.fromEntries(
      Object.entries(overrides).filter(
        ([, value]) => typeof value === "string" && value.trim().length > 0,
      ),
    ),
  };
}

export class GoogleApiError extends Error {
  readonly status: number;
  readonly details: string;

  constructor(status: number, message: string, details = "") {
    super(message);
    this.name = "GoogleApiError";
    this.status = status;
    this.details = details;
  }
}

export interface GoogleTokenResponse {
  access_token: string;
  refresh_token?: string;
  expires_in?: number;
  scope?: string;
  token_type?: string;
  id_token?: string;
}

export interface GmailMessageSummary {
  id: string;
  threadId: string | null;
  subject: string | null;
  from: string | null;
  date: string | null;
  snippet: string | null;
  labelIds: string[];
  redactions?: EmailRedactionSummary;
}

export interface GmailMessageDetail extends GmailMessageSummary {
  to: string | null;
  cc: string | null;
  body: string;
}

export interface GmailMessagePayloadInput {
  to: string;
  subject: string;
  body: string;
  cc?: string;
  bcc?: string;
}

export interface CalendarEventSummary {
  id: string | null;
  summary: string | null;
  status: string | null;
  htmlLink: string | null;
  description: string | null;
  location: string | null;
  start: unknown;
  end: unknown;
  attendees: unknown;
}

function asRecord(value: unknown): Record<string, unknown> {
  return value && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {};
}

function asString(value: unknown): string | null {
  return typeof value === "string" ? value : null;
}

function requestSignal(signal?: AbortSignal): AbortSignal {
  return signal ?? AbortSignal.timeout(15_000);
}

async function parseResponse<T>(
  response: Response,
  context: string,
): Promise<T> {
  const text = await response.text();
  let payload: unknown = null;
  if (text.length > 0) {
    try {
      payload = JSON.parse(text);
    } catch {
      payload = text;
    }
  }
  if (!response.ok) {
    const record = asRecord(payload);
    const error = asRecord(record.error);
    const message =
      asString(error.message) ??
      asString(record.error_description) ??
      asString(record.error) ??
      (typeof payload === "string" ? payload : "") ??
      "";
    throw new GoogleApiError(
      response.status,
      `${context} failed with HTTP ${response.status}${message ? `: ${message}` : ""}`,
      text.slice(0, 1_000),
    );
  }
  return (payload ?? {}) as T;
}

function sanitizeHeaderValue(value: string): string {
  return value.replace(/[\r\n]+/g, " ").trim();
}

export function buildGmailRawMessage(input: GmailMessagePayloadInput): string {
  const headers = [`To: ${sanitizeHeaderValue(input.to)}`];
  if (input.cc?.trim()) headers.push(`Cc: ${sanitizeHeaderValue(input.cc)}`);
  if (input.bcc?.trim()) headers.push(`Bcc: ${sanitizeHeaderValue(input.bcc)}`);
  headers.push(`Subject: ${sanitizeHeaderValue(input.subject)}`);
  headers.push("MIME-Version: 1.0");
  headers.push('Content-Type: text/plain; charset="UTF-8"');
  headers.push("Content-Transfer-Encoding: 8bit");
  headers.push("");
  headers.push(input.body);
  return Buffer.from(headers.join("\r\n"), "utf8").toString("base64url");
}

function decodeBase64Url(value: string): string {
  const normalized = value.replace(/-/g, "+").replace(/_/g, "/");
  const padded = normalized.padEnd(
    normalized.length + ((4 - (normalized.length % 4)) % 4),
    "=",
  );
  return Buffer.from(padded, "base64").toString("utf8");
}

function extractPayloadBody(payload: unknown): string {
  const record = asRecord(payload);
  const mimeType = asString(record.mimeType);
  const body = asRecord(record.body);
  const data = asString(body.data);
  if (data && (!record.parts || mimeType === "text/plain")) {
    return decodeBase64Url(data);
  }
  const parts = Array.isArray(record.parts) ? record.parts : [];
  for (const part of parts) {
    const partRecord = asRecord(part);
    if (asString(partRecord.mimeType) === "text/plain") {
      const text = extractPayloadBody(partRecord);
      if (text) return text;
    }
  }
  for (const part of parts) {
    const text = extractPayloadBody(part);
    if (text) return text;
  }
  if (data) return decodeBase64Url(data);
  return "";
}

function parseGmailHeaders(rawPayload: unknown): Record<string, string> {
  const payload = asRecord(rawPayload);
  const headers = Array.isArray(payload.headers) ? payload.headers : [];
  const result: Record<string, string> = {};
  for (const header of headers) {
    const record = asRecord(header);
    const name = asString(record.name)?.toLowerCase();
    const value = asString(record.value);
    if (name && value !== null) result[name] = value;
  }
  return result;
}

function normalizeGmailSummary(raw: unknown): GmailMessageSummary {
  const record = asRecord(raw);
  const headers = parseGmailHeaders(record.payload);
  const labelIds = Array.isArray(record.labelIds)
    ? record.labelIds.filter((item): item is string => typeof item === "string")
    : [];
  return {
    id: asString(record.id) ?? "",
    threadId: asString(record.threadId),
    subject: headers.subject ?? null,
    from: headers.from ?? null,
    date: headers.date ?? null,
    snippet: asString(record.snippet),
    labelIds,
  };
}

function normalizeGmailDetail(raw: unknown): GmailMessageDetail {
  const summary = normalizeGmailSummary(raw);
  const record = asRecord(raw);
  const headers = parseGmailHeaders(record.payload);
  return {
    ...summary,
    to: headers.to ?? null,
    cc: headers.cc ?? null,
    body: extractPayloadBody(record.payload),
  };
}

function normalizeCalendarEvent(raw: unknown): CalendarEventSummary {
  const record = asRecord(raw);
  return {
    id: asString(record.id),
    summary: asString(record.summary),
    status: asString(record.status),
    htmlLink: asString(record.htmlLink),
    description: asString(record.description),
    location: asString(record.location),
    start: record.start ?? null,
    end: record.end ?? null,
    attendees: record.attendees ?? [],
  };
}

export class GoogleApiClient {
  readonly endpoints: GoogleWorkspaceEndpoints;

  constructor(endpoints: GoogleWorkspaceEndpoints) {
    this.endpoints = endpoints;
  }

  private baseUrl(base: string, path: string): string {
    return `${base.replace(/\/+$/, "")}${path}`;
  }

  private async googleRequest<T>(input: {
    url: string;
    method?: string;
    headers?: Record<string, string>;
    body?: string;
    context: string;
    signal?: AbortSignal;
  }): Promise<T> {
    let response: Response;
    try {
      response = await fetch(input.url, {
        method: input.method ?? "GET",
        headers: {
          accept: "application/json",
          ...(input.headers ?? {}),
        },
        ...(input.body !== undefined ? { body: input.body } : {}),
        signal: requestSignal(input.signal),
      });
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      throw new GoogleApiError(0, `${input.context} request failed: ${message}`);
    }
    return parseResponse<T>(response, input.context);
  }

  async exchangeAuthorizationCode(
    input: {
      clientId: string;
      clientSecret: string;
      code: string;
      redirectUri: string;
    },
    signal?: AbortSignal,
  ): Promise<GoogleTokenResponse> {
    const body = new URLSearchParams({
      grant_type: "authorization_code",
      code: input.code,
      client_id: input.clientId,
      client_secret: input.clientSecret,
      redirect_uri: input.redirectUri,
    });
    return this.googleRequest<GoogleTokenResponse>({
      url: this.endpoints.tokenUrl,
      method: "POST",
      headers: { "content-type": "application/x-www-form-urlencoded" },
      body: body.toString(),
      context: "Google OAuth token exchange",
      signal,
    });
  }

  async refreshAccessToken(
    input: {
      clientId: string;
      clientSecret: string;
      refreshToken: string;
    },
    signal?: AbortSignal,
  ): Promise<GoogleTokenResponse> {
    const body = new URLSearchParams({
      grant_type: "refresh_token",
      refresh_token: input.refreshToken,
      client_id: input.clientId,
      client_secret: input.clientSecret,
    });
    return this.googleRequest<GoogleTokenResponse>({
      url: this.endpoints.tokenUrl,
      method: "POST",
      headers: { "content-type": "application/x-www-form-urlencoded" },
      body: body.toString(),
      context: "Google OAuth token refresh",
      signal,
    });
  }

  async revokeToken(token: string, signal?: AbortSignal): Promise<void> {
    const body = new URLSearchParams({ token });
    await this.googleRequest<Record<string, unknown>>({
      url: this.endpoints.revokeUrl,
      method: "POST",
      headers: { "content-type": "application/x-www-form-urlencoded" },
      body: body.toString(),
      context: "Google OAuth token revocation",
      signal,
    });
  }

  async fetchUserInfo(
    accessToken: string,
    signal?: AbortSignal,
  ): Promise<{ email: string | null }> {
    const payload = await this.googleRequest<Record<string, unknown>>({
      url: this.endpoints.userInfoUrl,
      headers: { authorization: `Bearer ${accessToken}` },
      context: "Google userinfo",
      signal,
    });
    return { email: asString(payload.email) };
  }

  async gmailListMessages(
    accessToken: string,
    input: { query?: string; maxResults: number },
    signal?: AbortSignal,
  ): Promise<GmailMessageSummary[]> {
    const params = new URLSearchParams({
      maxResults: String(input.maxResults),
    });
    if (input.query?.trim()) params.set("q", input.query.trim());
    const list = await this.googleRequest<Record<string, unknown>>({
      url: this.baseUrl(
        this.endpoints.gmailBaseUrl,
        `/messages?${params.toString()}`,
      ),
      headers: { authorization: `Bearer ${accessToken}` },
      context: "Gmail list messages",
      signal,
    });
    const messages = Array.isArray(list.messages) ? list.messages : [];
    const ids = messages
      .map((entry) => asString(asRecord(entry).id))
      .filter((id): id is string => Boolean(id))
      .slice(0, input.maxResults);
    const details = await Promise.all(
      ids.map(async (id) => {
        const detail = await this.googleRequest<Record<string, unknown>>({
          url: this.baseUrl(
            this.endpoints.gmailBaseUrl,
            `/messages/${encodeURIComponent(id)}?format=metadata&metadataHeaders=Subject&metadataHeaders=From&metadataHeaders=Date`,
          ),
          headers: { authorization: `Bearer ${accessToken}` },
          context: "Gmail message metadata",
          signal,
        });
        return normalizeGmailSummary(detail);
      }),
    );
    return details;
  }

  async gmailGetMessage(
    accessToken: string,
    messageId: string,
    signal?: AbortSignal,
  ): Promise<GmailMessageDetail> {
    const payload = await this.googleRequest<Record<string, unknown>>({
      url: this.baseUrl(
        this.endpoints.gmailBaseUrl,
        `/messages/${encodeURIComponent(messageId)}?format=full`,
      ),
      headers: { authorization: `Bearer ${accessToken}` },
      context: "Gmail get message",
      signal,
    });
    return normalizeGmailDetail(payload);
  }

  async gmailCreateDraft(
    accessToken: string,
    input: GmailMessagePayloadInput,
    signal?: AbortSignal,
  ): Promise<Record<string, unknown>> {
    const raw = buildGmailRawMessage(input);
    return this.googleRequest<Record<string, unknown>>({
      url: this.baseUrl(this.endpoints.gmailBaseUrl, "/drafts"),
      method: "POST",
      headers: {
        authorization: `Bearer ${accessToken}`,
        "content-type": "application/json",
      },
      body: JSON.stringify({ message: { raw } }),
      context: "Gmail create draft",
      signal,
    });
  }

  async gmailSendMessage(
    accessToken: string,
    input: GmailMessagePayloadInput,
    signal?: AbortSignal,
  ): Promise<Record<string, unknown>> {
    const raw = buildGmailRawMessage(input);
    return this.googleRequest<Record<string, unknown>>({
      url: this.baseUrl(this.endpoints.gmailBaseUrl, "/messages/send"),
      method: "POST",
      headers: {
        authorization: `Bearer ${accessToken}`,
        "content-type": "application/json",
      },
      body: JSON.stringify({ raw }),
      context: "Gmail send message",
      signal,
    });
  }

  async gmailModifyMessage(
    accessToken: string,
    input: {
      messageId: string;
      addLabelIds?: string[];
      removeLabelIds?: string[];
    },
    signal?: AbortSignal,
  ): Promise<Record<string, unknown>> {
    return this.googleRequest<Record<string, unknown>>({
      url: this.baseUrl(
        this.endpoints.gmailBaseUrl,
        `/messages/${encodeURIComponent(input.messageId)}/modify`,
      ),
      method: "POST",
      headers: {
        authorization: `Bearer ${accessToken}`,
        "content-type": "application/json",
      },
      body: JSON.stringify({
        ...(input.addLabelIds ? { addLabelIds: input.addLabelIds } : {}),
        ...(input.removeLabelIds
          ? { removeLabelIds: input.removeLabelIds }
          : {}),
      }),
      context: "Gmail modify message",
      signal,
    });
  }

  async gmailDeleteMessage(
    accessToken: string,
    messageId: string,
    signal?: AbortSignal,
  ): Promise<void> {
    await this.googleRequest<Record<string, unknown>>({
      url: this.baseUrl(
        this.endpoints.gmailBaseUrl,
        `/messages/${encodeURIComponent(messageId)}`,
      ),
      method: "DELETE",
      headers: { authorization: `Bearer ${accessToken}` },
      context: "Gmail delete message",
      signal,
    });
  }

  async calendarListEvents(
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
    const payload = await this.googleRequest<Record<string, unknown>>({
      url: this.baseUrl(
        this.endpoints.calendarBaseUrl,
        `/calendars/primary/events?${params.toString()}`,
      ),
      headers: { authorization: `Bearer ${accessToken}` },
      context: "Google Calendar list events",
      signal,
    });
    const items = Array.isArray(payload.items) ? payload.items : [];
    return items.map(normalizeCalendarEvent);
  }

  async calendarFreeBusy(
    accessToken: string,
    input: { timeMin: string; timeMax: string; calendarId: string },
    signal?: AbortSignal,
  ): Promise<Record<string, unknown>> {
    return this.googleRequest<Record<string, unknown>>({
      url: this.baseUrl(this.endpoints.calendarBaseUrl, "/freeBusy"),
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

  async calendarCreateEvent(
    accessToken: string,
    body: Record<string, unknown>,
    signal?: AbortSignal,
  ): Promise<Record<string, unknown>> {
    const payload = await this.googleRequest<Record<string, unknown>>({
      url: this.baseUrl(
        this.endpoints.calendarBaseUrl,
        "/calendars/primary/events",
      ),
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

  async calendarUpdateEvent(
    accessToken: string,
    eventId: string,
    body: Record<string, unknown>,
    signal?: AbortSignal,
  ): Promise<Record<string, unknown>> {
    const payload = await this.googleRequest<Record<string, unknown>>({
      url: this.baseUrl(
        this.endpoints.calendarBaseUrl,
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

  async calendarDeleteEvent(
    accessToken: string,
    eventId: string,
    signal?: AbortSignal,
  ): Promise<void> {
    await this.googleRequest<Record<string, unknown>>({
      url: this.baseUrl(
        this.endpoints.calendarBaseUrl,
        `/calendars/primary/events/${encodeURIComponent(eventId)}`,
      ),
      method: "DELETE",
      headers: { authorization: `Bearer ${accessToken}` },
      context: "Google Calendar delete event",
      signal,
    });
  }
}
