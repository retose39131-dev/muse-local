import {
  CONNECTOR_SERVICES,
  MCP_MANAGED_POLICY_DESCRIPTION,
  type BrowserPermissionEffect,
  type ConnectorServiceId,
  type PermissionOverviewItem,
  type PermissionPresetValue,
  type PermissionPresetsDto,
} from "@muse/shared";
import {
  isConnectorPolicy,
  permissionEffect,
  policyMatchDetail,
  type ConnectorConnectionOverviewRow,
  type ConnectorPermissionOverrideRow,
  type McpServerOverviewRow,
  type McpToolOverviewRow,
  type PolicyOverviewRow,
} from "./security-overview-helpers.js";

export { MCP_MANAGED_POLICY_DESCRIPTION };

const CONNECTOR_SERVICE_LABELS: Record<ConnectorServiceId, string> = {
  gmail: "Gmail",
  calendar: "Google Calendar",
};

function effectTitle(effect: BrowserPermissionEffect): string {
  switch (effect) {
    case "allow":
      return "Allow";
    case "ask":
      return "Ask";
    case "deny":
      return "Deny";
  }
}

function mcpStatusLabel(status: string, enabled: boolean): string {
  if (!enabled) return "Disabled";
  switch (status) {
    case "connected":
      return "Connected";
    case "error":
      return "Connection error";
    case "starting":
      return "Connecting";
    default:
      return "Disconnected";
  }
}

function isPolicyEnabled(policy: PolicyOverviewRow): boolean {
  return Boolean(policy.enabled);
}

/**
 * Mirrors Sentinel's `evaluatePolicy` precedence for an MCP tool:
 * 1. Any enabled matching `deny` policy (tool-specific or server-wide) wins.
 * 2. Otherwise the most specific enabled `allow`/`ask` policy wins
 *    (exact action beats server-wide wildcard, then lowest priority / earliest).
 * 3. Only when no enabled explicit policy matches does `connectorDefault === "always"`
 *    override the tool's fallback `defaultEffect`.
 */
function resolveEffectiveMcpToolEffect(
  tool: McpToolOverviewRow,
  serverPolicies: readonly PolicyOverviewRow[],
  policyById: ReadonlyMap<string, PolicyOverviewRow>,
  connectorDefault: PermissionPresetValue,
): BrowserPermissionEffect {
  const toolNameLower = tool.name.toLowerCase();
  const matched: PolicyOverviewRow[] = [];
  const seenIds = new Set<string>();

  const linked = tool.policyId ? policyById.get(tool.policyId) : undefined;
  for (const policy of serverPolicies) {
    if (seenIds.has(policy.id)) continue;
    if (
      policy.action === null ||
      policy.action.toLowerCase() === toolNameLower
    ) {
      matched.push(policy);
      seenIds.add(policy.id);
    }
  }
  if (linked && isPolicyEnabled(linked) && !seenIds.has(linked.id)) {
    matched.push(linked);
    seenIds.add(linked.id);
    matched.sort((a, b) => a.priority - b.priority || a.createdAt - b.createdAt);
  }

  if (matched.some((policy) => policy.effect === "deny")) {
    return "deny";
  }

  // `serverPolicies` is already ordered by priority ASC, createdAt ASC.
  // Exact-action policies have higher specificity than server-wide (`action === null`).
  const exact = matched.find(
    (policy) =>
      (policy.effect === "allow" || policy.effect === "ask") &&
      policy.action !== null,
  );
  if (exact) return permissionEffect(exact.effect);

  const wildcard = matched.find(
    (policy) => policy.effect === "allow" || policy.effect === "ask",
  );
  if (wildcard) return permissionEffect(wildcard.effect);

  if (connectorDefault === "always") return "ask";
  return permissionEffect(tool.defaultEffect);
}

function summarizeMcpToolEffects(
  server: McpServerOverviewRow,
  tools: readonly McpToolOverviewRow[],
  serverPolicies: readonly PolicyOverviewRow[],
  policyById: ReadonlyMap<string, PolicyOverviewRow>,
  connectorDefault: PermissionPresetValue,
): { effect: BrowserPermissionEffect | null; detail: string } {
  const statusText = mcpStatusLabel(server.status, server.enabled);
  if (tools.length === 0) {
    return { effect: null, detail: statusText };
  }
  let allow = 0;
  let ask = 0;
  let deny = 0;
  for (const tool of tools) {
    const effective = resolveEffectiveMcpToolEffect(
      tool,
      serverPolicies,
      policyById,
      connectorDefault,
    );
    if (effective === "allow") allow += 1;
    else if (effective === "deny") deny += 1;
    else ask += 1;
  }
  const countLabel = `${tools.length} ${tools.length === 1 ? "tool" : "tools"}`;
  if (allow === tools.length) {
    return { effect: "allow", detail: `${statusText} · ${countLabel} · All allow` };
  }
  if (ask === tools.length) {
    return { effect: "ask", detail: `${statusText} · ${countLabel} · All ask` };
  }
  if (deny === tools.length) {
    return { effect: "deny", detail: `${statusText} · ${countLabel} · All deny` };
  }
  const breakdown: string[] = [];
  if (allow > 0) breakdown.push(`${allow} allow`);
  if (ask > 0) breakdown.push(`${ask} ask`);
  if (deny > 0) breakdown.push(`${deny} deny`);
  return {
    effect: null,
    detail: `${statusText} · ${countLabel} · ${breakdown.join(" · ")}`,
  };
}

