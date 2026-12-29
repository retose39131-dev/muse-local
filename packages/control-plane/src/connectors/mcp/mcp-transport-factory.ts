import {
  McpClient,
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
import { McpTransportError, type McpTransport } from "./protocol.js";
import { StdioTransport } from "./stdio-transport.js";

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
