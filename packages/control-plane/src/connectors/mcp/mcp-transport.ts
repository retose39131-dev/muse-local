import type { connectorMcpServers } from "../../db/schema.js";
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
  parseStringArray,
  readMcpSecretRecord,
  toTransportKind,
  type McpSecretVault,
  type McpServerRow,
} from "./mcp-store.js";
import { describeMcpError } from "./mcp-tool-bridge.js";
import {
  McpTransportError,
  isAbortError,
  type McpTransport,
} from "./protocol.js";
import { StdioTransport } from "./stdio-transport.js";

interface ActiveConnection {
  serverId: string;
  client: McpClient;
  intentionalClose: boolean;
}

export interface McpTransportOptions {
  vault: McpSecretVault;
  requestTimeoutMs: number;
}

export function createMcpTransport(
  row: McpServerRow,
  options: McpTransportOptions,
): McpTransport {
  const transport = toTransportKind(row.transport);
  if (transport === "http" || transport === "sse") {
    if (!row.url) {
      throw new McpTransportError(
        "MCP_INVALID_CONFIG",
        "MCP server URL is missing",
      );
    }
    const headers = readMcpSecretRecord(options.vault, row.id, "headers");
    const transportOptions = {
      url: row.url,
      headers,
      timeoutMs: options.requestTimeoutMs,
    };
    return transport === "http"
      ? new StreamableHttpTransport(transportOptions)
      : new LegacySseTransport(transportOptions);
  }
  if (!row.command) {
    throw new McpTransportError(
      "MCP_INVALID_CONFIG",
      "MCP stdio command is missing",
    );
  }
  const env = readMcpSecretRecord(options.vault, row.id, "env");
  return new StdioTransport({
    command: row.command,
    args: parseStringArray(row.args),
    env,
    timeoutMs: options.requestTimeoutMs,
  });
}

export interface McpProbeResult {
  init: McpInitializeResult;
  tools: McpToolDefinition[];
}

export async function probeMcpServer(
  row: McpServerRow,
  options: McpTransportOptions,
): Promise<McpProbeResult> {
  const transport = createMcpTransport(row, options);
  const client = new McpClient(transport, {
    timeoutMs: options.requestTimeoutMs,
  });
  try {
    const init = await client.initialize();
    const tools = await client.listTools();
    await client.close().catch(() => undefined);
    return { init, tools };
  } catch (error) {
    await client.close().catch(() => undefined);
    throw error;
  }
}

export interface McpConnectionHost {
  getServerRow(id: string): McpServerRow | undefined;
  requireServerRow(id: string): McpServerRow;
  updateServerRow(
    id: string,
    patch: Partial<typeof connectorMcpServers.$inferInsert>,
  ): void;
  onSessionEstablished(
    row: McpServerRow,
    init: McpInitializeResult,
    tools: McpToolDefinition[],
  ): void;
  onServerDisconnected(serverId: string): void;
  isClosed(): boolean;
}

export interface McpConnectionManagerOptions {
  vault: McpSecretVault;
  requestTimeoutMs: number;
  restartDelayMs: number;
  maxRestarts: number;
  host: McpConnectionHost;
}

/**
 * Owns live MCP transport sessions: client connection lifecycle, handshake,
 * stdio crash detection with linear restart backoff, and graceful shutdown.
 */
export class McpConnectionManager {
  private readonly vault: McpSecretVault;
  private readonly requestTimeoutMs: number;
  private readonly restartDelayMs: number;
  private readonly maxRestarts: number;
  private readonly host: McpConnectionHost;
  private readonly connections = new Map<string, ActiveConnection>();
  private readonly restartTimers = new Map<
    string,
    ReturnType<typeof setTimeout>
  >();
  private readonly restartAttempts = new Map<string, number>();

  constructor(options: McpConnectionManagerOptions) {
    this.vault = options.vault;
    this.requestTimeoutMs = options.requestTimeoutMs;
    this.restartDelayMs = options.restartDelayMs;
    this.maxRestarts = options.maxRestarts;
    this.host = options.host;
  }

  private transportOptions(): McpTransportOptions {
    return {
      vault: this.vault,
      requestTimeoutMs: this.requestTimeoutMs,
    };
  }

