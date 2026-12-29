import {
  createAbortError,
  isJsonRpcResponse,
  McpProtocolError,
  McpTransportError,
  type JsonRpcMessage,
  type JsonRpcRequestMessage,
} from "./json-rpc-framing.js";

export * from "./json-rpc-framing.js";
export * from "./sse-framing.js";

export const MCP_PROTOCOL_VERSION = "2025-03-26";
export const MCP_CLIENT_INFO = {
  name: "muse-local",
  version: "0.1.0",
} as const;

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
