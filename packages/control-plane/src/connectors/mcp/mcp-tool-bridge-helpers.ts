import { eq } from "drizzle-orm";
import {
  MCP_MANAGED_POLICY_DESCRIPTION,
  type McpToolAnnotations,
  type PolicyDto,
  type PolicyEffect,
} from "@muse/shared";
import type { MuseDatabase } from "../../db/client.js";
import { connectorMcpTools } from "../../db/schema.js";
import { AppError } from "../../errors.js";
import type { SentinelService } from "../../sentinel/service.js";
import type { McpToolDefinition } from "./client.js";
import {
  listMcpToolRows,
  isRecord,
  policyConnectorFor,
  requireMcpServerRow,
  slugify,
  type McpServerRow,
  type McpToolRow,
} from "./mcp-store.js";
import { McpTransportError } from "./protocol.js";

export { MCP_MANAGED_POLICY_DESCRIPTION };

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

const READ_ONLY_MCP_NAME_RE =
  /^(get|list|ls|search|read|query|find|fetch|show|describe|inspect|lookup|stat|count|check|ping|status|info|export_md)(_|-|$)/i;
const MUTATING_MCP_NAME_RE =
  /(^|[_-])(create|write|update|delete|remove|destroy|trash|purge|set|put|post|send|exec|run|modify|append|prepend|insert|drop|move|rename|clear|reset|publish|submit|pay|transfer|upload)(_|-|$)/i;

export function inferReadOnlyMcpToolName(name: string): boolean {
  const trimmed = name.trim();
  if (!trimmed) return false;
  return READ_ONLY_MCP_NAME_RE.test(trimmed) && !MUTATING_MCP_NAME_RE.test(trimmed);
}

export function normalizeDiscoveredMcpTool(
  tool: McpToolDefinition,
): NormalizedMcpTool | null {
  const name = tool.name.trim();
  if (!name) return null;
  const annotations = isRecord(tool.annotations)
    ? (tool.annotations as McpToolAnnotations)
    : null;
  const explicitReadOnly =
    typeof annotations?.readOnlyHint === "boolean"
      ? annotations.readOnlyHint
      : typeof (tool as Record<string, unknown>).readOnlyHint === "boolean"
        ? ((tool as Record<string, unknown>).readOnlyHint as boolean)
        : undefined;
  const destructive = annotations?.destructiveHint === true;
  const readOnly =
    explicitReadOnly !== undefined
      ? explicitReadOnly
      : !destructive && inferReadOnlyMcpToolName(name);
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

interface PolicyLookupIndex {
  byId: ReadonlyMap<string, PolicyDto>;
  byAction: ReadonlyMap<string, PolicyDto>;
}

function buildPolicyLookup(
  allPolicies: readonly PolicyDto[],
  connector: string,
): PolicyLookupIndex {
  const byId = new Map<string, PolicyDto>();
  const byAction = new Map<string, PolicyDto>();
  const connectorLower = connector.toLowerCase();
  for (const candidate of allPolicies) {
    byId.set(candidate.id, candidate);
    if (
      candidate.connector?.toLowerCase() === connectorLower &&
      candidate.action
    ) {
      const actionKey = candidate.action.toLowerCase();
      if (!byAction.has(actionKey)) {
        byAction.set(actionKey, candidate);
      }
    }
  }
  return { byId, byAction };
}

function upsertManagedMcpToolPolicy(
  db: MuseDatabase,
  policies: SentinelService["policies"],
  row: Pick<McpServerRow, "id" | "name">,
  tool: Pick<McpToolRow, "id" | "name" | "policyId">,
  effect: PolicyEffect,
  nowMs: number,
  index?: PolicyLookupIndex,
): void {
  const connector = policyConnectorFor(row.id);
  const action = tool.name.toLowerCase();
  const existingPolicy = index
    ? (tool.policyId ? index.byId.get(tool.policyId) : undefined) ??
      index.byAction.get(action) ??
      null
    : resolveMcpToolPolicy(policies, row.id, tool.name, tool.policyId);

  const policy = existingPolicy
    ? policies.update(existingPolicy.id, { effect, enabled: true })
    : policies.create({
        name: formatManagedMcpPolicyName(row.name, tool.name),
        effect,
        connector,
        action,
        description: MCP_MANAGED_POLICY_DESCRIPTION,
      });

  db.update(connectorMcpTools)
    .set({ policyId: policy.id, updatedAt: nowMs })
    .where(eq(connectorMcpTools.id, tool.id))
    .run();
}

export function applyManagedMcpToolPolicy(
  db: MuseDatabase,
  policies: SentinelService["policies"],
  serverId: string,
  toolRef: string,
  effect: PolicyEffect,
  nowMs: number,
): string {
  return db.transaction(() => {
    const row = requireMcpServerRow(db, serverId);
    const tool = findMcpToolRow(listMcpToolRows(db, serverId), toolRef);
    if (!tool) {
      throw new AppError(
        404,
        "MCP_TOOL_NOT_FOUND",
        `MCP tool ${toolRef} was not found`,
      );
    }
    upsertManagedMcpToolPolicy(db, policies, row, tool, effect, nowMs);
    return tool.id;
  });
}

export function applyManagedMcpServerPolicy(
  db: MuseDatabase,
  policies: SentinelService["policies"],
  serverId: string,
  effect: PolicyEffect,
  nowMs: number,
): void {
  db.transaction(() => {
    const row = requireMcpServerRow(db, serverId);
    const tools = listMcpToolRows(db, serverId);
    if (tools.length === 0) return;
    const index = buildPolicyLookup(
      policies.list(),
      policyConnectorFor(row.id),
    );
    for (const tool of tools) {
      upsertManagedMcpToolPolicy(db, policies, row, tool, effect, nowMs, index);
    }
  });
}
