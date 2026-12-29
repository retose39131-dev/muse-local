import {
  BROWSER_PERMISSION_KEYS,
  CONNECTOR_ACCESSES,
  CONNECTOR_SERVICES,
  type BrowserPermissionEffect,
  type BrowserPermissionKey,
  type BrowserPermissionMatrix,
  type PermissionOverviewItem,
  type PermissionPresetValue,
  type PermissionPresetsDto,
} from "@muse/shared";
import type {
  artifacts,
  connectorMcpServers,
  connectorMcpTools,
  connectorPermissionSettings,
  routines,
  sentinelPassthroughDomains,
  sentinelPolicies,
} from "../db/schema.js";

export type PolicyOverviewRow = typeof sentinelPolicies.$inferSelect;
export type ConnectorPermissionOverrideRow =
  typeof connectorPermissionSettings.$inferSelect;
export type McpServerOverviewRow = typeof connectorMcpServers.$inferSelect;
export type McpToolOverviewRow = typeof connectorMcpTools.$inferSelect;
export type ArtifactOverviewRow = typeof artifacts.$inferSelect;
export type RoutineOverviewRow = typeof routines.$inferSelect;
export type PassthroughDomainOverviewRow =
  typeof sentinelPassthroughDomains.$inferSelect;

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

export function policyMatchDetail(policy: PolicyOverviewRow): string {
  const parts: string[] = [];
  if (policy.target) parts.push(`target=${policy.target}`);
  if (policy.connector) parts.push(`connector=${policy.connector}`);
  if (policy.action) parts.push(`action=${policy.action}`);
  if (policy.host) parts.push(`host=${policy.host}`);
  if (policy.method) parts.push(`method=${policy.method}`);
  if (policy.path) parts.push(`path=${policy.path}`);
  return parts.join(" · ") || policy.name;
}

export function isWebsitePolicy(policy: PolicyOverviewRow): boolean {
  return Boolean(policy.host);
}

export function isConnectorPolicy(policy: PolicyOverviewRow): boolean {
  return !policy.host && Boolean(policy.connector);
}

export function isToolPolicy(policy: PolicyOverviewRow): boolean {
  if (policy.host || policy.connector) return false;
  return Boolean(
    policy.target || policy.action || policy.path || policy.method,
  );
}

export function permissionEffect(
  raw: string | undefined,
): BrowserPermissionEffect {
  return raw === "ask" || raw === "deny" || raw === "allow" ? raw : "ask";
}

export function buildBrowserPermissionItems(
  permissions: BrowserPermissionMatrix,
): PermissionOverviewItem[] {
  return BROWSER_PERMISSION_KEYS.map((key) => {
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
  });
}

export function buildPermissionPresetItems(
  presets: PermissionPresetsDto,
): PermissionOverviewItem[] {
  const presetDetail = (value: PermissionPresetValue): string =>
    value === "always" ? "Always ask" : "Ask before some actions";
  return [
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
}

export function buildConnectorOverviewItems(input: {
  presets: PermissionPresetsDto;
  overrides: readonly ConnectorPermissionOverrideRow[];
  mcpServers: readonly McpServerOverviewRow[];
  mcpTools: readonly McpToolOverviewRow[];
  policies: readonly PolicyOverviewRow[];
}): PermissionOverviewItem[] {
  const items: PermissionOverviewItem[] = [];
  for (const service of CONNECTOR_SERVICES) {
    for (const access of CONNECTOR_ACCESSES) {
      const override = input.overrides.find(
        (row) => row.connector === service && row.access === access,
      );
      const fallback: BrowserPermissionEffect =
        access === "read" ? "allow" : "ask";
      const effective: BrowserPermissionEffect =
        input.presets.connectorDefault === "always"
          ? "ask"
          : override
            ? permissionEffect(override.effect)
            : fallback;
      const detail =
        input.presets.connectorDefault === "always"
          ? "Preset: Always ask"
          : override
            ? "Custom override"
            : "Default permission";
      items.push({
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

  for (const row of input.mcpServers) {
    const toolCount = input.mcpTools.filter(
      (tool) => tool.serverId === row.id,
    ).length;
    const suffix =
      toolCount > 0
        ? ` · ${toolCount} ${toolCount === 1 ? "tool" : "tools"}`
        : "";
    items.push({
      id: `mcp:${row.id}`,
      name: `MCP · ${row.name}`,
      detail: `${row.transport} · ${row.status}${suffix}`,
      effect: null,
      kind: "mcp",
      referenceId: row.id,
      navigateTab: "connectors",
    });
  }

  for (const policy of input.policies.filter(isConnectorPolicy)) {
    items.push({
      id: policy.id,
      name: policy.name,
      detail: policyMatchDetail(policy),
      effect: permissionEffect(policy.effect),
      kind: "connector",
      referenceId: policy.id,
      navigateTab: "connectors",
    });
  }

  return items;
}

export function buildPolicyOverviewSections(
  policies: readonly PolicyOverviewRow[],
): {
  toolPolicyItems: PermissionOverviewItem[];
  websiteItems: PermissionOverviewItem[];
} {
  const toolPolicyItems: PermissionOverviewItem[] = policies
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

  const websiteItems: PermissionOverviewItem[] = policies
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

  return { toolPolicyItems, websiteItems };
}

export function buildSpaceOverviewItems(
  artifactRows: readonly ArtifactOverviewRow[],
): PermissionOverviewItem[] {
  return artifactRows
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
}

export function buildRoutineOverviewItems(
  routineRows: readonly RoutineOverviewRow[],
): PermissionOverviewItem[] {
  return routineRows.map((routine) => ({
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
}

export function buildDirectNetworkOverviewItems(
  domainRows: readonly PassthroughDomainOverviewRow[],
): PermissionOverviewItem[] {
  return domainRows.map((domain) => ({
    id: domain.id,
    name: domain.domain,
    detail: domain.description,
    effect: domain.enabled ? ("allow" as const) : ("deny" as const),
    kind: "direct_network" as const,
    referenceId: domain.id,
  }));
}
