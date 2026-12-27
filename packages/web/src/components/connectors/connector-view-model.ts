import type { ComponentType } from "react";
import type { McpServerDto } from "@muse/shared";
import { Calendar, Mail, Plug, Server } from "lucide-react";

export interface IntegrationRow {
  id: string;
  name: string;
  description: string;
  category: string;
  connected: boolean;
  featured: boolean;
  target: string;
  icon: ComponentType<{ className?: string }>;
}

export type ConnectorDirectoryTab = "available" | "connected";

export interface ConnectorDirectoryState {
  featured: IntegrationRow[];
  visibleRows: IntegrationRow[];
  groupedVisible: Map<string, IntegrationRow[]>;
  hiddenCount: number;
  nonFeaturedCount: number;
}

function mcpStatusLabel(status: string, t: (key: string) => string): string {
  switch (status) {
    case "connected":
      return t("Connected");
    case "starting":
      return t("Starting");
    case "error":
      return t("Error");
    default:
      return t("Not connected");
  }
}

export function buildIntegrationRows({
  googleConnected,
  servers,
  t,
}: {
  googleConnected: boolean;
  servers: McpServerDto[];
  t: (key: string) => string;
}): IntegrationRow[] {
  const mcpConnected = servers.length > 0;
  return [
    {
      id: "gmail",
      name: "Gmail",
      description: t("Read, draft and send emails with your permission."),
      category: t("Productivity"),
      connected: googleConnected,
      featured: true,
      target: "google-connector-card",
      icon: Mail,
    },
    {
      id: "calendar",
      name: "Google Calendar",
      description: t("Manage events, schedules and reminders."),
      category: t("Productivity"),
      connected: googleConnected,
      featured: true,
      target: "google-connector-card",
      icon: Calendar,
    },
    {
      id: "mcp",
      name: "MCP Server",
      description: t("Connect any remote HTTP/SSE or local stdio MCP service."),
      category: t("Developer"),
      connected: mcpConnected,
      featured: true,
      target: "mcp-connector-panel",
      icon: Plug,
    },
    {
      id: "google-workspace",
      name: "Google Workspace",
      description: t("Gmail + Google Calendar OAuth connector"),
      category: t("Productivity"),
      connected: googleConnected,
      featured: false,
      target: "google-connector-card",
      icon: Plug,
    },
    ...servers.map<IntegrationRow>((server) => ({
      id: `mcp-server-${server.id}`,
      name: server.name,
      description: `${t("Custom MCP")} · ${server.transport} · ${mcpStatusLabel(server.status, t)}`,
      category: t("Custom MCP"),
      connected: server.enabled && server.status === "connected",
      featured: false,
      target: "mcp-connector-panel",
      icon: Server,
    })),
  ];
}

export function buildConnectorDirectory(
  rows: IntegrationRow[],
  {
    search,
    tab,
    showAll,
  }: { search: string; tab: ConnectorDirectoryTab; showAll: boolean },
): ConnectorDirectoryState {
  const needle = search.trim().toLowerCase();
  const filtered = rows.filter((item) => {
    if (
      needle &&
      !`${item.name} ${item.description} ${item.category}`.toLowerCase().includes(needle)
    ) {
      return false;
    }
    return tab === "connected" ? item.connected : !item.connected;
  });
  const featured = filtered.filter((item) => item.featured);
  const nonFeatured = filtered.filter((item) => !item.featured);
  const visibleRows = showAll ? nonFeatured : nonFeatured.slice(0, 1);
  const hiddenCount = Math.max(0, nonFeatured.length - 1);
  const groupedVisible = new Map<string, IntegrationRow[]>();
  for (const row of visibleRows) {
    const group = groupedVisible.get(row.category) ?? [];
    group.push(row);
    groupedVisible.set(row.category, group);
  }
  return {
    featured,
    visibleRows,
    groupedVisible,
    hiddenCount,
    nonFeaturedCount: nonFeatured.length,
  };
}
