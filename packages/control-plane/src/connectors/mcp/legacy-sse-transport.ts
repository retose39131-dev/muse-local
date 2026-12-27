import {
  McpTransportError,
  RequestTracker,
  buildServerRequestResponse,
  isJsonRpcRequest,
  normalizeJsonRpcMessage,
  parseJsonRpcMessage,
  readSseEvents,
  type JsonRpcMessage,
  type JsonRpcResponseMessage,
  type McpRequestOptions,
  type McpTransport,
  type ParsedSseEvent,
} from "./protocol.js";
import { buildHeaders, type HttpTransportOptions } from "./http-transport.js";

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

/**
 * Legacy MCP HTTP+SSE transport: a long-lived GET stream announces a POST
 * endpoint and delivers JSON-RPC responses for requests sent to that endpoint.
 */
export class LegacySseTransport implements McpTransport {
  private readonly url: string;
  private readonly baseHeaders: Record<string, string>;
  private readonly timeoutMs: number;
  private readonly tracker: RequestTracker;
  private endpointUrl: string | null = null;
  private openController: AbortController | null = null;
  private opened = false;
  private closed = false;
  private openPromise: Promise<void> | null = null;

  constructor(options: HttpTransportOptions) {
    this.url = options.url;
    this.baseHeaders = options.headers ?? {};
    this.timeoutMs = options.timeoutMs ?? 15_000;
    this.tracker = new RequestTracker({ timeoutMs: this.timeoutMs });
  }

  private postHeaders(): Headers {
    return buildHeaders(this.baseHeaders, {
      "content-type": "application/json",
      accept: "application/json, text/event-stream",
    });
  }

  private streamHeaders(): Headers {
    const headers = new Headers();
    for (const [key, value] of Object.entries(this.baseHeaders)) {
      headers.set(key, value);
    }
    if (!headers.has("accept")) headers.set("accept", "text/event-stream");
    return headers;
  }

  async open(): Promise<void> {
    if (this.opened) return;
    if (this.openPromise) return this.openPromise;
    this.closed = false;
    this.openPromise = this.openInternal();
    try {
      await this.openPromise;
    } catch (error) {
      this.openPromise = null;
      throw error;
    }
  }

  private async openInternal(): Promise<void> {
    const controller = new AbortController();
    this.openController = controller;
    const timer = setTimeout(() => controller.abort(), this.timeoutMs);
    timer.unref?.();
    let response: Response;
    try {
      response = await fetch(this.url, {
        method: "GET",
        headers: this.streamHeaders(),
        signal: controller.signal,
      });
    } catch (error) {
      clearTimeout(timer);
      throw new McpTransportError(
        "MCP_SSE_CONNECT_FAILED",
        `MCP SSE connection failed: ${
          error instanceof Error ? error.message : String(error)
        }`,
        { cause: error },
      );
    }
    clearTimeout(timer);
    if (!response.ok || !response.body) {
      const text = await response.text().catch(() => "");
      throw new McpTransportError(
        "MCP_HTTP_ERROR",
        `MCP SSE stream failed with HTTP ${response.status}${
          text.trim() ? `: ${text.trim().slice(0, 500)}` : ""
        }`,
      );
    }

    let resolveEndpoint!: () => void;
    let rejectEndpoint!: (error: Error) => void;
    const endpointReady = new Promise<void>((resolve, reject) => {
      resolveEndpoint = resolve;
      rejectEndpoint = reject;
    });
    const endpointTimer = setTimeout(() => {
      rejectEndpoint(
        new McpTransportError(
          "MCP_REQUEST_TIMEOUT",
          `MCP SSE endpoint event timed out after ${this.timeoutMs}ms`,
        ),
      );
      controller.abort();
    }, this.timeoutMs);
    endpointTimer.unref?.();

    void (async () => {
      try {
        for await (const event of readSseEvents(response.body!)) {
          if (event.event === "endpoint") {
            const rawEndpoint = event.data.trim();
            if (!rawEndpoint) continue;
            this.endpointUrl = new URL(rawEndpoint, this.url).toString();
            clearTimeout(endpointTimer);
            resolveEndpoint();
            continue;
          }
          const messages = parseSseMessages(event);
          for (const message of messages) {
            if (isJsonRpcRequest(message)) {
              void this.sendServerResponse(buildServerRequestResponse(message));
              continue;
            }
            this.tracker.settle(message);
          }
        }
        clearTimeout(endpointTimer);
        if (!this.endpointUrl) {
          rejectEndpoint(
            new McpTransportError(
              "MCP_SSE_NO_ENDPOINT",
              "MCP SSE stream closed before announcing an endpoint",
            ),
          );
        }
        if (!this.closed) {
          this.tracker.failAll(
            new McpTransportError(
              "MCP_SSE_CLOSED",
              "MCP SSE stream closed unexpectedly",
            ),
          );
        }
      } catch (error) {
        clearTimeout(endpointTimer);
        const failure =
          error instanceof Error
            ? error
            : new Error(String(error));
        if (!this.opened) {
          rejectEndpoint(
            new McpTransportError(
              "MCP_SSE_CONNECT_FAILED",
              `MCP SSE stream failed: ${failure.message}`,
              { cause: failure },
            ),
          );
        }
        if (!this.closed) {
          this.tracker.failAll(
            new McpTransportError(
              "MCP_SSE_CLOSED",
              `MCP SSE stream failed: ${failure.message}`,
              { cause: failure },
            ),
          );
        }
      }
    })();

    await endpointReady;
    this.opened = true;
  }

