import { randomUUID } from "node:crypto";
import { asc, eq } from "drizzle-orm";
import type {
  McpServerCreateRequest,
  McpServerDto,
  McpServerStatus,
  McpServerTestResponse,
  McpServerUpdateRequest,
  McpToolAnnotations,
  McpToolDto,
  McpToolPolicyResponse,
  McpTransportKind,
  PolicyEffect,
} from "@muse/shared";
import type { AgentToolRegistry } from "../../agent/tools.js";
import type { MuseDatabase } from "../../db/client.js";
import { connectorMcpServers, connectorMcpTools } from "../../db/schema.js";
import { AppError } from "../../errors.js";
import type { SentinelService } from "../../sentinel/service.js";
import type { Vault } from "../../vault/vault.js";
import {
  McpClient,
  type McpCallToolResult,
  type McpInitializeResult,
  type McpToolDefinition,
} from "./client.js";
import {
  LegacySseTransport,
  StreamableHttpTransport,
} from "./http-transport.js";
import {
  McpTransportError,
  isAbortError,
  type McpTransport,
} from "./protocol.js";
import { StdioTransport } from "./stdio-transport.js";
import { createMcpAgentTool } from "./tools.js";

type McpServerRow = typeof connectorMcpServers.$inferSelect;
type McpToolRow = typeof connectorMcpTools.$inferSelect;

const MCP_SECRET_SCOPE = "connector_mcp";

interface ActiveConnection {
  serverId: string;
  transport: McpTransport;
  client: McpClient;
  serverInfo: McpInitializeResult | null;
  tools: McpToolDefinition[];
  intentionalClose: boolean;
}

