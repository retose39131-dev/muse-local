import {
  GOOGLE_WORKSPACE_CONNECTOR_ID,
  type ConnectorAccess,
  type ConnectorConnectionStatus,
  type ConnectorPermissionsDto,
  type ConnectorPermissionsUpdateRequest,
  type GoogleCredentialsRequest,
  type GoogleWorkspaceConnectorDto,
  type PolicyEffect,
} from "@muse/shared";
import type { MuseDatabase } from "../db/client.js";
import {
  sanitizeCalendarEvent,
  sanitizeGmailDetail,
  sanitizeGmailSummary,
} from "../sentinel/email-filter.js";
import type { Vault } from "../vault/vault.js";
import {
  GoogleApiClient,
  resolveGoogleWorkspaceEndpoints,
  type CalendarEventSummary,
  type GmailMessageDetail,
  type GmailMessagePayloadInput,
  type GmailMessageSummary,
  type GoogleWorkspaceEndpoints,
} from "./google-api.js";
import { GoogleOAuthSession } from "./google-oauth.js";
import {
  getConnectorAccessEffect,
  getConnectorPermissions,
  updateConnectorPermissions,
} from "./google-permissions.js";

export { ConnectorError } from "./google-oauth.js";

const PROVIDER = GOOGLE_WORKSPACE_CONNECTOR_ID;

export interface GoogleWorkspaceConnectorServiceOptions {
  db: MuseDatabase;
  vault: Vault;
  clock: () => Date;
  endpoints?: Partial<GoogleWorkspaceEndpoints>;
  onNeedsReauth?: (message: string) => void;
}

function extractLabelIds(payload: Record<string, unknown>): string[] {
  return Array.isArray(payload.labelIds)
    ? payload.labelIds.filter((item): item is string => typeof item === "string")
    : [];
}

function parseScopes(raw: string | null): string[] {
  if (!raw) return [];
  try {
    const parsed: unknown = JSON.parse(raw);
    if (Array.isArray(parsed)) {
      return parsed.filter((item): item is string => typeof item === "string");
    }
  } catch {
    // Fall back to whitespace-delimited scopes.
  }
  return raw.split(/\s+/).filter(Boolean);
}

export class GoogleWorkspaceConnectorService {
  private readonly db: MuseDatabase;
  private readonly clock: () => Date;
  private readonly api: GoogleApiClient;
  private readonly oauth: GoogleOAuthSession;

  constructor(options: GoogleWorkspaceConnectorServiceOptions) {
    this.db = options.db;
    this.clock = options.clock;
    this.api = new GoogleApiClient(
      resolveGoogleWorkspaceEndpoints(options.endpoints),
    );
    this.oauth = new GoogleOAuthSession({
      db: options.db,
      vault: options.vault,
      clock: options.clock,
      api: this.api,
      endpoints: this.api.endpoints,
      onNeedsReauth: options.onNeedsReauth,
    });
  }

  get endpoints(): GoogleWorkspaceEndpoints {
    return this.api.endpoints;
  }

  private nowMs(): number {
    return this.clock().getTime();
  }

  saveCredentials(
    input: GoogleCredentialsRequest,
    defaultRedirectUri: string,
  ): GoogleWorkspaceConnectorDto {
    this.oauth.saveCredentials(input);
    return this.getStatus(defaultRedirectUri);
  }

  getStatus(defaultRedirectUri: string): GoogleWorkspaceConnectorDto {
    const row = this.oauth.getConnectionRow();
    const credentials = this.oauth.getCredentials();
    const status: ConnectorConnectionStatus =
      row && (row.status === "connected" || row.status === "needs_reauth")
        ? row.status
        : "disconnected";
    return {
      id: PROVIDER,
      name: "Google Workspace",
      configured: credentials !== null,
      connected: status === "connected",
      needsReauth: status === "needs_reauth",
      status,
      clientIdMasked: row?.clientIdLast4 ? `••••${row.clientIdLast4}` : null,
      redirectUri: row?.redirectUri ?? defaultRedirectUri,
      accountEmail: row?.accountEmail ?? null,
      scopes: parseScopes(row?.scopes ?? null),
      connectedAt: row?.connectedAt !== null && row?.connectedAt !== undefined ? new Date(row.connectedAt).toISOString() : null,
      accessTokenExpiresAt: row?.accessTokenExpiresAt !== null && row?.accessTokenExpiresAt !== undefined ? new Date(row.accessTokenExpiresAt).toISOString() : null,
      lastRefreshAt: row?.lastRefreshAt !== null && row?.lastRefreshAt !== undefined ? new Date(row.lastRefreshAt).toISOString() : null,
      lastError: row?.lastError ?? null,
    };
  }

  beginAuthorization(defaultRedirectUri: string): string {
    return this.oauth.beginAuthorization(defaultRedirectUri);
  }

  async completeAuthorization(input: {
    state: string | undefined;
    code: string | undefined;
    error: string | undefined;
    defaultRedirectUri: string;
  }): Promise<GoogleWorkspaceConnectorDto> {
    await this.oauth.completeAuthorization(input);
    return this.getStatus(input.defaultRedirectUri);
  }

