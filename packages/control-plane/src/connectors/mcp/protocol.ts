export const MCP_PROTOCOL_VERSION = "2025-03-26";
export const MCP_CLIENT_INFO = {
  name: "muse-local",
  version: "0.1.0",
} as const;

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

export interface McpRequestOptions {
  signal?: AbortSignal;
  timeoutMs?: number;
}

export interface McpTransport {
  open(): Promise<void>;
  request(
    method: string,
    params?: unknown,
    options?: McpRequestOptions,
  ): Promise<unknown>;
  notify(method: string, params?: unknown): Promise<void>;
  close(): Promise<void>;
  readonly pid?: number | null;
  onExit?: (info: {
    code: number | null;
    signal: string | null;
    detail: string;
  }) => void;
}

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

interface PendingEntry {
  finish: (error?: Error, result?: unknown) => void;
}

export class RequestTracker {
  private nextId = 1;
  private readonly pending = new Map<string | number, PendingEntry>();
  private readonly timeoutMs: number;

  constructor(options: { timeoutMs?: number } = {}) {
    this.timeoutMs = options.timeoutMs ?? 15_000;
  }

  request(
    method: string,
    params: unknown,
    options: McpRequestOptions | undefined,
    send: (message: JsonRpcRequestMessage) => void | Promise<void>,
  ): Promise<unknown> {
    const id = this.nextId++;
    const timeoutMs = options?.timeoutMs ?? this.timeoutMs;
    return new Promise<unknown>((resolve, reject) => {
      let settled = false;
      const cleanup = () => {
        clearTimeout(timer);
        options?.signal?.removeEventListener("abort", onAbort);
        this.pending.delete(id);
      };
      const finish = (error?: Error, result?: unknown) => {
        if (settled) return;
        settled = true;
        cleanup();
        if (error) reject(error);
        else resolve(result);
      };
      const timer = setTimeout(() => {
        finish(
          new McpTransportError(
            "MCP_REQUEST_TIMEOUT",
            `MCP request ${method} timed out after ${timeoutMs}ms`,
          ),
        );
      }, timeoutMs);
      timer.unref?.();
      const onAbort = () => finish(createAbortError());
      if (options?.signal?.aborted) {
        finish(createAbortError());
        return;
      }
      options?.signal?.addEventListener("abort", onAbort, { once: true });
      this.pending.set(id, { finish });
      Promise.resolve()
        .then(() =>
          send({
            jsonrpc: "2.0",
            id,
            method,
            ...(params !== undefined ? { params } : {}),
          }),
        )
        .catch((error) => {
          finish(
            error instanceof Error
              ? error
              : new McpTransportError("MCP_SEND_FAILED", String(error)),
          );
        });
    });
  }

  settle(message: JsonRpcMessage): boolean {
    if (!isJsonRpcResponse(message)) return false;
    if (message.id === null) return false;
    const entry = this.pending.get(message.id);
    if (!entry) return false;
    if (message.error) {
      entry.finish(new McpProtocolError(message.error));
    } else {
      entry.finish(undefined, message.result ?? null);
    }
    return true;
  }

  failAll(error: Error): void {
    for (const entry of [...this.pending.values()]) {
      entry.finish(error);
    }
    this.pending.clear();
  }

  get size(): number {
    return this.pending.size;
  }
}

export interface ParsedSseEvent {
  event: string;
  data: string;
  id?: string;
}

export function parseSseEventBlock(block: string): ParsedSseEvent | null {
  const lines = block.split(/\r?\n/);
  let event = "message";
  let id: string | undefined;
  const dataLines: string[] = [];
  for (const line of lines) {
    if (!line || line.startsWith(":")) continue;
    const separator = line.indexOf(":");
    const field = separator === -1 ? line : line.slice(0, separator);
    let value = separator === -1 ? "" : line.slice(separator + 1);
    if (value.startsWith(" ")) value = value.slice(1);
    if (field === "event") event = value || "message";
    else if (field === "data") dataLines.push(value);
    else if (field === "id") id = value;
  }
  if (dataLines.length === 0 && event === "message") return null;
  return {
    event,
    data: dataLines.join("\n"),
    ...(id !== undefined ? { id } : {}),
  };
}

export function splitSseBuffer(buffer: string): {
  events: ParsedSseEvent[];
  rest: string;
} {
  const events: ParsedSseEvent[] = [];
  let rest = buffer;
  while (true) {
    const match = /\r?\n\r?\n/.exec(rest);
    if (!match || match.index === undefined) break;
    const block = rest.slice(0, match.index);
    rest = rest.slice(match.index + match[0].length);
    const event = parseSseEventBlock(block);
    if (event) events.push(event);
  }
  return { events, rest };
}

export async function* readSseEvents(
  body: ReadableStream<Uint8Array>,
): AsyncGenerator<ParsedSseEvent> {
  const reader = body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  let completed = false;
  try {
    while (true) {
      const { value, done } = await reader.read();
      if (done) {
        completed = true;
        break;
      }
      buffer += decoder.decode(value, { stream: true });
      const { events, rest } = splitSseBuffer(buffer);
      buffer = rest;
      for (const event of events) yield event;
    }
    buffer += decoder.decode();
    const { events } = splitSseBuffer(`${buffer}\n\n`);
    for (const event of events) yield event;
  } finally {
    if (!completed) {
      await reader.cancel().catch(() => undefined);
    }
    try {
      reader.releaseLock();
    } catch {
      // Ignore reader cleanup failures.
    }
  }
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
