import { asc } from "drizzle-orm";
import {
  BROWSER_PERMISSION_KEYS,
  CONNECTOR_ACCESSES,
  CONNECTOR_SERVICES,
  type BrowserPermissionEffect,
  type BrowserPermissionKey,
  type BrowserPermissionMatrix,
  type PermissionOverviewGroup,
  type PermissionOverviewItem,
  type PermissionPresetValue,
  type PermissionPresetsDto,
  type PermissionsOverviewResponse,
} from "@muse/shared";
import type { MuseDatabase } from "../db/client.js";
import {
  artifacts,
  connectorMcpServers,
  connectorMcpTools,
  connectorPermissionSettings,
  routines,
  sentinelPassthroughDomains,
  sentinelPolicies,
} from "../db/schema.js";

const BROWSER_PERMISSION_COPY: Record<
  BrowserPermissionKey,
  { name: string; detail: string }
> = {
  visit: {
    name: "Visit websites",
    detail: "Open pages and read their content inside the Sandbox browser.",
  },
  form: {
    name: "Submit forms",
    detail: "Submit forms, place orders or send messages on a page.",
  },
  download: {
    name: "Download files",
    detail: "Download remote files into the Sandbox workspace.",
  },
  upload: {
    name: "Upload files",
    detail: "Upload workspace files to a website.",
  },
  credentials: {
    name: "Fill credentials",
    detail:
      "Fill passwords or payment details. Takeover is always recommended.",
  },
};

type PolicyOverviewRow = typeof sentinelPolicies.$inferSelect;

function policyMatchDetail(policy: PolicyOverviewRow): string {
  const parts: string[] = [];
  if (policy.target) parts.push(`target=${policy.target}`);
  if (policy.connector) parts.push(`connector=${policy.connector}`);
  if (policy.action) parts.push(`action=${policy.action}`);
  if (policy.host) parts.push(`host=${policy.host}`);
  if (policy.method) parts.push(`method=${policy.method}`);
  if (policy.path) parts.push(`path=${policy.path}`);
  return parts.join(" · ") || policy.name;
}

function isWebsitePolicy(policy: PolicyOverviewRow): boolean {
  return Boolean(policy.host);
}

function isConnectorPolicy(policy: PolicyOverviewRow): boolean {
  return !policy.host && Boolean(policy.connector);
}

function isToolPolicy(policy: PolicyOverviewRow): boolean {
  if (policy.host || policy.connector) return false;
  return Boolean(
    policy.target || policy.action || policy.path || policy.method,
  );
}

export function permissionEffect(raw: string | undefined): BrowserPermissionEffect {
  return raw === "ask" || raw === "deny" || raw === "allow" ? raw : "ask";
}

export interface SecurityOverviewInput {
  db: MuseDatabase;
  permissions: BrowserPermissionMatrix;
  presets: PermissionPresetsDto;
}

