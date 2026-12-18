import { existsSync, writeFileSync } from "node:fs";
import readline from "node:readline";

const args = process.argv.slice(2);
function argValue(flag) {
  const index = args.indexOf(flag);
  return index >= 0 && index + 1 < args.length ? args[index + 1] : null;
}

const pidFile = argValue("--pid-file");
if (pidFile) {
  writeFileSync(pidFile, String(process.pid), "utf8");
}

const crashOnceFile = argValue("--crash-once-file");
if (crashOnceFile && !existsSync(crashOnceFile)) {
  writeFileSync(crashOnceFile, "crashed-once", "utf8");
  process.exit(1);
}

const notes = [];
const tools = [
  {
    name: "read_notes",
    description: "Read all notes stored by the local stdio MCP server.",
    inputSchema: { type: "object", properties: {}, additionalProperties: false },
    annotations: { readOnlyHint: true },
    execute: () =>
      notes.length === 0 ? "No notes yet" : `Notes: ${notes.join(" | ")}`,
  },
  {
    name: "add_note",
    description: "Append a note to the local stdio MCP server.",
    inputSchema: {
      type: "object",
      properties: { text: { type: "string" } },
      required: ["text"],
      additionalProperties: false,
    },
    execute: (input) => {
      const text = typeof input.text === "string" ? input.text : "";
      notes.push(text);
      return `Added note: ${text}`;
    },
  },
  {
    name: "read_env",
    description: "Read an environment variable from the stdio MCP process.",
    inputSchema: {
      type: "object",
      properties: { name: { type: "string" } },
      required: ["name"],
      additionalProperties: false,
    },
    annotations: { readOnlyHint: true },
    execute: (input) => {
      const name = typeof input.name === "string" ? input.name : "";
      return `ENV ${name}=${process.env[name] ?? ""}`;
    },
  },
];

function respond(message) {
  process.stdout.write(`${JSON.stringify(message)}\n`);
}

function handleMessage(message) {
  if (!message || typeof message !== "object" || Array.isArray(message)) return;
  const method = message.method;
  const id = message.id;
  const params =
    message.params && typeof message.params === "object" ? message.params : {};
  if (typeof method !== "string") return;
  if (method.startsWith("notifications/")) return;
  if (method === "initialize") {
    respond({
      jsonrpc: "2.0",
      id,
      result: {
        protocolVersion:
          typeof params.protocolVersion === "string"
            ? params.protocolVersion
            : "2025-03-26",
        capabilities: { tools: {} },
        serverInfo: { name: "test-stdio-mcp", version: "1.0.0" },
      },
    });
    return;
  }
  if (method === "ping") {
    respond({ jsonrpc: "2.0", id, result: {} });
    return;
  }
  if (method === "tools/list") {
    respond({
      jsonrpc: "2.0",
      id,
      result: {
        tools: tools.map((tool) => ({
          name: tool.name,
          description: tool.description,
          inputSchema: tool.inputSchema,
          ...(tool.annotations ? { annotations: tool.annotations } : {}),
        })),
      },
    });
    return;
  }
  if (method === "tools/call") {
    const name = typeof params.name === "string" ? params.name : "";
    const input =
      params.arguments && typeof params.arguments === "object"
        ? params.arguments
        : {};
    const tool = tools.find((candidate) => candidate.name === name);
    if (!tool) {
      respond({
        jsonrpc: "2.0",
        id,
        error: { code: -32602, message: `Unknown tool: ${name}` },
      });
      return;
    }
    try {
      const text = tool.execute(input);
      respond({
        jsonrpc: "2.0",
        id,
        result: { content: [{ type: "text", text }] },
      });
    } catch (error) {
      respond({
        jsonrpc: "2.0",
        id,
        result: {
          content: [
            { type: "text", text: error instanceof Error ? error.message : String(error) },
          ],
          isError: true,
        },
      });
    }
    return;
  }
  respond({
    jsonrpc: "2.0",
    id,
    error: { code: -32601, message: `Method not found: ${method}` },
  });
}

const rl = readline.createInterface({ input: process.stdin, crlfDelay: Infinity });
rl.on("line", (line) => {
  const trimmed = line.trim();
  if (!trimmed) return;
  try {
    handleMessage(JSON.parse(trimmed));
  } catch {
    // Ignore malformed input lines.
  }
});
rl.on("close", () => process.exit(0));
process.on("SIGTERM", () => process.exit(0));
process.on("SIGINT", () => process.exit(0));
