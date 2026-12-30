import type {
  McpToolAnnotations,
  PolicyDto,
  PolicyEffect,
} from "@muse/shared";
import type { SentinelService } from "../../sentinel/service.js";
import type { McpToolDefinition } from "./client.js";
import {
  isRecord,
  policyConnectorFor,
  slugify,
  type McpServerRow,
  type McpToolRow,
} from "./mcp-store.js";
import { McpTransportError } from "./protocol.js";

export const MCP_MANAGED_POLICY_DESCRIPTION = "Auto-managed by MCP Connector";

export interface NormalizedMcpTool {
  name: string;
  annotations: McpToolAnnotations | null;
  readOnly: boolean;
  defaultEffect: PolicyEffect;
  inputSchema: Record<string, unknown>;
  description: string | null;
}

export function describeMcpError(error: unknown): string {
  if (error instanceof McpTransportError) {
    return `${error.code}: ${error.message}`;
  }
  if (error instanceof Error) return error.message;
  return String(error);
}

export function normalizeDiscoveredMcpTool(
  tool: McpToolDefinition,
): NormalizedMcpTool | null {
  const name = tool.name.trim();
  if (!name) return null;
  const annotations = isRecord(tool.annotations)
    ? (tool.annotations as McpToolAnnotations)
    : null;
  const readOnly =
    annotations?.readOnlyHint === true ||
    (tool as Record<string, unknown>).readOnlyHint === true;
  const defaultEffect: PolicyEffect = readOnly ? "allow" : "ask";
  const inputSchema = isRecord(tool.inputSchema)
    ? tool.inputSchema
    : { type: "object", properties: {} };
  const description =
    typeof tool.description === "string" ? tool.description : null;
  return {
    name,
    annotations,
    readOnly,
    defaultEffect,
    inputSchema,
    description,
  };
}

export function generateAgentToolName(
  row: Pick<McpServerRow, "id" | "name">,
  toolName: string,
  existing: Pick<McpToolRow, "agentToolName"> | undefined,
  isNameTaken: (name: string) => boolean,
): string {
  if (existing && !isNameTaken(existing.agentToolName)) {
    return existing.agentToolName;
  }
  const base = `mcp_${slugify(row.name)}_${slugify(toolName)}`.slice(0, 64);
  if (!isNameTaken(base)) return base;
  const withId = `${base}_${row.id.slice(0, 6)}`.slice(0, 72);
  if (!isNameTaken(withId)) return withId;
  let suffix = 1;
  while (true) {
    const candidate = `${withId}_${suffix}`;
    if (!isNameTaken(candidate)) return candidate;
    suffix += 1;
  }
}

export function formatManagedMcpPolicyName(
  serverName: string,
  toolName: string,
): string {
  return `MCP ${serverName}: ${toolName}`;
}

export function findMcpToolRow(
  toolRows: readonly McpToolRow[],
  toolRef: string,
): McpToolRow | null {
  return (
    toolRows.find(
      (candidate) =>
        candidate.id === toolRef ||
        candidate.name === toolRef ||
        candidate.agentToolName === toolRef,
    ) ?? null
  );
}

export function resolveMcpToolPolicy(
  policies: SentinelService["policies"],
  serverId: string,
  toolName: string,
  policyId: string | null | undefined,
): PolicyDto | null {
  let policy = policyId ? policies.get(policyId) : null;
  if (!policy) {
    policy =
      policies
        .list()
        .find(
          (candidate) =>
            candidate.connector === policyConnectorFor(serverId) &&
            candidate.action === toolName.toLowerCase(),
        ) ?? null;
  }
  return policy;
}

export function syncManagedMcpToolPolicy(
  policies: SentinelService["policies"],
  row: Pick<McpServerRow, "id" | "name">,
  toolName: string,
  defaultEffect: PolicyEffect,
  existing: Pick<McpToolRow, "policyId" | "defaultEffect"> | undefined,
): { id: string; effect: PolicyEffect } {
  const policy = resolveMcpToolPolicy(
    policies,
    row.id,
    toolName,
    existing?.policyId,
  );
  const managedName = formatManagedMcpPolicyName(row.name, toolName);
  if (!policy) {
    return policies.create({
      name: managedName,
      effect: defaultEffect,
      connector: policyConnectorFor(row.id),
      action: toolName.toLowerCase(),
      description: MCP_MANAGED_POLICY_DESCRIPTION,
    });
  }
  const wasDefault =
    !existing || policy.effect === (existing.defaultEffect as PolicyEffect);
  const patch: { effect?: PolicyEffect; name?: string } = {};
  if (wasDefault && policy.effect !== defaultEffect) {
    patch.effect = defaultEffect;
  }
  if (
    policy.name !== managedName &&
    policy.description === MCP_MANAGED_POLICY_DESCRIPTION
  ) {
    patch.name = managedName;
  }
  if (patch.effect !== undefined || patch.name !== undefined) {
    return policies.update(policy.id, patch);
  }
  return policy;
}