export function buildSecurityOverview(
  input: SecurityOverviewInput,
): PermissionsOverviewResponse {
  const { db, permissions, presets } = input;

  const browserItems: PermissionOverviewItem[] = BROWSER_PERMISSION_KEYS.map(
    (key) => {
      const copy = BROWSER_PERMISSION_COPY[key];
      return {
        id: `browser:${key}`,
        name: copy.name,
        detail: copy.detail,
        effect: permissions[key],
        kind: "browser" as const,
        referenceId: key,
        navigateTab: "browser" as const,
        editable: true,
      };
    },
  );

  const presetDetail = (value: PermissionPresetValue): string =>
    value === "always" ? "Always ask" : "Ask before some actions";
  const presetItems: PermissionOverviewItem[] = [
    {
      id: "preset:connectorDefault",
      name: "Connector presets",
      detail: presetDetail(presets.connectorDefault),
      effect: null,
      kind: "preset" as const,
      referenceId: "connectorDefault",
      navigateTab: "permissions" as const,
      presetValue: presets.connectorDefault,
    },
    {
      id: "preset:networkDefault",
      name: "Network access presets",
      detail: presetDetail(presets.networkDefault),
      effect: null,
      kind: "preset" as const,
      referenceId: "networkDefault",
      navigateTab: "permissions" as const,
      presetValue: presets.networkDefault,
    },
  ];

  const connectorOverrideRows = db
    .select()
    .from(connectorPermissionSettings)
    .all();
  const connectorItems: PermissionOverviewItem[] = [];
  for (const service of CONNECTOR_SERVICES) {
    for (const access of CONNECTOR_ACCESSES) {
      const override = connectorOverrideRows.find(
        (row) => row.connector === service && row.access === access,
      );
      const fallback: BrowserPermissionEffect =
        access === "read" ? "allow" : "ask";
      const effective: BrowserPermissionEffect =
        presets.connectorDefault === "always"
          ? "ask"
          : override
            ? permissionEffect(override.effect)
            : fallback;
      const detail =
        presets.connectorDefault === "always"
          ? "Preset: Always ask"
          : override
            ? "Custom override"
            : "Default permission";
      connectorItems.push({
        id: `${service}:${access}`,
        name: `${service} (${access})`,
        detail,
        effect: effective,
        kind: "connector",
        referenceId: `${service}:${access}`,
        navigateTab: "connectors",
      });
    }
  }

  const mcpToolRows = db.select().from(connectorMcpTools).all();
  for (const row of db
    .select()
    .from(connectorMcpServers)
    .orderBy(asc(connectorMcpServers.createdAt))
    .all()) {
    const toolCount = mcpToolRows.filter(
      (tool) => tool.serverId === row.id,
    ).length;
    const suffix =
      toolCount > 0
        ? ` · ${toolCount} ${toolCount === 1 ? "tool" : "tools"}`
        : "";
    connectorItems.push({
      id: `mcp:${row.id}`,
      name: `MCP · ${row.name}`,
      detail: `${row.transport} · ${row.status}${suffix}`,
      effect: null,
      kind: "mcp",
      referenceId: row.id,
      navigateTab: "connectors",
    });
  }

  const policyRows = db
    .select()
    .from(sentinelPolicies)
    .orderBy(asc(sentinelPolicies.priority), asc(sentinelPolicies.createdAt))
    .all();

  for (const policy of policyRows.filter(isConnectorPolicy)) {
    connectorItems.push({
      id: policy.id,
      name: policy.name,
      detail: policyMatchDetail(policy),
      effect: permissionEffect(policy.effect),
      kind: "connector",
      referenceId: policy.id,
      navigateTab: "connectors",
    });
  }

  const toolPolicyItems: PermissionOverviewItem[] = policyRows
    .filter(isToolPolicy)
    .map((policy) => ({
      id: policy.id,
      name: policy.name,
      detail: policyMatchDetail(policy),
      effect: permissionEffect(policy.effect),
      kind: "tool_policy" as const,
      referenceId: policy.id,
      editable: true,
    }));

  const websiteItems: PermissionOverviewItem[] = policyRows
    .filter(isWebsitePolicy)
    .map((policy) => ({
      id: policy.id,
      name: policy.host ?? policy.name,
      detail: policy.name,
      effect: permissionEffect(policy.effect),
      kind: "website_policy" as const,
      referenceId: policy.id,
      editable: true,
    }));

  const spaceItems: PermissionOverviewItem[] = db
    .select()
    .from(artifacts)
    .orderBy(asc(artifacts.createdAt))
    .all()
    .filter((artifact) => artifact.mimeType === "text/html")
    .map((artifact) => ({
      id: artifact.id,
      name: artifact.title,
      detail: artifact.fileName,
      effect: null,
      kind: "space" as const,
      referenceId: artifact.id,
      navigateTab: "library" as const,
    }));

  const routineItems: PermissionOverviewItem[] = db
    .select()
    .from(routines)
    .orderBy(asc(routines.createdAt))
    .all()
    .map((routine) => ({
      id: routine.id,
      name: routine.name,
      detail: routine.enabled
        ? routine.cronExpression ??
          (routine.runAt !== null
            ? new Date(routine.runAt).toISOString()
            : "one-shot")
        : "paused",
      effect: null,
      kind: "routine" as const,
      referenceId: routine.id,
      navigateTab: "notifications" as const,
    }));

  const directNetworkItems: PermissionOverviewItem[] = db
    .select()
    .from(sentinelPassthroughDomains)
    .orderBy(asc(sentinelPassthroughDomains.createdAt))
    .all()
    .map((domain) => ({
      id: domain.id,
      name: domain.domain,
      detail: domain.description,
      effect: domain.enabled ? ("allow" as const) : ("deny" as const),
      kind: "direct_network" as const,
      referenceId: domain.id,
    }));

  const groups: PermissionOverviewGroup[] = [
    {
      id: "browser_permissions",
      count: browserItems.length,
      items: browserItems,
    },
    {
      id: "permission_presets",
      count: presetItems.length,
      items: presetItems,
    },
    { id: "connectors", count: connectorItems.length, items: connectorItems },
    {
      id: "tool_policies",
      count: toolPolicyItems.length,
      items: toolPolicyItems,
    },
    { id: "websites", count: websiteItems.length, items: websiteItems },
    { id: "spaces", count: spaceItems.length, items: spaceItems },
    { id: "routines", count: routineItems.length, items: routineItems },
    {
      id: "direct_network",
      count: directNetworkItems.length,
      items: directNetworkItems,
    },
  ];
  return { groups };
}
