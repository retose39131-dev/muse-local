import {
  MCP_PROTOCOL_VERSION,
  McpTransportError,
  createAbortError,
  readSseEvents,
  unwrapJsonRpcResponse,
  type McpRequestOptions,
  type McpTransport,
} from "./protocol.js";
import {
  buildHeaders,
  matchResponse,
  parseJsonResponseText,
  type HttpTransportOptions,
} from "./http-transport.js";
import { parseSseMessages } from "./legacy-sse-transport.js";

/**
 * MCP Streamable HTTP transport: JSON-RPC requests are POSTed to a single
 * endpoint and may be answered with either application/json or an SSE stream.
 */
export class StreamableHttpTransport implements McpTransport {
  private readonly url: string;
  private readonly baseHeaders: Record<string, string>;
  private readonly timeoutMs: number;
  private nextId = 1;
  private sessionId: string | null = null;
  private closed = false;

  constructor(options: HttpTransportOptions) {
    this.url = options.url;
    this.baseHeaders = options.headers ?? {};
    this.timeoutMs = options.timeoutMs ?? 15_000;
  }

  async open(): Promise<void> {
    this.closed = false;
  }

  private headers(extra: Record<string, string> = {}): Headers {
    const headers = buildHeaders(this.baseHeaders, {
      "content-type": "application/json",
      accept: "application/json, text/event-stream",
      ...extra,
    });
    if (this.sessionId) headers.set("mcp-session-id", this.sessionId);
    headers.set("mcp-protocol-version", MCP_PROTOCOL_VERSION);
    return headers;
  }

  async request(
    method: string,
    params?: unknown,
    options?: McpRequestOptions,
  ): Promise<unknown> {
    if (this.closed) {
      throw new McpTransportError(
        "MCP_TRANSPORT_CLOSED",
        "MCP HTTP transport is closed",
      );
    }
    const id = this.nextId++;
    const timeoutMs = options?.timeoutMs ?? this.timeoutMs;
    const controller = new AbortController();
    let timedOut = false;
    const timer = setTimeout(() => {
      timedOut = true;
      controller.abort();
    }, timeoutMs);
    timer.unref?.();
    const onAbort = () => controller.abort();
    if (options?.signal?.aborted) {
      clearTimeout(timer);
      throw createAbortError();
    }
    options?.signal?.addEventListener("abort", onAbort, { once: true });

    try {
      const response = await fetch(this.url, {
        method: "POST",
        headers: this.headers(),
        body: JSON.stringify({
          jsonrpc: "2.0",
          id,
          method,
          ...(params !== undefined ? { params } : {}),
        }),
        signal: controller.signal,
      });
      const sessionId = response.headers.get("mcp-session-id");
      if (sessionId) this.sessionId = sessionId;
      if (!response.ok) {
        const text = await response.text().catch(() => "");
        throw new McpTransportError(
          "MCP_HTTP_ERROR",
          `MCP HTTP request failed with HTTP ${response.status}${
            text.trim() ? `: ${text.trim().slice(0, 500)}` : ""
          }`,
        );
      }
      const contentType = (
        response.headers.get("content-type") ?? ""
      ).toLowerCase();
      if (contentType.includes("text/event-stream") && response.body) {
        for await (const event of readSseEvents(response.body)) {
          const messages = parseSseMessages(event);
          const match = matchResponse(messages, id);
          if (match) return unwrapJsonRpcResponse(match);
        }
        throw new McpTransportError(
          "MCP_EMPTY_RESPONSE",
          `MCP SSE response for ${method} ended before a response arrived`,
        );
      }
      const text = await response.text();
      const message = parseJsonResponseText(text);
      if ("method" in message) {
        throw new McpTransportError(
          "MCP_INVALID_RESPONSE",
          "MCP server returned a request instead of a response",
        );
      }
      if (message.id !== id) {
        // Some servers omit the id on single-request responses.
        if (message.id === null) return unwrapJsonRpcResponse(message);
        throw new McpTransportError(
          "MCP_ID_MISMATCH",
          `MCP response id ${String(message.id)} did not match request id ${id}`,
        );
      }
      return unwrapJsonRpcResponse(message);
    } catch (error) {
      if (timedOut) {
        throw new McpTransportError(
          "MCP_REQUEST_TIMEOUT",
          `MCP request ${method} timed out after ${timeoutMs}ms`,
        );
      }
      if (options?.signal?.aborted) throw createAbortError();
      if (error instanceof McpTransportError) throw error;
      if (error instanceof Error && error.name === "AbortError") {
        throw createAbortError();
      }
      throw new McpTransportError(
        "MCP_HTTP_ERROR",
        `MCP HTTP request failed: ${
          error instanceof Error ? error.message : String(error)
        }`,
        { cause: error },
      );
    } finally {
      clearTimeout(timer);
      options?.signal?.removeEventListener("abort", onAbort);
    }
  }

  async notify(method: string, params?: unknown): Promise<void> {
    if (this.closed) {
      throw new McpTransportError(
        "MCP_TRANSPORT_CLOSED",
        "MCP HTTP transport is closed",
      );
    }
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), this.timeoutMs);
    timer.unref?.();
    try {
      const response = await fetch(this.url, {
        method: "POST",
        headers: this.headers(),
        body: JSON.stringify({
          jsonrpc: "2.0",
          method,
          ...(params !== undefined ? { params } : {}),
        }),
        signal: controller.signal,
      });
      const sessionId = response.headers.get("mcp-session-id");
      if (sessionId) this.sessionId = sessionId;
      if (!response.ok) {
        const text = await response.text().catch(() => "");
        throw new McpTransportError(
          "MCP_HTTP_ERROR",
          `MCP HTTP notification failed with HTTP ${response.status}${
            text.trim() ? `: ${text.trim().slice(0, 500)}` : ""
          }`,
        );
      }
      await response.body?.cancel().catch(() => undefined);
    } catch (error) {
      if (error instanceof McpTransportError) throw error;
      throw new McpTransportError(
        "MCP_HTTP_ERROR",
        `MCP HTTP notification failed: ${
          error instanceof Error ? error.message : String(error)
        }`,
        { cause: error },
      );
    } finally {
      clearTimeout(timer);
    }
  }

  async close(): Promise<void> {
    if (this.closed) return;
    this.closed = true;
    if (!this.sessionId) return;
    try {
      const headers = this.headers();
      await fetch(this.url, {
        method: "DELETE",
        headers,
        signal: AbortSignal.timeout(1_000),
      })
        .then((response) => response.body?.cancel().catch(() => undefined))
        .catch(() => undefined);
    } catch {
      // Session termination is best-effort.
    }
  }
}
