import {
  McpTransportError,
  normalizeJsonRpcMessage,
  type JsonRpcMessage,
  type JsonRpcResponseMessage,
  type ParsedSseEvent,
} from "./protocol.js";

export interface HttpTransportOptions {
  url: string;
  headers?: Record<string, string>;
  timeoutMs?: number;
}

export function buildHeaders(
  baseHeaders: Record<string, string>,
  overrides: Record<string, string>,
): Headers {
  const headers = new Headers();
  for (const [key, value] of Object.entries(baseHeaders)) {
    headers.set(key, value);
  }
  for (const [key, value] of Object.entries(overrides)) {
    if (!headers.has(key)) headers.set(key, value);
  }
  return headers;
}

export function parseJsonResponseText(text: string): JsonRpcMessage {
  const trimmed = text.trim();
  if (!trimmed) {
    throw new McpTransportError(
      "MCP_EMPTY_RESPONSE",
      "MCP server returned an empty response",
    );
  }
  try {
    const parsed: unknown = JSON.parse(trimmed);
    if (Array.isArray(parsed)) {
      const messages = parsed
        .map((item) => normalizeJsonRpcMessage(item))
        .filter((item): item is JsonRpcMessage => item !== null);
      const response = messages.find((message) => !("method" in message));
      if (response) return response;
      if (messages[0]) return messages[0];
    } else {
      const message = normalizeJsonRpcMessage(parsed);
      if (message) return message;
    }
  } catch (error) {
    throw new McpTransportError(
      "MCP_INVALID_JSON",
      "MCP server returned invalid JSON",
      { cause: error },
    );
  }
  throw new McpTransportError(
    "MCP_INVALID_RESPONSE",
    "MCP server returned an unrecognized JSON-RPC payload",
  );
}

export function matchResponse(
  messages: JsonRpcMessage[],
  expectedId: string | number,
): JsonRpcResponseMessage | null {
  for (const message of messages) {
    if (!("method" in message) && message.id === expectedId) {
      return message;
    }
  }
  return null;
}

export function parseSseMessages(event: ParsedSseEvent): JsonRpcMessage[] {
  if (!event.data.trim()) return [];
  try {
    const parsed: unknown = JSON.parse(event.data);
    if (Array.isArray(parsed)) {
      return parsed
        .map((item) => normalizeJsonRpcMessage(item))
        .filter((item): item is JsonRpcMessage => item !== null);
    }
    const message = normalizeJsonRpcMessage(parsed);
    return message ? [message] : [];
  } catch {
    return [];
  }
}
