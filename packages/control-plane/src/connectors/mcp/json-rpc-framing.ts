export interface JsonRpcErrorShape {
  code: number;
  message: string;
  data?: unknown;
}

export interface JsonRpcResponseMessage {
  jsonrpc: "2.0";
  id: string | number | null;
  result?: unknown;
  error?: JsonRpcErrorShape;
}

export interface JsonRpcRequestMessage {
  jsonrpc: "2.0";
  id: string | number;
  method: string;
  params?: unknown;
}

export interface JsonRpcNotificationMessage {
  jsonrpc: "2.0";
  method: string;
  params?: unknown;
}

export type JsonRpcMessage =
  | JsonRpcResponseMessage
  | JsonRpcRequestMessage
  | JsonRpcNotificationMessage;

export class McpTransportError extends Error {
  readonly code: string;

  constructor(code: string, message: string, options?: ErrorOptions) {
    super(message, options);
    this.name = "McpTransportError";
    this.code = code;
  }
}

export class McpProtocolError extends Error {
  readonly rpcCode: number;
  readonly data?: unknown;

  constructor(error: JsonRpcErrorShape) {
    super(error.message || `MCP protocol error (${error.code})`);
    this.name = "McpProtocolError";
    this.rpcCode = error.code;
    this.data = error.data;
  }
}

export function createAbortError(): Error {
  const error = new Error("The operation was aborted");
  error.name = "AbortError";
  return error;
}

export function isAbortError(error: unknown): boolean {
  return (
    error instanceof Error &&
    (error.name === "AbortError" ||
      (error as { code?: unknown }).code === "ABORT_ERR")
  );
}

export function parseJsonRpcMessage(raw: string): JsonRpcMessage | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;
  try {
    const parsed: unknown = JSON.parse(trimmed);
    return normalizeJsonRpcMessage(parsed);
  } catch {
    return null;
  }
}

export function normalizeJsonRpcMessage(value: unknown): JsonRpcMessage | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const record = value as Record<string, unknown>;
  if (record.jsonrpc !== "2.0") return null;
  if (typeof record.method === "string") {
    if (typeof record.id === "string" || typeof record.id === "number") {
      return {
        jsonrpc: "2.0",
        id: record.id,
        method: record.method,
        ...(record.params !== undefined ? { params: record.params } : {}),
      };
    }
    return {
      jsonrpc: "2.0",
      method: record.method,
      ...(record.params !== undefined ? { params: record.params } : {}),
    };
  }
  if ("result" in record || "error" in record) {
    const id =
      typeof record.id === "string" ||
      typeof record.id === "number" ||
      record.id === null
        ? record.id
        : null;
    const error =
      record.error && typeof record.error === "object"
        ? (record.error as JsonRpcErrorShape)
        : undefined;
    return {
      jsonrpc: "2.0",
      id,
      ...(record.result !== undefined ? { result: record.result } : {}),
      ...(error ? { error } : {}),
    };
  }
  return null;
}

export function isJsonRpcRequest(
  message: JsonRpcMessage,
): message is JsonRpcRequestMessage {
  return (
    "method" in message &&
    typeof message.method === "string" &&
    "id" in message &&
    (typeof message.id === "string" || typeof message.id === "number")
  );
}

export function isJsonRpcResponse(
  message: JsonRpcMessage,
): message is JsonRpcResponseMessage {
  return !("method" in message);
}

export function unwrapJsonRpcResponse(message: JsonRpcMessage): unknown {
  if (!isJsonRpcResponse(message)) {
    throw new McpTransportError(
      "MCP_INVALID_RESPONSE",
      "MCP server returned a non-response JSON-RPC message",
    );
  }
  if (message.error) {
    throw new McpProtocolError(message.error);
  }
  return message.result ?? null;
}

export function buildServerRequestResponse(
  message: JsonRpcRequestMessage,
): JsonRpcResponseMessage {
  if (message.method === "ping") {
    return { jsonrpc: "2.0", id: message.id, result: {} };
  }
  return {
    jsonrpc: "2.0",
    id: message.id,
    error: {
      code: -32601,
      message: `Method not found: ${message.method}`,
    },
  };
}
