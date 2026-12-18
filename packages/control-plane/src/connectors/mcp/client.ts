import {
  MCP_CLIENT_INFO,
  MCP_PROTOCOL_VERSION,
  McpTransportError,
  type McpRequestOptions,
  type McpTransport,
} from "./protocol.js";

export interface McpToolAnnotations {
  title?: string;
  readOnlyHint?: boolean;
  destructiveHint?: boolean;
  idempotentHint?: boolean;
  openWorldHint?: boolean;
  [key: string]: unknown;
}

export interface McpToolDefinition {
  name: string;
  description?: string;
  inputSchema?: Record<string, unknown>;
  annotations?: McpToolAnnotations;
  [key: string]: unknown;
}

export interface McpInitializeResult {
  protocolVersion: string | null;
  serverName: string | null;
  serverVersion: string | null;
  capabilities: Record<string, unknown>;
  raw: unknown;
}

export interface McpCallToolResult {
  content?: unknown;
  structuredContent?: unknown;
  isError?: boolean;
  [key: string]: unknown;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

function parseInitializeResult(raw: unknown): McpInitializeResult {
  const record = isRecord(raw) ? raw : {};
  const serverInfo = isRecord(record.serverInfo) ? record.serverInfo : {};
  return {
    protocolVersion:
      typeof record.protocolVersion === "string"
        ? record.protocolVersion
        : null,
    serverName:
      typeof serverInfo.name === "string" ? serverInfo.name : null,
    serverVersion:
      typeof serverInfo.version === "string" ? serverInfo.version : null,
    capabilities: isRecord(record.capabilities) ? record.capabilities : {},
    raw,
  };
}

export class McpClient {
  private readonly transport: McpTransport;
  private readonly timeoutMs: number;
  private initialized = false;

  constructor(transport: McpTransport, options: { timeoutMs?: number } = {}) {
    this.transport = transport;
    this.timeoutMs = options.timeoutMs ?? 15_000;
  }

  async initialize(
    options: McpRequestOptions = {},
  ): Promise<McpInitializeResult> {
    await this.transport.open();
    const raw = await this.transport.request(
      "initialize",
      {
        protocolVersion: MCP_PROTOCOL_VERSION,
        capabilities: {},
        clientInfo: MCP_CLIENT_INFO,
      },
      {
        ...options,
        timeoutMs: options.timeoutMs ?? this.timeoutMs,
      },
    );
    await this.transport.notify("notifications/initialized", {});
    this.initialized = true;
    return parseInitializeResult(raw);
  }

  async listTools(
    options: McpRequestOptions = {},
  ): Promise<McpToolDefinition[]> {
    if (!this.initialized) {
      throw new McpTransportError(
        "MCP_NOT_INITIALIZED",
        "MCP client must be initialized before listing tools",
      );
    }
    const tools: McpToolDefinition[] = [];
    let cursor: string | undefined;
    for (let page = 0; page < 50; page += 1) {
      const raw = await this.transport.request(
        "tools/list",
        cursor ? { cursor } : {},
        {
          ...options,
          timeoutMs: options.timeoutMs ?? this.timeoutMs,
        },
      );
      const record = isRecord(raw) ? raw : {};
      const list = Array.isArray(record.tools) ? record.tools : [];
      for (const item of list) {
        if (!isRecord(item) || typeof item.name !== "string") continue;
        const tool: McpToolDefinition = {
          ...item,
          name: item.name,
          ...(typeof item.description === "string"
            ? { description: item.description }
            : {}),
          ...(isRecord(item.inputSchema)
            ? { inputSchema: item.inputSchema }
            : {}),
          ...(isRecord(item.annotations)
            ? { annotations: item.annotations as McpToolAnnotations }
            : {}),
        };
        tools.push(tool);
      }
      const nextCursor =
        typeof record.nextCursor === "string" && record.nextCursor.length > 0
          ? record.nextCursor
          : undefined;
      if (!nextCursor) break;
      cursor = nextCursor;
    }
    return tools;
  }

  async callTool(
    name: string,
    args: Record<string, unknown>,
    options: McpRequestOptions = {},
  ): Promise<McpCallToolResult> {
    if (!this.initialized) {
      throw new McpTransportError(
        "MCP_NOT_INITIALIZED",
        "MCP client must be initialized before calling tools",
      );
    }
    const raw = await this.transport.request(
      "tools/call",
      { name, arguments: args },
      {
        ...options,
        timeoutMs: options.timeoutMs ?? this.timeoutMs,
      },
    );
    return isRecord(raw) ? (raw as McpCallToolResult) : { content: raw };
  }

  async close(): Promise<void> {
    this.initialized = false;
    await this.transport.close();
  }
}

export function formatMcpToolResult(result: McpCallToolResult): {
  ok: boolean;
  output: string;
} {
  const parts: string[] = [];
  if (Array.isArray(result.content)) {
    for (const item of result.content) {
      if (!isRecord(item)) {
        if (item !== undefined && item !== null) parts.push(String(item));
        continue;
      }
      if (item.type === "text" && typeof item.text === "string") {
        parts.push(item.text);
      } else if (item.type === "image") {
        parts.push(`[image${typeof item.mimeType === "string" ? ` ${item.mimeType}` : ""}]`);
      } else if (item.type === "resource" && isRecord(item.resource)) {
        const resource = item.resource;
        if (typeof resource.text === "string") {
          parts.push(resource.text);
        } else {
          parts.push(
            `[resource ${typeof resource.uri === "string" ? resource.uri : ""}]`,
          );
        }
      } else {
        try {
          parts.push(JSON.stringify(item));
        } catch {
          parts.push(String(item));
        }
      }
    }
  }
  if (result.structuredContent !== undefined) {
    try {
      parts.push(JSON.stringify(result.structuredContent));
    } catch {
      parts.push(String(result.structuredContent));
    }
  }
  if (parts.length === 0) {
    try {
      return {
        ok: result.isError !== true,
        output: JSON.stringify(result),
      };
    } catch {
      return { ok: result.isError !== true, output: String(result) };
    }
  }
  return {
    ok: result.isError !== true,
    output: parts.join("\n"),
  };
}
