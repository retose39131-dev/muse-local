import { asc, eq } from "drizzle-orm";
import type { PolicyDto } from "@muse/shared";
import type { MuseDatabase } from "../../db/client.js";
import { connectorMcpServers, connectorMcpTools } from "../../db/schema.js";
import { AppError } from "../../errors.js";
import {
  isRecord,
  policyConnectorFor,
  type McpServerRow,
  type McpToolPolicyResolver,
  type McpToolRow,
} from "./mcp-config.js";

export {
  buildServerDto,
  buildToolDto,
  isRecord,
  parseAnnotations,
  parseInputSchema,
  parseRecord,
  parseStringArray,
  policyConnectorFor,
  sanitizeSecretRecord,
  slugify,
  toServerStatus,
  toTransportKind,
  validateMcpServerConfig,
  type McpServerConfigInput,
  type McpServerRow,
  type McpToolPolicyResolver,
  type McpToolRow,
  type ValidatedMcpServerConfig,
} from "./mcp-config.js";

export type McpSecretKind = "headers" | "env";

export const MCP_SECRET_SCOPE = "connector_mcp";

export interface McpSecretVault {
  getSecret(scope: string, name: string): string | null;
  putSecret(scope: string, name: string, value: string): void;
  deleteSecret(scope: string, name: string): boolean;
}

export function getMcpServerRow(
  db: MuseDatabase,
  id: string,
): McpServerRow | undefined {
  return db
    .select()
    .from(connectorMcpServers)
    .where(eq(connectorMcpServers.id, id))
    .get();
}

export function requireMcpServerRow(
  db: MuseDatabase,
  id: string,
): McpServerRow {
  const row = getMcpServerRow(db, id);
  if (!row) {
    throw new AppError(
      404,
      "MCP_SERVER_NOT_FOUND",
      `MCP server ${id} was not found`,
    );
  }
  return row;
}

export function listMcpToolRows(
  db: MuseDatabase,
  serverId?: string,
): McpToolRow[] {
  if (serverId) {
    return db
      .select()
      .from(connectorMcpTools)
      .where(eq(connectorMcpTools.serverId, serverId))
      .orderBy(asc(connectorMcpTools.name))
      .all();
  }
  return db
    .select()
    .from(connectorMcpTools)
    .orderBy(asc(connectorMcpTools.serverId), asc(connectorMcpTools.name))
    .all();
}

export function mcpSecretName(id: string, kind: McpSecretKind): string {
  return `${id}:${kind}`;
}

export function readMcpSecretRecord(
  vault: McpSecretVault,
  id: string,
  kind: McpSecretKind,
): Record<string, string> {
  const raw = vault.getSecret(MCP_SECRET_SCOPE, mcpSecretName(id, kind));
  if (!raw) return {};
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!isRecord(parsed)) return {};
    const result: Record<string, string> = {};
    for (const [key, value] of Object.entries(parsed)) {
      if (typeof value === "string") result[key] = value;
    }
    return result;
  } catch {
    return {};
  }
}

export function writeMcpSecretRecord(
  vault: McpSecretVault,
  id: string,
  kind: McpSecretKind,
  record: Record<string, string>,
): void {
  const name = mcpSecretName(id, kind);
  if (Object.keys(record).length === 0) {
    vault.deleteSecret(MCP_SECRET_SCOPE, name);
    return;
  }
  vault.putSecret(MCP_SECRET_SCOPE, name, JSON.stringify(record));
}

/**
 * Indexes Sentinel policies for MCP tool DTO projection: explicit policy ids
 * win, then auto-managed `mcp:<serverId>` connector/action policies.
 */
export class McpPolicyIndex implements McpToolPolicyResolver {
  private readonly byId = new Map<string, PolicyDto>();
  private readonly policies: readonly PolicyDto[];

  constructor(policies: readonly PolicyDto[]) {
    this.policies = policies;
    for (const policy of policies) {
      this.byId.set(policy.id, policy);
    }
  }

  resolve(row: McpToolRow): PolicyDto | undefined {
    let policy = row.policyId ? this.byId.get(row.policyId) : undefined;
    if (!policy) {
      policy = this.policies.find(
        (candidate) =>
          candidate.connector === policyConnectorFor(row.serverId) &&
          candidate.action === row.name.toLowerCase(),
      );
      if (policy) {
        this.byId.set(policy.id, policy);
      }
    }
    return policy;
  }
}
