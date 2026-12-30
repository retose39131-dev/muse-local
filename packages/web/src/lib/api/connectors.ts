import type {
  BrowserClearCookiesResponse,
  BrowserReleaseResponse,
  BrowserStateResponse,
  BrowserTakeoverResponse,
  CalendarAgendaResponse,
  ConnectorListResponse,
  ConnectorPermissionsResponse,
  ConnectorPermissionsUpdateRequest,
  ConnectorResponse,
  GmailInboxResponse,
  GmailMessageDetailResponse,
  GoogleCredentialsRequest,
  McpServerCreateRequest,
  McpServerListResponse,
  McpServerResponse,
  McpServerTestResponse,
  McpServerUpdateRequest,
  McpToolPolicyResponse,
  WebsiteCredentialCreateRequest,
  WebsiteCredentialListResponse,
  WebsiteCredentialResponse,
  WebsiteCredentialRevealResponse,
  WebsiteCredentialUpdateRequest,
} from "@muse/shared";
import { request } from "./http";

export const connectorsApi = {
  browserState: (threadId?: string) => {
    const query = new URLSearchParams();
    if (threadId) query.set("threadId", threadId);
    const suffix = query.toString() ? `?${query.toString()}` : "";
    return request<BrowserStateResponse>(`/api/browser/state${suffix}`);
  },
  takeoverBrowser: (body: { threadId?: string; runId?: string } = {}) =>
    request<BrowserTakeoverResponse>("/api/browser/takeover", {
      method: "POST",
      body: JSON.stringify(body),
    }),
  releaseBrowser: (body: { threadId?: string; runId?: string } = {}) =>
    request<BrowserReleaseResponse>("/api/browser/release", {
      method: "POST",
      body: JSON.stringify(body),
    }),
  clearBrowserCookies: () =>
    request<BrowserClearCookiesResponse>("/api/browser/clear-cookies", {
      method: "POST",
    }),
  browserThumbnailUrl: (runId?: string, nonce?: number) => {
    const query = new URLSearchParams();
    if (runId) query.set("runId", runId);
    if (nonce !== undefined) query.set("t", String(nonce));
    const suffix = query.toString() ? `?${query.toString()}` : "";
    return `/api/browser/thumbnail${suffix}`;
  },
  websiteCredentials: () =>
    request<WebsiteCredentialListResponse>("/api/credentials"),
  createWebsiteCredential: (body: WebsiteCredentialCreateRequest) =>
    request<WebsiteCredentialResponse>("/api/credentials", {
      method: "POST",
      body: JSON.stringify(body),
    }),
  updateWebsiteCredential: (
    credentialId: string,
    body: WebsiteCredentialUpdateRequest,
  ) =>
    request<WebsiteCredentialResponse>(
      `/api/credentials/${encodeURIComponent(credentialId)}`,
      {
        method: "PUT",
        body: JSON.stringify(body),
      },
    ),
  deleteWebsiteCredential: (credentialId: string) =>
    request<void>(`/api/credentials/${encodeURIComponent(credentialId)}`, {
      method: "DELETE",
    }),
  revealWebsiteCredential: (credentialId: string) =>
    request<WebsiteCredentialRevealResponse>(
      `/api/credentials/${encodeURIComponent(credentialId)}/reveal`,
      { method: "POST" },
    ),
  connectors: () => request<ConnectorListResponse>("/api/connectors"),
  gmailInbox: (limit = 10) =>
    request<GmailInboxResponse>(`/api/connectors/gmail/inbox?limit=${limit}`),
  gmailMessage: (messageId: string) =>
    request<GmailMessageDetailResponse>(
      `/api/connectors/gmail/messages/${encodeURIComponent(messageId)}`,
    ),
  calendarEvents: (options: { days?: number; limit?: number } = {}) => {
    const query = new URLSearchParams();
    if (options.days !== undefined) query.set("days", String(options.days));
    if (options.limit !== undefined) query.set("limit", String(options.limit));
    const suffix = query.toString() ? `?${query.toString()}` : "";
    return request<CalendarAgendaResponse>(
      `/api/connectors/calendar/events${suffix}`,
    );
  },
  saveGoogleCredentials: (body: GoogleCredentialsRequest) =>
    request<ConnectorResponse>("/api/connectors/google/credentials", {
      method: "PUT",
      body: JSON.stringify(body),
    }),
  disconnectGoogle: () =>
    request<ConnectorResponse>("/api/connectors/google", {
      method: "DELETE",
    }),
  updateConnectorPermissions: (body: ConnectorPermissionsUpdateRequest) =>
    request<ConnectorPermissionsResponse>("/api/connectors/google/permissions", {
      method: "PUT",
      body: JSON.stringify(body),
    }),
  mcpServers: () =>
    request<McpServerListResponse>("/api/connectors/mcp"),
  createMcpServer: (body: McpServerCreateRequest) =>
    request<McpServerResponse>("/api/connectors/mcp", {
      method: "POST",
      body: JSON.stringify(body),
    }),
  updateMcpServer: (serverId: string, body: McpServerUpdateRequest) =>
    request<McpServerResponse>(
      `/api/connectors/mcp/${encodeURIComponent(serverId)}`,
      {
        method: "PUT",
        body: JSON.stringify(body),
      },
    ),
  deleteMcpServer: (serverId: string) =>
    request<void>(`/api/connectors/mcp/${encodeURIComponent(serverId)}`, {
      method: "DELETE",
    }),
  testMcpServer: (serverId: string) =>
    request<McpServerTestResponse>(
      `/api/connectors/mcp/${encodeURIComponent(serverId)}/test`,
      { method: "POST" },
    ),
  enableMcpServer: (serverId: string) =>
    request<McpServerResponse>(
      `/api/connectors/mcp/${encodeURIComponent(serverId)}/enable`,
      { method: "POST" },
    ),
  disableMcpServer: (serverId: string) =>
    request<McpServerResponse>(
      `/api/connectors/mcp/${encodeURIComponent(serverId)}/disable`,
      { method: "POST" },
    ),
  refreshMcpServer: (serverId: string) =>
    request<McpServerResponse>(
      `/api/connectors/mcp/${encodeURIComponent(serverId)}/refresh`,
      { method: "POST" },
    ),
  updateMcpServerPolicy: (
    serverId: string,
    effect: "allow" | "ask" | "deny",
  ) =>
    request<McpServerResponse>(
      `/api/connectors/mcp/${encodeURIComponent(serverId)}/policy`,
      {
        method: "PUT",
        body: JSON.stringify({ effect }),
      },
    ),
  updateMcpToolPolicy: (
    serverId: string,
    toolRef: string,
    effect: "allow" | "ask" | "deny",
  ) =>
    request<McpToolPolicyResponse>(
      `/api/connectors/mcp/${encodeURIComponent(serverId)}/tools/${encodeURIComponent(toolRef)}/policy`,
      {
        method: "PUT",
        body: JSON.stringify({ effect }),
      },
    ),
};
