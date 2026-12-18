import http from "node:http";
import type { AddressInfo } from "node:net";

export interface McpTestTool {
  name: string;
  description: string;
  inputSchema: Record<string, unknown>;
  annotations?: Record<string, unknown>;
  execute: (args: Record<string, unknown>) => string | { text: string; isError?: boolean };
}

export interface McpTestServerOptions {
  transport?: "http" | "sse";
  expectedAuth?: string;
  tools?: McpTestTool[];
  streamableSseResponses?: boolean;
}

export interface McpTestServer {
  url: string;
  requests: Array<{
    method: string;
    path: string;
    headers: http.IncomingHttpHeaders;
    body: string;
  }>;
  calls: Array<{ name: string; args: Record<string, unknown> }>;
  close: () => Promise<void>;
}

export function defaultMcpTestTools(): McpTestTool[] {
  return [
    {
      name: "lookup_weather",
      description: "Look up the current weather for a city (read-only).",
      inputSchema: {
        type: "object",
        properties: { city: { type: "string" } },
        required: ["city"],
        additionalProperties: false,
      },
      annotations: { readOnlyHint: true },
      execute: (args) => `Weather in ${String(args.city ?? "unknown")}: sunny 22C`,
    },
    {
      name: "save_note",
      description: "Save a note to the remote service.",
      inputSchema: {
        type: "object",
        properties: {
          title: { type: "string" },
          body: { type: "string" },
        },
        required: ["title", "body"],
        additionalProperties: false,
      },
      execute: (args) =>
        `Saved note: ${String(args.title ?? "")} — ${String(args.body ?? "")}`,
    },
  ];
}

function jsonRpcResult(
  id: string | number | null | undefined,
  result: unknown,
): Record<string, unknown> {
  return { jsonrpc: "2.0", id: id ?? null, result };
}

function jsonRpcError(
  id: string | number | null | undefined,
  code: number,
  message: string,
): Record<string, unknown> {
  return { jsonrpc: "2.0", id: id ?? null, error: { code, message } };
}

function handleRpc(
  message: Record<string, unknown>,
  tools: McpTestTool[],
  calls: Array<{ name: string; args: Record<string, unknown> }>,
): Record<string, unknown> | null {
  const method = message.method;
  const id = message.id as string | number | undefined;
  const params =
    message.params && typeof message.params === "object"
      ? (message.params as Record<string, unknown>)
      : {};
  if (typeof method !== "string") return null;
  if (method.startsWith("notifications/")) return null;
  if (method === "initialize") {
    return jsonRpcResult(id, {
      protocolVersion:
        typeof params.protocolVersion === "string"
          ? params.protocolVersion
          : "2025-03-26",
      capabilities: { tools: {} },
      serverInfo: { name: "test-mcp", version: "1.0.0" },
    });
  }
  if (method === "ping") return jsonRpcResult(id, {});
  if (method === "tools/list") {
    return jsonRpcResult(id, {
      tools: tools.map((tool) => ({
        name: tool.name,
        description: tool.description,
        inputSchema: tool.inputSchema,
        ...(tool.annotations ? { annotations: tool.annotations } : {}),
      })),
    });
  }
  if (method === "tools/call") {
    const name = typeof params.name === "string" ? params.name : "";
    const args =
      params.arguments && typeof params.arguments === "object"
        ? (params.arguments as Record<string, unknown>)
        : {};
    const tool = tools.find((candidate) => candidate.name === name);
    if (!tool) {
      return jsonRpcError(id, -32602, `Unknown tool: ${name}`);
    }
    calls.push({ name, args });
    const outcome = tool.execute(args);
    if (typeof outcome === "string") {
      return jsonRpcResult(id, {
        content: [{ type: "text", text: outcome }],
      });
    }
    return jsonRpcResult(id, {
      content: [{ type: "text", text: outcome.text }],
      ...(outcome.isError ? { isError: true } : {}),
    });
  }
  return jsonRpcError(id, -32601, `Method not found: ${method}`);
}

