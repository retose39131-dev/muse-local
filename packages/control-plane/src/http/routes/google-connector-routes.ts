import type { Hono } from "hono";
import {
  connectorPermissionsUpdateRequestSchema,
  googleCredentialsRequestSchema,
  type CalendarAgendaResponse,
  type ConnectorListResponse,
  type ConnectorPermissionsResponse,
  type ConnectorResponse,
  type GmailInboxResponse,
  type GmailMessageDetailResponse,
} from "@muse/shared";
import type { GoogleWorkspaceConnectorService } from "../../connectors/service.js";
import { sanitizeCalendarEvent } from "../../sentinel/email-filter.js";
import {
  apiError,
  googleCallbackUri,
  readValidatedBody,
  requestOrigin,
  type MuseAppEnv,
} from "../context.js";
import { registerNoStorePaths } from "../no-store.js";
import {
  buildCalendarTimeWindow,
  buildGoogleOAuthRedirectUrl,
  isGoogleDisconnectedError,
  isValidGmailMessageId,
  mapGmailMessageError,
  parseCalendarAgendaQuery,
  parseGmailInboxLimit,
  toCalendarAgendaEventDto,
  toGmailInboxMessageDto,
} from "./google-connector-helpers.js";

export interface GoogleConnectorRouteDeps {
  connectors: GoogleWorkspaceConnectorService;
  clock?: () => Date;
}

