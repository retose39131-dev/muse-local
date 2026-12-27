import { asc, eq } from "drizzle-orm";
import type {
  McpServerDto,
  McpServerStatus,
  McpToolAnnotations,
  McpToolDto,
  McpTransportKind,
  PolicyDto,
  PolicyEffect,
} from "@muse/shared";
import type { MuseDatabase } from "../../db/client.js";
import { connectorMcpServers, connectorMcpTools } from "../../db/schema.js";
import { AppError } from "../../errors.js";

export type McpServerRow = typeof connectorMcpServers.$inferSelect;
export type McpToolRow = typeof connectorMcpTools.$inferSelect;
export type McpSecretKind = "headers" | "env";

export const MCP_SECRET_SCOPE = "connector_mcp";

export interface McpSecretVault {
  getSecret(scope: string, name: string): string | null;
  putSecret(scope: string, name: string, value: string): void;
  deleteSecret(scope: string, name: string): boolean;
}

export function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

export function parseStringArray(raw: string): string[] {
  try {
    const parsed: unknown = JSON.parse(raw);
    if (Array.isArray(parsed)) {
      return parsed.filter((item): item is string => typeof item === "string");
    }
  } catch {
    // Ignore malformed metadata.
  }
  return [];
}

export function parseRecord(raw: string | null): Record<string, unknown> | null {
  if (!raw) return null;
  try {
    const parsed: unknown = JSON.parse(raw);
    if (isRecord(parsed)) return parsed;
  } catch {
    // Ignore malformed metadata.
  }
  return null;
}

export function parseInputSchema(raw: string): Record<string, unknown> {
  const parsed = parseRecord(raw);
  return parsed ?? { type: "object", properties: {} };
}

export function parseAnnotations(raw: string | null): McpToolAnnotations | null {
  const parsed = parseRecord(raw);
  return parsed ? (parsed as McpToolAnnotations) : null;
}

export function sanitizeSecretRecord(
  input: Record<string, string> | undefined,
): Record<string, string> {
  const result: Record<string, string> = {};
  for (const [key, value] of Object.entries(input ?? {})) {
    const name = key.trim();
    if (!name) continue;
    result[name] = value;
  }
  return result;
}

export function slugify(value: string): string {
  const slug = value
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "_")
    .replace(/^_+|_+$/g, "");
  return slug || "x";
}

export function toTransportKind(raw: string): McpTransportKind {
  return raw === "sse" || raw === "stdio" ? raw : "http";
}

export function toServerStatus(raw: string): McpServerStatus {
  if (
    raw === "connected" ||
    raw === "error" ||
    raw === "starting" ||
    raw === "disconnected"
  ) {
    return raw;
  }
  return "disconnected";
}

export function policyConnectorFor(serverId: string): string {
  return `mcp:${serverId}`;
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

export interface McpServerConfigInput {
  transport: McpTransportKind;
  url: string | null | undefined;
  command: string | null | undefined;
  args: string[];
}

export interface ValidatedMcpServerConfig {
  transport: McpTransportKind;
  url: string | null;
  command: string | null;
  args: string[];
}

export function validateMcpServerConfig(
  input: McpServerConfigInput,
): ValidatedMcpServerConfig {
  if (input.transport === "http" || input.transport === "sse") {
    const url = input.url?.trim();
    if (!url) {
      throw new AppError(
        400,
        "INVALID_MCP_CONFIG",
        "Remote MCP servers require an HTTP or HTTPS URL",
      );
    }
    let parsed: URL;
    try {
      parsed = new URL(url);
    } catch {
      throw new AppError(400, "INVALID_MCP_CONFIG", "MCP URL is invalid");
    }
    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
      throw new AppError(
        400,
        "INVALID_MCP_CONFIG",
        "MCP URL must use http or https",
      );
    }
    return { transport: input.transport, url, command: null, args: [] };
  }
  const command = input.command?.trim();
  if (!command) {
    throw new AppError(
      400,
      "INVALID_MCP_CONFIG",
      "Local stdio MCP servers require a command",
    );
  }
  return {
    transport: "stdio",
    url: null,
    command,
    args: input.args,
  };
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
export class McpPolicyIndex {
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

export function buildToolDto(
  row: McpToolRow,
  policies: McpPolicyIndex,
): McpToolDto {
  const defaultEffect = row.defaultEffect as PolicyEffect;
  const policy = policies.resolve(row);
  const effect = policy?.effect ?? defaultEffect;
  return {
    id: row.id,
    serverId: row.serverId,
    name: row.name,
    agentToolName: row.agentToolName,
    description: row.description,
    inputSchema: parseInputSchema(row.inputSchema),
    annotations: parseAnnotations(row.annotations),
    readOnly: row.readOnly,
    defaultEffect,
    effect,
    policyId: policy?.id ?? row.policyId,
    isOverride: effect !== defaultEffect,
    discoveredAt: new Date(row.discoveredAt).toISOString(),
  };
}

export function buildServerDto(
  row: McpServerRow,
  toolRows: McpToolRow[],
  policies: McpPolicyIndex,
): McpServerDto {
  return {
    id: row.id,
    name: row.name,
    transport: toTransportKind(row.transport),
    url: row.url,
    command: row.command,
    args: parseStringArray(row.args),
    headerNames: parseStringArray(row.headerNames),
    envNames: parseStringArray(row.envNames),
    enabled: row.enabled,
    status: toServerStatus(row.status),
    lastError: row.lastError,
    serverName: row.serverName,
    serverVersion: row.serverVersion,
    protocolVersion: row.protocolVersion,
    restartCount: row.restartCount,
    createdAt: new Date(row.createdAt).toISOString(),
    updatedAt: new Date(row.updatedAt).toISOString(),
    tools: toolRows.map((tool) => buildToolDto(tool, policies)),
  };
}
