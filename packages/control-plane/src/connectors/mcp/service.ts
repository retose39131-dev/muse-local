import { randomUUID } from "node:crypto";
import { asc, eq } from "drizzle-orm";
import type {
  McpServerCreateRequest,
  McpServerDto,
  McpServerTestResponse,
  McpServerUpdateRequest,
  McpToolDto,
  McpToolPolicyResponse,
  PolicyEffect,
} from "@muse/shared";
import type { AgentToolRegistry } from "../../agent/tools.js";
import type { MuseDatabase } from "../../db/client.js";
import { connectorMcpServers } from "../../db/schema.js";
import { AppError } from "../../errors.js";
import type { SentinelService } from "../../sentinel/service.js";
import type { Vault } from "../../vault/vault.js";
import type { McpCallToolResult, McpInitializeResult } from "./client.js";
import {
  McpConnectionManager,
  probeMcpServer,
} from "./mcp-transport.js";
import {
  McpPolicyIndex,
  buildServerDto,
  getMcpServerRow,
  listMcpToolRows,
  parseStringArray,
  requireMcpServerRow,
  sanitizeSecretRecord,
  toTransportKind,
  validateMcpServerConfig,
  writeMcpSecretRecord,
  type McpServerRow,
  type McpToolRow,
} from "./mcp-store.js";
import { McpToolBridge, describeMcpError } from "./mcp-tool-bridge.js";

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
  private readonly clock: () => Date;
  private readonly requestTimeoutMs: number;
  private readonly connections: McpConnectionManager;
  private readonly toolBridge: McpToolBridge;
  private readonly startPromise: Promise<void>;
  private closed = false;

  constructor(options: McpConnectorServiceOptions) {
    this.db = options.db;
    this.vault = options.vault;
    this.sentinel = options.sentinel;
    this.clock = options.clock ?? (() => new Date());
    this.requestTimeoutMs = options.requestTimeoutMs ?? 15_000;
    const restartDelayMs = options.restartDelayMs ?? 250;
    const maxRestarts = options.maxRestarts ?? 3;
    this.toolBridge = new McpToolBridge({
      db: options.db,
      sentinel: options.sentinel,
      tools: options.tools,
      clock: this.clock,
      callTool: (serverId, toolName, args, signal) =>
        this.callTool(serverId, toolName, args, signal),
    });
    this.connections = new McpConnectionManager({
      vault: options.vault,
      requestTimeoutMs: this.requestTimeoutMs,
      restartDelayMs,
      maxRestarts,
      host: {
        getServerRow: (id) => getMcpServerRow(this.db, id),
        requireServerRow: (id) => requireMcpServerRow(this.db, id),
        updateServerRow: (id, patch) => this.updateServerRow(id, patch),
        onSessionEstablished: (row, _init, tools) =>
          this.toolBridge.syncDiscoveredTools(row, tools, true),
        onServerDisconnected: (serverId) =>
          this.toolBridge.unregisterServerTools(serverId),
        isClosed: () => this.closed,
      },
    });
    this.startPromise = this.startInternal();
  }

  private nowMs(): number {
    return this.clock().getTime();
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

  private policyIndex(): McpPolicyIndex {
    return new McpPolicyIndex(this.sentinel.policies.list());
  }

  private serverDtoFromRow(row: McpServerRow): McpServerDto {
    return buildServerDto(
      row,
      listMcpToolRows(this.db, row.id),
      this.policyIndex(),
    );
  }

  listServers(): McpServerDto[] {
    const rows = this.db
      .select()
      .from(connectorMcpServers)
      .orderBy(asc(connectorMcpServers.createdAt), asc(connectorMcpServers.id))
      .all();
    const toolsByServer = new Map<string, McpToolRow[]>();
    for (const tool of listMcpToolRows(this.db)) {
      const list = toolsByServer.get(tool.serverId) ?? [];
      list.push(tool);
      toolsByServer.set(tool.serverId, list);
    }
    const policies = this.policyIndex();
    return rows.map((row) =>
      buildServerDto(row, toolsByServer.get(row.id) ?? [], policies),
    );
  }

  getServer(id: string): McpServerDto | null {
    const row = getMcpServerRow(this.db, id);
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

  private async startInternal(): Promise<void> {
    const rows = this.db
      .select()
      .from(connectorMcpServers)
      .where(eq(connectorMcpServers.enabled, true))
      .all();
    for (const row of rows) {
      if (this.closed) return;
      try {
        await this.connections.connect(row.id);
      } catch (error) {
        if (toTransportKind(row.transport) === "stdio") {
          this.connections.scheduleRestart(row.id, describeMcpError(error));
        }
      }
    }
  }

  private scheduleRestartIfStdio(
    transport: string,
    id: string,
    error: unknown,
  ): void {
    if (transport === "stdio") {
      this.connections.scheduleRestart(id, describeMcpError(error));
    }
  }

  async createServer(input: McpServerCreateRequest): Promise<McpServerDto> {
    await this.startPromise;
    const config = validateMcpServerConfig({
      transport: input.transport,
      url: input.url,
      command: input.command,
      args: input.args ?? [],
    });
    const id = randomUUID();
    const now = this.nowMs();
    const headers =
      config.transport === "stdio" ? {} : sanitizeSecretRecord(input.headers);
    const env =
      config.transport === "stdio" ? sanitizeSecretRecord(input.env) : {};
    const enabled = input.enabled ?? true;
    this.db.transaction(() => {
      this.db.insert(connectorMcpServers).values({
        id, name: input.name.trim(), transport: config.transport,
        url: config.url, command: config.command,
        args: JSON.stringify(config.args),
        headerNames: JSON.stringify(Object.keys(headers)),
        envNames: JSON.stringify(Object.keys(env)),
        enabled, status: "disconnected", lastError: null,
        serverName: null, serverVersion: null, protocolVersion: null,
        restartCount: 0, createdAt: now, updatedAt: now,
      }).run();
      writeMcpSecretRecord(this.vault, id, "headers", headers);
      writeMcpSecretRecord(this.vault, id, "env", env);
    });
    if (enabled) {
      try {
        await this.connections.connect(id);
      } catch (error) {
        this.scheduleRestartIfStdio(config.transport, id, error);
      }
    }
    return this.requireServer(id);
  }

  async updateServer(
    id: string,
    input: McpServerUpdateRequest,
  ): Promise<McpServerDto> {
    await this.startPromise;
    const existing = requireMcpServerRow(this.db, id);
    const nextTransport = input.transport ?? toTransportKind(existing.transport);
    const config = validateMcpServerConfig({
      transport: nextTransport,
      url: input.url !== undefined ? input.url : existing.url,
      command: input.command !== undefined ? input.command : existing.command,
      args: input.args ?? parseStringArray(existing.args),
    });

    const enabled = input.enabled ?? existing.enabled;
    this.connections.clearRestartState(id);
    this.db.transaction(() => {
      let headerNames = parseStringArray(existing.headerNames);
      if (config.transport === "stdio" || input.headers === null) {
        writeMcpSecretRecord(this.vault, id, "headers", {});
        headerNames = [];
      } else if (input.headers !== undefined) {
        const headers = sanitizeSecretRecord(input.headers);
        writeMcpSecretRecord(this.vault, id, "headers", headers);
        headerNames = Object.keys(headers);
      }

      let envNames = parseStringArray(existing.envNames);
      if (config.transport !== "stdio" || input.env === null) {
        writeMcpSecretRecord(this.vault, id, "env", {});
        envNames = [];
      } else if (input.env !== undefined) {
        const env = sanitizeSecretRecord(input.env);
        writeMcpSecretRecord(this.vault, id, "env", env);
        envNames = Object.keys(env);
      }

      this.updateServerRow(id, {
        name: input.name?.trim() ?? existing.name,
        transport: config.transport, url: config.url, command: config.command,
        args: JSON.stringify(config.args),
        headerNames: JSON.stringify(headerNames),
        envNames: JSON.stringify(envNames),
        enabled,
      });
    });

    if (!enabled) {
      await this.connections.disconnect(id);
      this.updateServerRow(id, { status: "disconnected", lastError: null });
      return this.requireServer(id);
    }
    try {
      await this.connections.connect(id);
    } catch (error) {
      this.scheduleRestartIfStdio(config.transport, id, error);
    }
    return this.requireServer(id);
  }

  async enableServer(id: string): Promise<McpServerDto> {
    await this.startPromise;
    requireMcpServerRow(this.db, id);
    this.connections.clearRestartState(id);
    this.updateServerRow(id, { enabled: true });
    try {
      await this.connections.connect(id);
    } catch (error) {
      const row = getMcpServerRow(this.db, id);
      if (row && toTransportKind(row.transport) === "stdio") {
        this.connections.scheduleRestart(id, describeMcpError(error));
      }
    }
    return this.requireServer(id);
  }

  async disableServer(id: string): Promise<McpServerDto> {
    await this.startPromise;
    requireMcpServerRow(this.db, id);
    this.connections.clearRestartState(id);
    this.updateServerRow(id, { enabled: false });
    await this.connections.disconnect(id);
    this.updateServerRow(id, { status: "disconnected", lastError: null });
    return this.requireServer(id);
  }

  async deleteServer(id: string): Promise<void> {
    await this.startPromise;
    requireMcpServerRow(this.db, id);
    this.connections.clearRestartState(id);
    await this.connections.disconnect(id);
    for (const tool of listMcpToolRows(this.db, id)) {
      if (tool.policyId) {
        try {
          this.sentinel.policies.delete(tool.policyId);
        } catch {
          // Policy may already have been removed from Sentinel.
        }
      }
    }
    this.db.transaction(() => {
      writeMcpSecretRecord(this.vault, id, "headers", {});
      writeMcpSecretRecord(this.vault, id, "env", {});
      this.db.delete(connectorMcpServers).where(eq(connectorMcpServers.id, id)).run();
    });
  }

  async refreshServer(id: string): Promise<McpServerDto> {
    await this.startPromise;
    const row = requireMcpServerRow(this.db, id);
    if (!row.enabled) return this.requireServer(id);
    this.connections.clearRestartState(id);
    try {
      await this.connections.connect(id);
    } catch (error) {
      if (toTransportKind(row.transport) === "stdio") {
        this.connections.scheduleRestart(id, describeMcpError(error));
      }
    }
    return this.requireServer(id);
  }

  private updateServerMetadata(id: string, init: McpInitializeResult): void {
    this.updateServerRow(id, {
      serverName: init.serverName,
      serverVersion: init.serverVersion,
      protocolVersion: init.protocolVersion,
    });
  }

  async testServer(id: string): Promise<McpServerTestResponse> {
    await this.startPromise;
    const row = requireMcpServerRow(this.db, id);
    try {
      const { init, tools } = await probeMcpServer(row, {
        vault: this.vault,
        requestTimeoutMs: this.requestTimeoutMs,
      });
      this.updateServerMetadata(row.id, init);
      this.updateServerRow(row.id, { lastError: null });
      if (row.enabled) {
        this.connections.clearRestartState(row.id);
        try {
          await this.connections.connect(row.id);
        } catch (error) {
          return {
            ok: false,
            server: this.requireServer(row.id),
            tools: this.requireServer(row.id).tools,
            error: describeMcpError(error),
          };
        }
      } else {
        this.toolBridge.syncDiscoveredTools(row, tools, false);
        this.updateServerRow(row.id, {
          status: "disconnected",
          lastError: null,
        });
      }
      const server = this.requireServer(row.id);
      return { ok: true, server, tools: server.tools, error: null };
    } catch (error) {
      const detail = describeMcpError(error);
      this.updateServerRow(row.id, { status: "error", lastError: detail });
      const server = this.requireServer(row.id);
      return { ok: false, server, tools: server.tools, error: detail };
    }
  }

  async setToolPolicy(serverId: string, toolRef: string, effect: PolicyEffect): Promise<McpToolPolicyResponse> {
    await this.startPromise;
    const toolId = this.toolBridge.setToolPolicy(serverId, toolRef, effect);
    const server = this.requireServer(serverId);
    const updatedTool: McpToolDto | undefined = server.tools.find((item) => item.id === toolId);
    if (!updatedTool) {
      throw new AppError(404, "MCP_TOOL_NOT_FOUND", `MCP tool ${toolRef} was not found`);
    }
    return { server, tool: updatedTool };
  }

  async setServerPolicy(serverId: string, effect: PolicyEffect): Promise<McpServerDto> {
    await this.startPromise;
    this.toolBridge.setServerPolicy(serverId, effect);
    return this.requireServer(serverId);
  }

  async callTool(
    serverId: string,
    toolName: string,
    args: Record<string, unknown>,
    signal?: AbortSignal,
  ): Promise<McpCallToolResult> {
    await this.startPromise;
    return this.connections.callTool(serverId, toolName, args, signal);
  }

  async close(): Promise<void> {
    if (this.closed) return;
    this.closed = true;
    await this.connections.close();
  }
}