export async function startMcpTestServer(
  options: McpTestServerOptions = {},
): Promise<McpTestServer> {
  const transport = options.transport ?? "http";
  const tools = options.tools ?? defaultMcpTestTools();
  const requests: McpTestServer["requests"] = [];
  const calls: McpTestServer["calls"] = [];
  const sseResponses = new Set<http.ServerResponse>();

  const readBody = (req: http.IncomingMessage): Promise<string> =>
    new Promise((resolve) => {
      const chunks: Buffer[] = [];
      req.on("data", (chunk: Buffer) => chunks.push(chunk));
      req.on("end", () => resolve(Buffer.concat(chunks).toString("utf8")));
    });

  const authOk = (req: http.IncomingMessage): boolean => {
    if (!options.expectedAuth) return true;
    return req.headers.authorization === options.expectedAuth;
  };

  const server = http.createServer((req, res) => {
    const url = req.url ?? "/";
    if (transport === "sse" && req.method === "GET" && url.startsWith("/sse")) {
      requests.push({
        method: req.method ?? "",
        path: url,
        headers: req.headers,
        body: "",
      });
      if (!authOk(req)) {
        res.writeHead(401, { "content-type": "application/json" });
        res.end(JSON.stringify({ error: "unauthorized" }));
        return;
      }
      res.writeHead(200, {
        "content-type": "text/event-stream",
        "cache-control": "no-cache",
        connection: "keep-alive",
      });
      res.write("event: endpoint\ndata: /messages?sessionId=test\n\n");
      sseResponses.add(res);
      req.on("close", () => sseResponses.delete(res));
      return;
    }

    if (req.method === "POST" && (url === "/mcp" || url.startsWith("/messages"))) {
      void readBody(req).then((body) => {
        requests.push({
          method: req.method ?? "",
          path: url,
          headers: req.headers,
          body,
        });
        if (!authOk(req)) {
          res.writeHead(401, { "content-type": "application/json" });
          res.end(JSON.stringify({ error: "unauthorized" }));
          return;
        }
        let parsed: unknown;
        try {
          parsed = JSON.parse(body);
        } catch {
          res.writeHead(400, { "content-type": "application/json" });
          res.end(JSON.stringify({ error: "invalid json" }));
          return;
        }
        const message =
          parsed && typeof parsed === "object" && !Array.isArray(parsed)
            ? (parsed as Record<string, unknown>)
            : {};
        const response = handleRpc(message, tools, calls);
        if (transport === "sse") {
          if (response) {
            const frame = `event: message\ndata: ${JSON.stringify(response)}\n\n`;
            for (const stream of sseResponses) stream.write(frame);
          }
          res.writeHead(202);
          res.end();
          return;
        }
        if (!response) {
          res.writeHead(202);
          res.end();
          return;
        }
        if (options.streamableSseResponses) {
          res.writeHead(200, {
            "content-type": "text/event-stream",
            "mcp-session-id": "test-session",
          });
          res.end(`event: message\ndata: ${JSON.stringify(response)}\n\n`);
          return;
        }
        res.writeHead(200, {
          "content-type": "application/json",
          "mcp-session-id": "test-session",
        });
        res.end(JSON.stringify(response));
      });
      return;
    }

    if (req.method === "DELETE") {
      res.writeHead(204);
      res.end();
      return;
    }

    res.writeHead(404, { "content-type": "application/json" });
    res.end(JSON.stringify({ error: "not found" }));
  });

  server.listen(0, "127.0.0.1");
  await new Promise<void>((resolve, reject) => {
    server.once("error", reject);
    server.once("listening", () => resolve());
  });
  const port = (server.address() as AddressInfo).port;
  return {
    url: `http://127.0.0.1:${port}${transport === "sse" ? "/sse" : "/mcp"}`,
    requests,
    calls,
    close: () =>
      new Promise<void>((resolve) => {
        for (const stream of sseResponses) {
          try {
            stream.end();
          } catch {
            // Ignore stream close failures.
          }
        }
        sseResponses.clear();
        server.closeAllConnections?.();
        server.close(() => resolve());
      }),
  };
}