export function buildConnectorOverviewItems(input: {
  presets: PermissionPresetsDto;
  connections?: readonly ConnectorConnectionOverviewRow[];
  overrides: readonly ConnectorPermissionOverrideRow[];
  mcpServers: readonly McpServerOverviewRow[];
  mcpTools: readonly McpToolOverviewRow[];
  policies: readonly PolicyOverviewRow[];
}): PermissionOverviewItem[] {
  const items: PermissionOverviewItem[] = [];
  const googleConnected = (input.connections ?? []).some(
    (conn) =>
      conn.provider === "google" &&
      (conn.status === "connected" || conn.status === "needs_reauth"),
  );

  for (const service of CONNECTOR_SERVICES) {
    const readOverride = input.overrides.find(
      (row) => row.connector === service && row.access === "read",
    );
    const writeOverride = input.overrides.find(
      (row) => row.connector === service && row.access === "write",
    );
    if (!googleConnected && !readOverride && !writeOverride) continue;

    const readEffective: BrowserPermissionEffect =
      input.presets.connectorDefault === "always"
        ? "ask"
        : readOverride
          ? permissionEffect(readOverride.effect)
          : "allow";
    const writeEffective: BrowserPermissionEffect =
      input.presets.connectorDefault === "always"
        ? "ask"
        : writeOverride
          ? permissionEffect(writeOverride.effect)
          : "ask";
    const unifiedEffect =
      readEffective === writeEffective ? readEffective : null;
    const detail =
      input.presets.connectorDefault === "always"
        ? "Preset: Always ask"
        : `Read: ${effectTitle(readEffective)} · Write: ${effectTitle(writeEffective)}`;

    items.push({
      id: `connector:${service}`,
      name: CONNECTOR_SERVICE_LABELS[service],
      detail,
      effect: unifiedEffect,
      kind: "connector",
      referenceId: service,
      navigateTab: "connectors",
    });
  }

  // Build policy indices once for all MCP servers.
  const policyById = new Map<string, PolicyOverviewRow>();
  const enabledPoliciesByConnector = new Map<string, PolicyOverviewRow[]>();
  for (const policy of input.policies) {
    policyById.set(policy.id, policy);
    if (!isPolicyEnabled(policy) || !policy.connector) continue;
    const key = policy.connector.toLowerCase();
    const bucket = enabledPoliciesByConnector.get(key) ?? [];
    bucket.push(policy);
    enabledPoliciesByConnector.set(key, bucket);
  }

  const toolsByServer = new Map<string, McpToolOverviewRow[]>();
  const managedMcpPolicyIds = new Set<string>();
  for (const tool of input.mcpTools) {
    const bucket = toolsByServer.get(tool.serverId) ?? [];
    bucket.push(tool);
    toolsByServer.set(tool.serverId, bucket);
    if (tool.policyId) managedMcpPolicyIds.add(tool.policyId);
  }

  for (const row of input.mcpServers) {
    const serverTools = toolsByServer.get(row.id) ?? [];
    const serverPolicies =
      enabledPoliciesByConnector.get(`mcp:${row.id.toLowerCase()}`) ?? [];
    const summary = summarizeMcpToolEffects(
      row,
      serverTools,
      serverPolicies,
      policyById,
      input.presets.connectorDefault,
    );
    items.push({
      id: `mcp:${row.id}`,
      name: row.name,
      detail: summary.detail,
      effect: summary.effect,
      kind: "mcp",
      referenceId: row.id,
      navigateTab: "connectors",
    });
  }

  for (const policy of input.policies.filter(isConnectorPolicy)) {
    if (
      managedMcpPolicyIds.has(policy.id) ||
      policy.description === MCP_MANAGED_POLICY_DESCRIPTION
    ) {
      continue;
    }
    items.push({
      id: policy.id,
      name: policy.name,
      detail: policyMatchDetail(policy),
      effect: permissionEffect(policy.effect),
      kind: "connector",
      referenceId: policy.id,
      navigateTab: "connectors",
      editable: true,
    });
  }

  return items;
}
