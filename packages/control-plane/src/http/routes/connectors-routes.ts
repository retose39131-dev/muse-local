import type { Hono } from "hono";
import {
  connectorPermissionsUpdateRequestSchema,
  googleCredentialsRequestSchema,
  mcpServerCreateRequestSchema,
  mcpServerUpdateRequestSchema,
  mcpToolPolicyUpdateRequestSchema,
  type ConnectorListResponse,
  type ConnectorPermissionsResponse,
  type ConnectorResponse,
  type GmailInboxResponse,
  type GmailMessageDetailResponse,
  type McpServerListResponse,
  type McpServerResponse,
  type McpServerTestResponse,
  type McpToolPolicyResponse,
} from "@muse/shared";
import { GoogleApiError } from "../../connectors/google-api.js";
import {
  ConnectorError,
  type GoogleWorkspaceConnectorService,
} from "../../connectors/service.js";
import type { McpConnectorService } from "../../connectors/mcp/service.js";
import {
  apiError,
  googleCallbackUri,
  readValidatedBody,
  requestOrigin,
  type MuseAppEnv,
} from "../context.js";

export interface ConnectorRouteDeps {
  connectors: GoogleWorkspaceConnectorService;
  mcp: McpConnectorService;
}

const GMAIL_MESSAGE_ID_PATTERN = /^[A-Za-z0-9_-]{1,256}$/;

function isValidGmailMessageId(value: string): boolean {
  return GMAIL_MESSAGE_ID_PATTERN.test(value);
}

export function registerConnectorRoutes(
  app: Hono<MuseAppEnv>,
  deps: ConnectorRouteDeps,
): void {
  const { connectors, mcp } = deps;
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
      const body: GmailInboxResponse = {
        connected: false,
        accountEmail: status.accountEmail,
        messages: [],
      };
      return c.json(body, 200);
    }
    const requested = Number(c.req.query("limit") ?? "10");
    const maxResults =
      Number.isInteger(requested) && requested > 0
        ? Math.min(requested, 20)
        : 10;
    try {
      const messages = await connectors.listGmailMessages({
        query: "in:inbox",
        maxResults,
      });
      const body: GmailInboxResponse = {
        connected: true,
        accountEmail: status.accountEmail,
        messages: messages.map((message) => ({
          id: message.id,
          threadId: message.threadId,
          sender: message.from ?? "",
          subject: message.subject ?? "",
          snippet: message.snippet ?? "",
          date: message.date,
        })),
      };
      return c.json(body, 200);
    } catch (error) {
      if (
        error instanceof ConnectorError &&
        (error.code === "GOOGLE_NOT_CONNECTED" ||
          error.code === "GOOGLE_REAUTH_REQUIRED")
      ) {
        const body: GmailInboxResponse = {
          connected: false,
          accountEmail: status.accountEmail,
          messages: [],
        };
        return c.json(body, 200);
      }
      return apiError(
        c,
        502,
        "GMAIL_INBOX_FAILED",
        error instanceof Error ? error.message : "Unable to load Gmail inbox",
      );
    }
  });

  app.get("/api/connectors/gmail/messages/:messageId", async (c) => {
    const messageId = c.req.param("messageId");
    if (!isValidGmailMessageId(messageId)) {
      return apiError(
        c,
        400,
        "GMAIL_MESSAGE_ID_INVALID",
        "Gmail message ID is invalid",
      );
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
      if (error instanceof ConnectorError) {
        if (error.code === "GOOGLE_REAUTH_REQUIRED") {
          return apiError(c, 409, error.code, error.message);
        }
        if (error.code === "GOOGLE_NOT_CONNECTED") {
          return apiError(c, 404, error.code, error.message);
        }
        return apiError(c, 502, error.code, error.message);
      }
      if (error instanceof GoogleApiError && error.status === 404) {
        return apiError(
          c,
          404,
          "GMAIL_MESSAGE_NOT_FOUND",
          "Gmail message was not found",
        );
      }
      return apiError(
        c,
        502,
        "GMAIL_MESSAGE_FAILED",
        error instanceof Error ? error.message : "Unable to load Gmail message",
      );
    }
  });

  app.put("/api/connectors/google/credentials", async (c) => {
    const parsed = await readValidatedBody(c, googleCredentialsRequestSchema);
    if (!parsed.ok) return parsed.response;
    const connector = connectors.saveCredentials(
      parsed.data,
      googleCallbackUri(c),
    );
    const body: ConnectorResponse = {
      connector,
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
      return c.redirect(
        new URL("/?view=connectors&google=connected", origin).toString(),
        302,
      );
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      return c.redirect(
        new URL(
          `/?view=connectors&google=error&message=${encodeURIComponent(message)}`,
          origin,
        ).toString(),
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
    const parsed = await readValidatedBody(
      c,
      connectorPermissionsUpdateRequestSchema,
    );
    if (!parsed.ok) return parsed.response;
    const body: ConnectorPermissionsResponse = {
      permissions: connectors.updatePermissions(parsed.data),
    };
    return c.json(body, 200);
  });

  app.get("/api/connectors/mcp", (c) => {
    const body: McpServerListResponse = { servers: mcp.listServers() };
    return c.json(body, 200);
  });

  app.post("/api/connectors/mcp", async (c) => {
    const parsed = await readValidatedBody(c, mcpServerCreateRequestSchema);
    if (!parsed.ok) return parsed.response;
    const body: McpServerResponse = {
      server: await mcp.createServer(parsed.data),
    };
    return c.json(body, 201);
  });

  app.put("/api/connectors/mcp/:serverId", async (c) => {
    const parsed = await readValidatedBody(c, mcpServerUpdateRequestSchema);
    if (!parsed.ok) return parsed.response;
    const body: McpServerResponse = {
      server: await mcp.updateServer(c.req.param("serverId"), parsed.data),
    };
    return c.json(body, 200);
  });

  app.delete("/api/connectors/mcp/:serverId", async (c) => {
    await mcp.deleteServer(c.req.param("serverId"));
    return c.body(null, 204);
  });

  app.post("/api/connectors/mcp/:serverId/test", async (c) => {
    const body: McpServerTestResponse = await mcp.testServer(
      c.req.param("serverId"),
    );
    return c.json(body, 200);
  });

  app.post("/api/connectors/mcp/:serverId/enable", async (c) => {
    const body: McpServerResponse = {
      server: await mcp.enableServer(c.req.param("serverId")),
    };
    return c.json(body, 200);
  });

  app.post("/api/connectors/mcp/:serverId/disable", async (c) => {
    const body: McpServerResponse = {
      server: await mcp.disableServer(c.req.param("serverId")),
    };
    return c.json(body, 200);
  });

  app.post("/api/connectors/mcp/:serverId/refresh", async (c) => {
    const body: McpServerResponse = {
      server: await mcp.refreshServer(c.req.param("serverId")),
    };
    return c.json(body, 200);
  });

  app.put("/api/connectors/mcp/:serverId/tools/:toolRef/policy", async (c) => {
    const parsed = await readValidatedBody(c, mcpToolPolicyUpdateRequestSchema);
    if (!parsed.ok) return parsed.response;
    const body: McpToolPolicyResponse = await mcp.setToolPolicy(
      c.req.param("serverId"),
      c.req.param("toolRef"),
      parsed.data.effect,
    );
    return c.json(body, 200);
  });
}