export function registerGoogleConnectorRoutes(
  app: Hono<MuseAppEnv>,
  deps: GoogleConnectorRouteDeps,
): void {
  const { connectors, clock } = deps;
  registerNoStorePaths(app, ["/api/connectors", "/api/connectors/google", "/api/connectors/google/*", "/api/connectors/gmail/*", "/api/connectors/calendar/*"]);

  app.get("/api/connectors", (c) => {
    const body: ConnectorListResponse = {
      connectors: [connectors.getStatus(googleCallbackUri(c))],
      permissions: connectors.getPermissions(),
    };
    return c.json(body, 200);
  });

  app.get("/api/connectors/google", (c) => {
    const body: ConnectorResponse = {
      connector: connectors.getStatus(googleCallbackUri(c)),
      permissions: connectors.getPermissions(),
    };
    return c.json(body, 200);
  });

  app.get("/api/connectors/gmail/inbox", async (c) => {
    const status = connectors.getStatus(googleCallbackUri(c));
    if (!status.connected) {
      return c.json<GmailInboxResponse>(
        { connected: false, accountEmail: status.accountEmail, messages: [] },
        200,
      );
    }
    const maxResults = parseGmailInboxLimit(c.req.query("limit"));
    try {
      const messages = await connectors.listGmailMessages({
        query: "in:inbox",
        maxResults,
      });
      return c.json<GmailInboxResponse>(
        {
          connected: true,
          accountEmail: status.accountEmail,
          messages: messages.map(toGmailInboxMessageDto),
        },
        200,
      );
    } catch (error) {
      if (isGoogleDisconnectedError(error)) {
        return c.json<GmailInboxResponse>(
          { connected: false, accountEmail: status.accountEmail, messages: [] },
          200,
        );
      }
      return apiError(
        c,
        502,
        "GMAIL_INBOX_FAILED",
        error instanceof Error ? error.message : "Unable to load Gmail inbox",
      );
    }
  });

  app.get("/api/connectors/calendar/events", async (c) => {
    const query = parseCalendarAgendaQuery(c.req.query("days"), c.req.query("limit"));
    if (!query.ok) return apiError(c, 400, "VALIDATION_ERROR", query.message);
    const status = connectors.getStatus(googleCallbackUri(c));
    if (!status.connected) {
      return c.json<CalendarAgendaResponse>(
        { connected: false, accountEmail: status.accountEmail, events: [] },
        200,
      );
    }
    const { timeMin, timeMax } = buildCalendarTimeWindow(
      (clock?.() ?? new Date()).getTime(),
      query.days,
    );
    try {
      const events = await connectors.listCalendarEvents({
        timeMin,
        timeMax,
        maxResults: query.limit,
      });
      return c.json<CalendarAgendaResponse>(
        {
          connected: true,
          accountEmail: status.accountEmail,
          events: events.map((event) => {
            const sanitized = event.redactions
              ? { value: event, redactions: event.redactions }
              : sanitizeCalendarEvent(event);
            return toCalendarAgendaEventDto(event, sanitized.value, sanitized.redactions);
          }),
        },
        200,
      );
    } catch (error) {
      if (isGoogleDisconnectedError(error)) {
        return c.json<CalendarAgendaResponse>(
          { connected: false, accountEmail: status.accountEmail, events: [] },
          200,
        );
      }
      return apiError(
        c,
        502,
        "CALENDAR_AGENDA_FAILED",
        error instanceof Error ? error.message : "Unable to load calendar agenda",
      );
    }
  });

  app.get("/api/connectors/gmail/messages/:messageId", async (c) => {
    const messageId = c.req.param("messageId");
    if (!isValidGmailMessageId(messageId)) {
      return apiError(c, 400, "GMAIL_MESSAGE_ID_INVALID", "Gmail message ID is invalid");
    }
    const status = connectors.getStatus(googleCallbackUri(c));
    if (status.needsReauth) {
      return apiError(
        c,
        409,
        "GOOGLE_REAUTH_REQUIRED",
        status.lastError ??
          "Google Workspace authorization expired. Reconnect it from the Connectors page.",
      );
    }
    if (!status.connected) {
      return apiError(
        c,
        404,
        "GOOGLE_NOT_CONNECTED",
        "Google Workspace is not connected. Connect it from the Connectors page.",
      );
    }
    try {
      const message = await connectors.getGmailMessage(messageId);
      const body: GmailMessageDetailResponse = {
        message: {
          id: message.id,
          threadId: message.threadId,
          sender: message.from ?? "",
          to: message.to,
          cc: message.cc,
          subject: message.subject ?? "",
          snippet: message.snippet ?? "",
          body: message.body,
          date: message.date,
          redacted: Boolean(message.redactions && message.redactions.total > 0),
          redactionNotice: message.redactions?.notice ?? null,
        },
      };
      return c.json(body, 200);
    } catch (error) {
      const mapped = mapGmailMessageError(error);
      return apiError(c, mapped.status, mapped.code, mapped.message);
    }
  });

  app.put("/api/connectors/google/credentials", async (c) => {
    const parsed = await readValidatedBody(c, googleCredentialsRequestSchema);
    if (!parsed.ok) return parsed.response;
    const body: ConnectorResponse = {
      connector: connectors.saveCredentials(parsed.data, googleCallbackUri(c)),
      permissions: connectors.getPermissions(),
    };
    return c.json(body, 200);
  });

  app.get("/api/connectors/google/authorize", (c) => {
    return c.redirect(connectors.beginAuthorization(googleCallbackUri(c)), 302);
  });

  app.get("/api/connectors/google/callback", async (c) => {
    const origin = requestOrigin(c);
    try {
      await connectors.completeAuthorization({
        state: c.req.query("state") || undefined,
        code: c.req.query("code") || undefined,
        error: c.req.query("error") || undefined,
        defaultRedirectUri: googleCallbackUri(c),
      });
      return c.redirect(buildGoogleOAuthRedirectUrl(origin, { ok: true }), 302);
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      return c.redirect(
        buildGoogleOAuthRedirectUrl(origin, { ok: false, message }),
        302,
      );
    }
  });

  app.delete("/api/connectors/google", async (c) => {
    await connectors.disconnect();
    const body: ConnectorResponse = {
      connector: connectors.getStatus(googleCallbackUri(c)),
      permissions: connectors.getPermissions(),
    };
    return c.json(body, 200);
  });

  app.put("/api/connectors/google/permissions", async (c) => {
    const parsed = await readValidatedBody(c, connectorPermissionsUpdateRequestSchema);
    if (!parsed.ok) return parsed.response;
    const body: ConnectorPermissionsResponse = {
      permissions: connectors.updatePermissions(parsed.data),
    };
    return c.json(body, 200);
  });
}