export interface McpConnectorServiceOptions {
  db: MuseDatabase;
  vault: Vault;
  sentinel: SentinelService;
  tools: AgentToolRegistry;
  clock?: () => Date;
  restartDelayMs?: number;
  maxRestarts?: number;
  requestTimeoutMs?: number;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

function parseStringArray(raw: string): string[] {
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

function parseRecord(raw: string | null): Record<string, unknown> | null {
  if (!raw) return null;
  try {
    const parsed: unknown = JSON.parse(raw);
    if (isRecord(parsed)) return parsed;
  } catch {
    // Ignore malformed metadata.
  }
  return null;
}

function parseInputSchema(raw: string): Record<string, unknown> {
  const parsed = parseRecord(raw);
  return parsed ?? { type: "object", properties: {} };
}

function parseAnnotations(raw: string | null): McpToolAnnotations | null {
  const parsed = parseRecord(raw);
  return parsed ? (parsed as McpToolAnnotations) : null;
}

function sanitizeSecretRecord(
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

function describeError(error: unknown): string {
  if (error instanceof McpTransportError) {
    return `${error.code}: ${error.message}`;
  }
  if (error instanceof Error) return error.message;
  return String(error);
}

function slugify(value: string): string {
  const slug = value
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "_")
    .replace(/^_+|_+$/g, "");
  return slug || "x";
}

function toTransportKind(raw: string): McpTransportKind {
  return raw === "sse" || raw === "stdio" ? raw : "http";
}

function toServerStatus(raw: string): McpServerStatus {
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

function policyConnectorFor(serverId: string): string {
  return `mcp:${serverId}`;
}

/**
 * Control Plane-hosted MCP Connector runtime. Remote HTTP/SSE and local stdio
 * MCP servers are both driven from outside the Sandbox; Vault secrets are
 * decrypted only in-process to authenticate MCP traffic or child env, and are
 * never persisted in plaintext or forwarded to the Sandbox.
 */
export class McpConnectorService {
  private readonly db: MuseDatabase;
  private readonly vault: Vault;
  private readonly sentinel: SentinelService;
  private readonly tools: AgentToolRegistry;
  private readonly clock: () => Date;
  private readonly restartDelayMs: number;
  private readonly maxRestarts: number;
  private readonly requestTimeoutMs: number;
  private readonly connections = new Map<string, ActiveConnection>();
  private readonly registeredTools = new Map<string, Set<string>>();
  private readonly restartTimers = new Map<string, ReturnType<typeof setTimeout>>();
  private readonly restartAttempts = new Map<string, number>();
  private readonly startPromise: Promise<void>;
  private closed = false;

  constructor(options: McpConnectorServiceOptions) {
    this.db = options.db;
    this.vault = options.vault;
    this.sentinel = options.sentinel;
    this.tools = options.tools;
    this.clock = options.clock ?? (() => new Date());
    this.restartDelayMs = options.restartDelayMs ?? 250;
    this.maxRestarts = options.maxRestarts ?? 3;
    this.requestTimeoutMs = options.requestTimeoutMs ?? 15_000;
    this.startPromise = this.startInternal();
  }

  private nowMs(): number {
    return this.clock().getTime();
  }

  private headersSecretName(id: string): string {
    return `${id}:headers`;
  }

  private envSecretName(id: string): string {
    return `${id}:env`;
  }

  private readSecretRecord(id: string, kind: "headers" | "env"): Record<string, string> {
    const name =
      kind === "headers" ? this.headersSecretName(id) : this.envSecretName(id);
    const raw = this.vault.getSecret(MCP_SECRET_SCOPE, name);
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

  private writeSecretRecord(
    id: string,
    kind: "headers" | "env",
    record: Record<string, string>,
  ): void {
    const name =
      kind === "headers" ? this.headersSecretName(id) : this.envSecretName(id);
    if (Object.keys(record).length === 0) {
      this.vault.deleteSecret(MCP_SECRET_SCOPE, name);
      return;
    }
    this.vault.putSecret(MCP_SECRET_SCOPE, name, JSON.stringify(record));
  }

  private getRow(id: string): McpServerRow | undefined {
    return this.db
      .select()
      .from(connectorMcpServers)
      .where(eq(connectorMcpServers.id, id))
      .get();
  }

  private requireRow(id: string): McpServerRow {
    const row = this.getRow(id);
    if (!row) {
      throw new AppError(
        404,
        "MCP_SERVER_NOT_FOUND",
        `MCP server ${id} was not found`,
      );
    }
    return row;
  }

  private listToolRows(serverId?: string): McpToolRow[] {
    if (serverId) {
      return this.db
        .select()
        .from(connectorMcpTools)
        .where(eq(connectorMcpTools.serverId, serverId))
        .orderBy(asc(connectorMcpTools.name))
        .all();
    }
    return this.db
      .select()
      .from(connectorMcpTools)
      .orderBy(asc(connectorMcpTools.serverId), asc(connectorMcpTools.name))
      .all();
  }

  private buildToolDto(
    row: McpToolRow,
    policiesById: Map<string, { id: string; effect: PolicyEffect }>,
  ): McpToolDto {
    const defaultEffect = row.defaultEffect as PolicyEffect;
    let policy = row.policyId ? policiesById.get(row.policyId) : undefined;
    if (!policy) {
      policy = this.sentinel.policies
        .list()
        .find(
          (candidate) =>
            candidate.connector === policyConnectorFor(row.serverId) &&
            candidate.action === row.name.toLowerCase(),
        );
      if (policy) {
        policiesById.set(policy.id, policy);
      }
    }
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

  private buildServerDto(
    row: McpServerRow,
    toolRows: McpToolRow[],
    policiesById: Map<string, { id: string; effect: PolicyEffect }>,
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
      tools: toolRows.map((tool) => this.buildToolDto(tool, policiesById)),
    };
  }

  private serverDtoFromRow(row: McpServerRow): McpServerDto {
    const policiesById = new Map(
      this.sentinel.policies
        .list()
        .map((policy) => [policy.id, policy] as const),
    );
    return this.buildServerDto(
      row,
      this.listToolRows(row.id),
      policiesById,
    );
  }

  listServers(): McpServerDto[] {
    const rows = this.db
      .select()
      .from(connectorMcpServers)
      .orderBy(asc(connectorMcpServers.createdAt), asc(connectorMcpServers.id))
      .all();
    const toolRows = this.listToolRows();
    const policiesById = new Map(
      this.sentinel.policies
        .list()
        .map((policy) => [policy.id, policy] as const),
    );
    const toolsByServer = new Map<string, McpToolRow[]>();
    for (const tool of toolRows) {
      const list = toolsByServer.get(tool.serverId) ?? [];
      list.push(tool);
      toolsByServer.set(tool.serverId, list);
    }
    return rows.map((row) =>
      this.buildServerDto(row, toolsByServer.get(row.id) ?? [], policiesById),
    );
  }

  getServer(id: string): McpServerDto | null {
    const row = this.getRow(id);
    return row ? this.serverDtoFromRow(row) : null;
  }

  private requireServer(id: string): McpServerDto {
    const server = this.getServer(id);
    if (!server) {
      throw new AppError(
        404,
        "MCP_SERVER_NOT_FOUND",
        `MCP server ${id} was not found`,
      );
    }
    return server;
  }

  private validateConfig(input: {
    transport: McpTransportKind;
    url: string | null | undefined;
    command: string | null | undefined;
    args: string[];
  }): {
    transport: McpTransportKind;
    url: string | null;
    command: string | null;
    args: string[];
  } {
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

  private createTransport(row: McpServerRow): McpTransport {
    const transport = toTransportKind(row.transport);
    if (transport === "http" || transport === "sse") {
      if (!row.url) {
        throw new McpTransportError(
          "MCP_INVALID_CONFIG",
          "MCP server URL is missing",
        );
      }
      const headers = this.readSecretRecord(row.id, "headers");
      const options = {
        url: row.url,
        headers,
        timeoutMs: this.requestTimeoutMs,
      };
      return transport === "http"
        ? new StreamableHttpTransport(options)
        : new LegacySseTransport(options);
    }
    if (!row.command) {
      throw new McpTransportError(
        "MCP_INVALID_CONFIG",
        "MCP stdio command is missing",
      );
    }
    const env = this.readSecretRecord(row.id, "env");
    return new StdioTransport({
      command: row.command,
      args: parseStringArray(row.args),
      env,
      timeoutMs: this.requestTimeoutMs,
    });
  }

  private updateServerRow(
    id: string,
    patch: Partial<typeof connectorMcpServers.$inferInsert>,
  ): void {
    this.db
      .update(connectorMcpServers)
      .set({ ...patch, updatedAt: this.nowMs() })
      .where(eq(connectorMcpServers.id, id))
      .run();
  }

  private unregisterServerTools(serverId: string): void {
    const names = this.registeredTools.get(serverId);
    if (names) {
      for (const name of names) {
        this.tools.unregister(name);
      }
      this.registeredTools.delete(serverId);
      return;
    }
    for (const row of this.listToolRows(serverId)) {
      this.tools.unregister(row.agentToolName);
    }
  }

  private generateAgentToolName(
    row: McpServerRow,
    toolName: string,
    existing: McpToolRow | undefined,
  ): string {
    if (existing && !this.tools.get(existing.agentToolName)) {
      return existing.agentToolName;
    }
    const base = `mcp_${slugify(row.name)}_${slugify(toolName)}`.slice(0, 64);
    if (!this.tools.get(base)) return base;
    const withId = `${base}_${row.id.slice(0, 6)}`.slice(0, 72);
    if (!this.tools.get(withId)) return withId;
    let suffix = 1;
    while (true) {
      const candidate = `${withId}_${suffix}`;
      if (!this.tools.get(candidate)) return candidate;
      suffix += 1;
    }
  }

  private ensureToolPolicy(
    row: McpServerRow,
    toolName: string,
    defaultEffect: PolicyEffect,
    existing: McpToolRow | undefined,
  ): { id: string; effect: PolicyEffect } {
    let policy = existing?.policyId
      ? this.sentinel.policies.get(existing.policyId)
      : null;
    if (!policy) {
      policy =
        this.sentinel.policies
          .list()
          .find(
            (candidate) =>
              candidate.connector === policyConnectorFor(row.id) &&
              candidate.action === toolName.toLowerCase(),
          ) ?? null;
    }
    const managedName = `MCP ${row.name}: ${toolName}`;
    if (!policy) {
      return this.sentinel.policies.create({
        name: managedName,
        effect: defaultEffect,
        connector: policyConnectorFor(row.id),
        action: toolName.toLowerCase(),
        description: "Auto-managed by MCP Connector",
      });
    }
    const wasDefault =
      !existing || policy.effect === (existing.defaultEffect as PolicyEffect);
    if (wasDefault && policy.effect !== defaultEffect) {
      return this.sentinel.policies.update(policy.id, {
        effect: defaultEffect,
      });
    }
    if (
      policy.name !== managedName &&
      policy.description === "Auto-managed by MCP Connector"
    ) {
      return this.sentinel.policies.update(policy.id, { name: managedName });
    }
    return policy;
  }

  private syncDiscoveredTools(
    row: McpServerRow,
    discovered: McpToolDefinition[],
    register: boolean,
  ): void {
    this.unregisterServerTools(row.id);
    const existingRows = this.listToolRows(row.id);
    const existingByName = new Map(existingRows.map((tool) => [tool.name, tool]));
    const seenNames = new Set<string>();
    const registeredNames = new Set<string>();
    const now = this.nowMs();

    for (const tool of discovered) {
      const name = tool.name.trim();
      if (!name || seenNames.has(name)) continue;
      seenNames.add(name);
      const existing = existingByName.get(name);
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
      const agentToolName = this.generateAgentToolName(row, name, existing);
      const policy = this.ensureToolPolicy(row, name, defaultEffect, existing);
      const toolRow: McpToolRow = {
        id: existing?.id ?? randomUUID(),
        serverId: row.id,
        name,
        agentToolName,
        description,
        inputSchema: JSON.stringify(inputSchema),
        annotations: annotations ? JSON.stringify(annotations) : null,
        readOnly,
        defaultEffect,
        policyId: policy.id,
        discoveredAt: existing?.discoveredAt ?? now,
        updatedAt: now,
      };
      if (existing) {
        this.db
          .update(connectorMcpTools)
          .set({
            agentToolName: toolRow.agentToolName,
            description: toolRow.description,
            inputSchema: toolRow.inputSchema,
            annotations: toolRow.annotations,
            readOnly: toolRow.readOnly,
            defaultEffect: toolRow.defaultEffect,
            policyId: toolRow.policyId,
            updatedAt: toolRow.updatedAt,
          })
          .where(eq(connectorMcpTools.id, existing.id))
          .run();
      } else {
        this.db.insert(connectorMcpTools).values(toolRow).run();
      }
      if (register) {
        if (this.tools.get(agentToolName)) {
          this.tools.unregister(agentToolName);
        }
        this.tools.register(
          createMcpAgentTool({
            serverId: row.id,
            toolName: name,
            agentToolName,
            description,
            inputSchema,
            readOnly,
            caller: this,
          }),
        );
        registeredNames.add(agentToolName);
      }
    }

    for (const existing of existingRows) {
      if (seenNames.has(existing.name)) continue;
      if (existing.policyId) {
        try {
          this.sentinel.policies.delete(existing.policyId);
        } catch {
          // Policy may already have been removed from Sentinel.
        }
      }
      this.db
        .delete(connectorMcpTools)
        .where(eq(connectorMcpTools.id, existing.id))
        .run();
    }

    if (register) {
      this.registeredTools.set(row.id, registeredNames);
    } else {
      this.registeredTools.delete(row.id);
    }
  }

  private updateServerMetadata(
    id: string,
    init: McpInitializeResult,
  ): void {
    this.updateServerRow(id, {
      serverName: init.serverName,
      serverVersion: init.serverVersion,
      protocolVersion: init.protocolVersion,
    });
  }

  private async connectServer(id: string): Promise<ActiveConnection> {
    const row = this.requireRow(id);
    await this.disconnectServer(id);
    const transport = this.createTransport(row);
    const client = new McpClient(transport, {
      timeoutMs: this.requestTimeoutMs,
    });
    const connection: ActiveConnection = {
      serverId: id,
      transport,
      client,
      serverInfo: null,
      tools: [],
      intentionalClose: false,
    };
    transport.onExit = (info) => {
      if (connection.intentionalClose) return;
      this.handleUnexpectedExit(id, connection, info.detail);
    };
    try {
      const init = await client.initialize();
      const tools = await client.listTools();
      connection.serverInfo = init;
      connection.tools = tools;
      this.connections.set(id, connection);
      this.updateServerRow(id, {
        status: "connected",
        lastError: null,
        serverName: init.serverName,
        serverVersion: init.serverVersion,
        protocolVersion: init.protocolVersion,
      });
      this.syncDiscoveredTools(row, tools, true);
      this.restartAttempts.delete(id);
      return connection;
    } catch (error) {
      connection.intentionalClose = true;
      await client.close().catch(() => undefined);
      if (this.connections.get(id) === connection) {
        this.connections.delete(id);
      }
      this.unregisterServerTools(id);
      const detail = describeError(error);
      this.updateServerRow(id, {
        status: "error",
        lastError: detail,
      });
      throw error;
    }
  }

  private async disconnectServer(id: string): Promise<void> {
    const connection = this.connections.get(id);
    if (connection) {
      connection.intentionalClose = true;
      this.connections.delete(id);
      await connection.client.close().catch(() => undefined);
    }
    this.unregisterServerTools(id);
  }

  private handleUnexpectedExit(
    id: string,
    connection: ActiveConnection,
    detail: string,
  ): void {
    if (connection.intentionalClose) return;
    if (this.connections.get(id) !== connection) return;
    this.connections.delete(id);
    this.unregisterServerTools(id);
    if (this.closed) return;
    const row = this.getRow(id);
    if (!row || !row.enabled) return;
    this.updateServerRow(id, { status: "error", lastError: detail });
    if (toTransportKind(row.transport) === "stdio") {
      this.scheduleRestart(id, detail);
    }
  }

  private clearRestartState(id: string): void {
    const timer = this.restartTimers.get(id);
    if (timer) {
      clearTimeout(timer);
      this.restartTimers.delete(id);
    }
    this.restartAttempts.delete(id);
  }

  private scheduleRestart(id: string, reason: string): void {
    if (this.closed) return;
    if (this.restartTimers.has(id)) return;
    const row = this.getRow(id);
    if (!row || !row.enabled || toTransportKind(row.transport) !== "stdio") {
      return;
    }
    const attempt = (this.restartAttempts.get(id) ?? 0) + 1;
    this.restartAttempts.set(id, attempt);
    if (attempt > this.maxRestarts) {
      this.updateServerRow(id, {
        status: "error",
        lastError: `MCP stdio process crashed repeatedly; automatic restart paused (${reason})`,
      });
      return;
    }
    const delay = this.restartDelayMs * attempt;
    const timer = setTimeout(() => {
      this.restartTimers.delete(id);
      if (this.closed) return;
      const current = this.getRow(id);
      if (!current || !current.enabled) return;
      this.updateServerRow(id, {
        restartCount: current.restartCount + 1,
        status: "starting",
        lastError: reason,
      });
      void this.connectServer(id).catch((error) => {
        this.scheduleRestart(id, describeError(error));
      });
    }, delay);
    timer.unref?.();
    this.restartTimers.set(id, timer);
  }

  private async startInternal(): Promise<void> {
    const rows = this.db
      .select()
      .from(connectorMcpServers)
      .where(eq(connectorMcpServers.enabled, true))
      .all();
    for (const row of rows) {
      if (this.closed) return;
      try {
        await this.connectServer(row.id);
      } catch (error) {
        if (toTransportKind(row.transport) === "stdio") {
          this.scheduleRestart(row.id, describeError(error));
        }
      }
    }
  }

  async createServer(input: McpServerCreateRequest): Promise<McpServerDto> {
    await this.startPromise;
    const transport = input.transport;
    const config = this.validateConfig({
      transport,
      url: input.url,
      command: input.command,
      args: input.args ?? [],
    });
    const id = randomUUID();
    const now = this.nowMs();
    const headers =
      config.transport === "stdio"
        ? {}
        : sanitizeSecretRecord(input.headers);
    const env =
      config.transport === "stdio"
        ? sanitizeSecretRecord(input.env)
        : {};
    const enabled = input.enabled ?? true;
    this.db
      .insert(connectorMcpServers)
      .values({
        id,
        name: input.name.trim(),
        transport: config.transport,
        url: config.url,
        command: config.command,
        args: JSON.stringify(config.args),
        headerNames: JSON.stringify(Object.keys(headers)),
        envNames: JSON.stringify(Object.keys(env)),
        enabled,
        status: "disconnected",
        lastError: null,
        serverName: null,
        serverVersion: null,
        protocolVersion: null,
        restartCount: 0,
        createdAt: now,
        updatedAt: now,
      })
      .run();
    this.writeSecretRecord(id, "headers", headers);
    this.writeSecretRecord(id, "env", env);
    if (enabled) {
      try {
        await this.connectServer(id);
      } catch (error) {
        if (config.transport === "stdio") {
          this.scheduleRestart(id, describeError(error));
        }
      }
    }
    return this.requireServer(id);
  }

  async updateServer(
    id: string,
    input: McpServerUpdateRequest,
  ): Promise<McpServerDto> {
    await this.startPromise;
    const existing = this.requireRow(id);
    const nextTransport = input.transport ?? toTransportKind(existing.transport);
    const config = this.validateConfig({
      transport: nextTransport,
      url: input.url !== undefined ? input.url : existing.url,
      command: input.command !== undefined ? input.command : existing.command,
      args: input.args ?? parseStringArray(existing.args),
    });

    let headerNames = parseStringArray(existing.headerNames);
    if (config.transport === "stdio") {
      this.writeSecretRecord(id, "headers", {});
      headerNames = [];
    } else if (input.headers !== undefined) {
      const headers = sanitizeSecretRecord(input.headers);
      this.writeSecretRecord(id, "headers", headers);
      headerNames = Object.keys(headers);
    }

    let envNames = parseStringArray(existing.envNames);
    if (config.transport !== "stdio") {
      this.writeSecretRecord(id, "env", {});
      envNames = [];
    } else if (input.env !== undefined) {
      const env = sanitizeSecretRecord(input.env);
      this.writeSecretRecord(id, "env", env);
      envNames = Object.keys(env);
    }

    const enabled = input.enabled ?? existing.enabled;
    this.clearRestartState(id);
    this.updateServerRow(id, {
      name: input.name?.trim() ?? existing.name,
      transport: config.transport,
      url: config.url,
      command: config.command,
      args: JSON.stringify(config.args),
      headerNames: JSON.stringify(headerNames),
      envNames: JSON.stringify(envNames),
      enabled,
    });

    if (!enabled) {
      await this.disconnectServer(id);
      this.updateServerRow(id, { status: "disconnected", lastError: null });
      return this.requireServer(id);
    }
    try {
      await this.connectServer(id);
    } catch (error) {
      if (config.transport === "stdio") {
        this.scheduleRestart(id, describeError(error));
      }
    }
    return this.requireServer(id);
  }

  async enableServer(id: string): Promise<McpServerDto> {
    await this.startPromise;
    this.requireRow(id);
    this.clearRestartState(id);
    this.updateServerRow(id, { enabled: true });
    try {
      await this.connectServer(id);
    } catch (error) {
      const row = this.getRow(id);
      if (row && toTransportKind(row.transport) === "stdio") {
        this.scheduleRestart(id, describeError(error));
      }
    }
    return this.requireServer(id);
  }

  async disableServer(id: string): Promise<McpServerDto> {
    await this.startPromise;
    this.requireRow(id);
    this.clearRestartState(id);
    this.updateServerRow(id, { enabled: false });
    await this.disconnectServer(id);
    this.updateServerRow(id, { status: "disconnected", lastError: null });
    return this.requireServer(id);
  }

  async deleteServer(id: string): Promise<void> {
    await this.startPromise;
    this.requireRow(id);
    this.clearRestartState(id);
    await this.disconnectServer(id);
    for (const tool of this.listToolRows(id)) {
      if (tool.policyId) {
        try {
          this.sentinel.policies.delete(tool.policyId);
        } catch {
          // Policy may already have been removed from Sentinel.
        }
      }
    }
    this.writeSecretRecord(id, "headers", {});
    this.writeSecretRecord(id, "env", {});
    this.db
      .delete(connectorMcpServers)
      .where(eq(connectorMcpServers.id, id))
      .run();
  }

  async refreshServer(id: string): Promise<McpServerDto> {
    await this.startPromise;
    const row = this.requireRow(id);
    if (!row.enabled) return this.requireServer(id);
    this.clearRestartState(id);
    try {
      await this.connectServer(id);
    } catch (error) {
      if (toTransportKind(row.transport) === "stdio") {
        this.scheduleRestart(id, describeError(error));
      }
    }
    return this.requireServer(id);
  }

  async testServer(id: string): Promise<McpServerTestResponse> {
    await this.startPromise;
    const row = this.requireRow(id);
    const transport = this.createTransport(row);
    const client = new McpClient(transport, {
      timeoutMs: this.requestTimeoutMs,
    });
    try {
      const init = await client.initialize();
      const tools = await client.listTools();
      await client.close().catch(() => undefined);
      this.updateServerMetadata(row.id, init);
      this.updateServerRow(row.id, { lastError: null });
      if (row.enabled) {
        this.clearRestartState(row.id);
        try {
          await this.connectServer(row.id);
        } catch (error) {
          return {
            ok: false,
            server: this.requireServer(row.id),
            tools: this.requireServer(row.id).tools,
            error: describeError(error),
          };
        }
      } else {
        this.syncDiscoveredTools(row, tools, false);
        this.updateServerRow(row.id, {
          status: "disconnected",
          lastError: null,
        });
      }
      const server = this.requireServer(row.id);
      return { ok: true, server, tools: server.tools, error: null };
    } catch (error) {
      await client.close().catch(() => undefined);
      const detail = describeError(error);
      this.updateServerRow(row.id, { status: "error", lastError: detail });
      const server = this.requireServer(row.id);
      return { ok: false, server, tools: server.tools, error: detail };
    }
  }

  async setToolPolicy(
    serverId: string,
    toolRef: string,
    effect: PolicyEffect,
  ): Promise<McpToolPolicyResponse> {
    await this.startPromise;
    const row = this.requireRow(serverId);
    const toolRows = this.listToolRows(serverId);
    const tool =
      toolRows.find(
        (candidate) =>
          candidate.id === toolRef ||
          candidate.name === toolRef ||
          candidate.agentToolName === toolRef,
      ) ?? null;
    if (!tool) {
      throw new AppError(
        404,
        "MCP_TOOL_NOT_FOUND",
        `MCP tool ${toolRef} was not found`,
      );
    }
    let policy = tool.policyId
      ? this.sentinel.policies.get(tool.policyId)
      : null;
    if (!policy) {
      policy =
        this.sentinel.policies
          .list()
          .find(
            (candidate) =>
              candidate.connector === policyConnectorFor(row.id) &&
              candidate.action === tool.name.toLowerCase(),
          ) ?? null;
    }
    if (policy) {
      policy = this.sentinel.policies.update(policy.id, {
        effect,
        enabled: true,
      });
    } else {
      policy = this.sentinel.policies.create({
        name: `MCP ${row.name}: ${tool.name}`,
        effect,
        connector: policyConnectorFor(row.id),
        action: tool.name.toLowerCase(),
        description: "Auto-managed by MCP Connector",
      });
    }
    this.db
      .update(connectorMcpTools)
      .set({ policyId: policy.id, updatedAt: this.nowMs() })
      .where(eq(connectorMcpTools.id, tool.id))
      .run();
    const server = this.requireServer(serverId);
    const updatedTool = server.tools.find((item) => item.id === tool.id);
    if (!updatedTool) {
      throw new AppError(
        404,
        "MCP_TOOL_NOT_FOUND",
        `MCP tool ${toolRef} was not found`,
      );
    }
    return { server, tool: updatedTool };
  }

  async callTool(
    serverId: string,
    toolName: string,
    args: Record<string, unknown>,
    signal?: AbortSignal,
  ): Promise<McpCallToolResult> {
    await this.startPromise;
    const connection = this.connections.get(serverId);
    if (!connection) {
      throw new McpTransportError(
        "MCP_SERVER_NOT_CONNECTED",
        `MCP server ${serverId} is not connected`,
      );
    }
    try {
      return await connection.client.callTool(toolName, args, { signal });
    } catch (error) {
      if (!isAbortError(error) && error instanceof McpTransportError) {
        if (this.connections.get(serverId) === connection) {
          this.updateServerRow(serverId, {
            status: "error",
            lastError: describeError(error),
          });
        }
      }
      throw error;
    }
  }

  async close(): Promise<void> {
    if (this.closed) return;
    this.closed = true;
    for (const timer of this.restartTimers.values()) {
      clearTimeout(timer);
    }
    this.restartTimers.clear();
    this.restartAttempts.clear();
    const connections = [...this.connections.values()];
    this.connections.clear();
    for (const connection of connections) {
      connection.intentionalClose = true;
      this.unregisterServerTools(connection.serverId);
    }
    await Promise.all(
      connections.map((connection) =>
        connection.client.close().catch(() => undefined),
      ),
    );
  }
}