  async connect(id: string): Promise<void> {
    const row = this.host.requireServerRow(id);
    await this.disconnect(id);
    const transport = createMcpTransport(row, this.transportOptions());
    const client = new McpClient(transport, {
      timeoutMs: this.requestTimeoutMs,
    });
    const connection: ActiveConnection = {
      serverId: id,
      client,
      intentionalClose: false,
    };
    transport.onExit = (info) => {
      if (connection.intentionalClose) return;
      this.handleUnexpectedExit(id, connection, info.detail);
    };
    try {
      const init = await client.initialize();
      const tools = await client.listTools();
      this.connections.set(id, connection);
      this.host.updateServerRow(id, {
        status: "connected",
        lastError: null,
        serverName: init.serverName,
        serverVersion: init.serverVersion,
        protocolVersion: init.protocolVersion,
      });
      this.host.onSessionEstablished(row, init, tools);
      this.restartAttempts.delete(id);
    } catch (error) {
      connection.intentionalClose = true;
      await client.close().catch(() => undefined);
      if (this.connections.get(id) === connection) {
        this.connections.delete(id);
      }
      this.host.onServerDisconnected(id);
      const detail = describeMcpError(error);
      this.host.updateServerRow(id, {
        status: "error",
        lastError: detail,
      });
      throw error;
    }
  }

  async disconnect(id: string): Promise<void> {
    const connection = this.connections.get(id);
    if (connection) {
      connection.intentionalClose = true;
      this.connections.delete(id);
      await connection.client.close().catch(() => undefined);
    }
    this.host.onServerDisconnected(id);
  }

  private handleUnexpectedExit(
    id: string,
    connection: ActiveConnection,
    detail: string,
  ): void {
    if (connection.intentionalClose) return;
    if (this.connections.get(id) !== connection) return;
    this.connections.delete(id);
    this.host.onServerDisconnected(id);
    if (this.host.isClosed()) return;
    const row = this.host.getServerRow(id);
    if (!row || !row.enabled) return;
    this.host.updateServerRow(id, { status: "error", lastError: detail });
    if (toTransportKind(row.transport) === "stdio") {
      this.scheduleRestart(id, detail);
    }
  }

  clearRestartState(id: string): void {
    const timer = this.restartTimers.get(id);
    if (timer) {
      clearTimeout(timer);
      this.restartTimers.delete(id);
    }
    this.restartAttempts.delete(id);
  }

  scheduleRestart(id: string, reason: string): void {
    if (this.host.isClosed()) return;
    if (this.restartTimers.has(id)) return;
    const row = this.host.getServerRow(id);
    if (!row || !row.enabled || toTransportKind(row.transport) !== "stdio") {
      return;
    }
    const attempt = (this.restartAttempts.get(id) ?? 0) + 1;
    this.restartAttempts.set(id, attempt);
    if (attempt > this.maxRestarts) {
      this.host.updateServerRow(id, {
        status: "error",
        lastError: `MCP stdio process crashed repeatedly; automatic restart paused (${reason})`,
      });
      return;
    }
    const delay = this.restartDelayMs * attempt;
    const timer = setTimeout(() => {
      this.restartTimers.delete(id);
      if (this.host.isClosed()) return;
      const current = this.host.getServerRow(id);
      if (!current || !current.enabled) return;
      this.host.updateServerRow(id, {
        restartCount: current.restartCount + 1,
        status: "starting",
        lastError: reason,
      });
      void this.connect(id).catch((error) => {
        this.scheduleRestart(id, describeMcpError(error));
      });
    }, delay);
    timer.unref?.();
    this.restartTimers.set(id, timer);
  }

  async callTool(
    serverId: string,
    toolName: string,
    args: Record<string, unknown>,
    signal?: AbortSignal,
  ): Promise<McpCallToolResult> {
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
          this.host.updateServerRow(serverId, {
            status: "error",
            lastError: describeMcpError(error),
          });
        }
      }
      throw error;
    }
  }

  async close(): Promise<void> {
    for (const timer of this.restartTimers.values()) {
      clearTimeout(timer);
    }
    this.restartTimers.clear();
    this.restartAttempts.clear();
    const connections = [...this.connections.values()];
    this.connections.clear();
    for (const connection of connections) {
      connection.intentionalClose = true;
      this.host.onServerDisconnected(connection.serverId);
    }
    await Promise.all(
      connections.map((connection) =>
        connection.client.close().catch(() => undefined),
      ),
    );
  }
}