  private async sendServerResponse(
    message: JsonRpcResponseMessage,
  ): Promise<void> {
    if (!this.endpointUrl) return;
    try {
      await fetch(this.endpointUrl, {
        method: "POST",
        headers: this.postHeaders(),
        body: JSON.stringify(message),
        signal: AbortSignal.timeout(this.timeoutMs),
      }).then((response) => response.body?.cancel().catch(() => undefined));
    } catch {
      // Ignore best-effort responses to server-initiated requests.
    }
  }

  private async postMessage(payload: unknown): Promise<Response> {
    await this.open();
    if (!this.endpointUrl) {
      throw new McpTransportError(
        "MCP_SSE_NOT_CONNECTED",
        "MCP SSE endpoint is not available",
      );
    }
    const response = await fetch(this.endpointUrl, {
      method: "POST",
      headers: this.postHeaders(),
      body: JSON.stringify(payload),
      signal: AbortSignal.timeout(this.timeoutMs),
    });
    if (!response.ok) {
      const text = await response.text().catch(() => "");
      throw new McpTransportError(
        "MCP_HTTP_ERROR",
        `MCP SSE message POST failed with HTTP ${response.status}${
          text.trim() ? `: ${text.trim().slice(0, 500)}` : ""
        }`,
      );
    }
    return response;
  }

  async request(
    method: string,
    params?: unknown,
    options?: McpRequestOptions,
  ): Promise<unknown> {
    if (this.closed) {
      throw new McpTransportError(
        "MCP_TRANSPORT_CLOSED",
        "MCP SSE transport is closed",
      );
    }
    await this.open();
    return this.tracker.request(method, params, options, async (message) => {
      const response = await this.postMessage(message);
      const text = await response.text();
      if (text.trim()) {
        const direct = parseJsonRpcMessage(text);
        if (direct) {
          if (isJsonRpcRequest(direct)) {
            void this.sendServerResponse(buildServerRequestResponse(direct));
          } else {
            this.tracker.settle(direct);
          }
        }
      }
    });
  }

  async notify(method: string, params?: unknown): Promise<void> {
    if (this.closed) {
      throw new McpTransportError(
        "MCP_TRANSPORT_CLOSED",
        "MCP SSE transport is closed",
      );
    }
    const response = await this.postMessage({
      jsonrpc: "2.0",
      method,
      ...(params !== undefined ? { params } : {}),
    });
    await response.body?.cancel().catch(() => undefined);
  }

  async close(): Promise<void> {
    if (this.closed) return;
    this.closed = true;
    this.opened = false;
    this.openPromise = null;
    this.openController?.abort();
    this.openController = null;
    this.tracker.failAll(
      new McpTransportError("MCP_TRANSPORT_CLOSED", "MCP SSE transport closed"),
    );
    this.endpointUrl = null;
  }
}