  async disconnect(signal?: AbortSignal): Promise<void> {
    await this.oauth.disconnect(signal);
  }

  async listGmailMessages(
    input: { query?: string; maxResults: number },
    signal?: AbortSignal,
  ): Promise<GmailMessageSummary[]> {
    const messages = await this.oauth.withAccessToken(
      (token) => this.api.gmailListMessages(token, input, signal),
      signal,
    );
    return messages.map((message) => sanitizeGmailSummary(message).value);
  }

  async getGmailMessage(
    messageId: string,
    signal?: AbortSignal,
  ): Promise<GmailMessageDetail> {
    const message = await this.oauth.withAccessToken(
      (token) => this.api.gmailGetMessage(token, messageId, signal),
      signal,
    );
    return sanitizeGmailDetail(message).value;
  }

  createGmailDraft(
    input: GmailMessagePayloadInput,
    signal?: AbortSignal,
  ): Promise<Record<string, unknown>> {
    return this.oauth.withAccessToken(
      (token) => this.api.gmailCreateDraft(token, input, signal),
      signal,
    );
  }

  sendGmailMessage(
    input: GmailMessagePayloadInput,
    signal?: AbortSignal,
  ): Promise<Record<string, unknown>> {
    return this.oauth.withAccessToken(
      (token) => this.api.gmailSendMessage(token, input, signal),
      signal,
    );
  }

  async archiveGmailMessage(
    messageId: string,
    signal?: AbortSignal,
  ): Promise<{ archived: boolean; messageId: string; labelIds: string[] }> {
    const payload = await this.oauth.withAccessToken(
      (token) =>
        this.api.gmailModifyMessage(
          token,
          { messageId, removeLabelIds: ["INBOX"] },
          signal,
        ),
      signal,
    );
    return {
      archived: true,
      messageId,
      labelIds: extractLabelIds(payload),
    };
  }

  async starGmailMessage(
    messageId: string,
    starred: boolean,
    signal?: AbortSignal,
  ): Promise<{ messageId: string; starred: boolean; labelIds: string[] }> {
    const payload = await this.oauth.withAccessToken(
      (token) =>
        this.api.gmailModifyMessage(
          token,
          {
            messageId,
            ...(starred
              ? { addLabelIds: ["STARRED"] }
              : { removeLabelIds: ["STARRED"] }),
          },
          signal,
        ),
      signal,
    );
    return {
      messageId,
      starred,
      labelIds: extractLabelIds(payload),
    };
  }

  async deleteGmailMessage(
    messageId: string,
    signal?: AbortSignal,
  ): Promise<{ deleted: boolean; messageId: string }> {
    await this.oauth.withAccessToken(
      (token) => this.api.gmailDeleteMessage(token, messageId, signal),
      signal,
    );
    return { deleted: true, messageId };
  }

  async listCalendarEvents(
    input: {
      timeMin?: string;
      timeMax?: string;
      query?: string;
      maxResults: number;
    },
    signal?: AbortSignal,
  ): Promise<CalendarEventSummary[]> {
    const events = await this.oauth.withAccessToken(
      (token) => this.api.calendarListEvents(token, input, signal),
      signal,
    );
    return events.map((event) => sanitizeCalendarEvent(event).value);
  }

  getCalendarFreeBusy(
    input: { timeMin: string; timeMax: string; calendarId: string },
    signal?: AbortSignal,
  ): Promise<Record<string, unknown>> {
    return this.oauth.withAccessToken(
      (token) => this.api.calendarFreeBusy(token, input, signal),
      signal,
    );
  }

  createCalendarEvent(
    body: Record<string, unknown>,
    signal?: AbortSignal,
  ): Promise<Record<string, unknown>> {
    return this.oauth.withAccessToken(
      (token) => this.api.calendarCreateEvent(token, body, signal),
      signal,
    );
  }

  updateCalendarEvent(
    eventId: string,
    body: Record<string, unknown>,
    signal?: AbortSignal,
  ): Promise<Record<string, unknown>> {
    return this.oauth.withAccessToken(
      (token) => this.api.calendarUpdateEvent(token, eventId, body, signal),
      signal,
    );
  }

  async deleteCalendarEvent(
    eventId: string,
    signal?: AbortSignal,
  ): Promise<{ deleted: boolean; eventId: string }> {
    await this.oauth.withAccessToken(
      (token) => this.api.calendarDeleteEvent(token, eventId, signal),
      signal,
    );
    return { deleted: true, eventId };
  }

  getAccessEffect(
    connector: string,
    access: ConnectorAccess,
  ): PolicyEffect | null {
    return getConnectorAccessEffect(this.db, connector, access);
  }

  getPermissions(): ConnectorPermissionsDto {
    return getConnectorPermissions(this.db);
  }

  updatePermissions(
    input: ConnectorPermissionsUpdateRequest,
  ): ConnectorPermissionsDto {
    return updateConnectorPermissions(this.db, input, this.nowMs());
  }
}
