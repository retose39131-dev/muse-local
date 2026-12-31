import type { PresentedOptionDto, SandboxProxyAuth } from "@muse/shared";
import type { SentinelAction } from "../sentinel/policy.js";
import { z } from "zod";
import type { LlmToolDescriptor } from "../llm/gateway.js";

export interface AgentToolContext {
  runId: string;
  threadId: string;
  toolCallId: string;
  signal: AbortSignal;
  /** Per-Run Sentinel proxy credentials forwarded to Sandbox shell egress. */
  proxyAuth?: SandboxProxyAuth;
  /** Available to the main agent only; sub-agents cannot nest further. */
  runSubagent?: (input: {
    task: string;
    label?: string;
  }) => Promise<unknown>;
  /** Persists quick-reply options on the assistant message invoking the tool. */
  presentOptions?: (
    options: PresentedOptionDto[],
  ) => Promise<void> | void;
  /** Marks the current Run as silent so completion suppresses noisy output and notifications. */
  markNothingToDo?: (reason?: string) => void;
  /** Adds an emoji reaction to an Owner message in the current Thread. */
  reactToOwnerMessage?: (
    emoji: string,
    messageId?: number,
  ) => Promise<unknown> | unknown;
}

export interface AgentTool {
  name: string;
  description: string;
  paramsSchema: z.ZodType<Record<string, unknown>>;
  /** Optional native JSON Schema exposed to the model (e.g. MCP tool schemas). */
  inputSchema?: Record<string, unknown>;
  buildAction(params: Record<string, unknown>): SentinelAction;
  execute(
    params: Record<string, unknown>,
    context: AgentToolContext,
  ): Promise<unknown>;
  /** Optional Chinese human-readable timeline label/detail for this tool call. */
  describeStep?(
    params: Record<string, unknown>,
    result?: unknown,
  ): string;
}

export class ToolExecutionError extends Error {
  readonly output: string;

  constructor(message: string, output = "") {
    super(message);
    this.name = "ToolExecutionError";
    this.output = output;
  }
}

export type ToolValidation =
  | { ok: true; data: Record<string, unknown> }
  | { ok: false; issues: Array<{ path: string; message: string }> };

export class AgentToolRegistry {
  private readonly tools = new Map<string, AgentTool>();

  constructor(tools: readonly AgentTool[] = []) {
    for (const tool of tools) this.register(tool);
  }

  register(tool: AgentTool): void {
    if (this.tools.has(tool.name)) {
      throw new Error(`Duplicate agent tool registration: ${tool.name}`);
    }
    this.tools.set(tool.name, tool);
  }

  get(name: string): AgentTool | undefined {
    return this.tools.get(name);
  }

  unregister(name: string): boolean {
    return this.tools.delete(name);
  }

  list(): AgentTool[] {
    return [...this.tools.values()];
  }

  descriptors(): LlmToolDescriptor[] {
    return this.list().map((tool) => {
      let inputSchema: Record<string, unknown> | undefined = tool.inputSchema;
      if (!inputSchema) {
        try {
          inputSchema = z.toJSONSchema(tool.paramsSchema) as Record<
            string,
            unknown
          >;
        } catch {
          inputSchema = undefined;
        }
      }
      return {
        name: tool.name,
        description: tool.description,
        inputSchema,
      };
    });
  }

  validate(name: string, params: unknown): ToolValidation {
    const tool = this.get(name);
    if (!tool) {
      return {
        ok: false,
        issues: [{ path: "tool", message: `Unknown tool: ${name}` }],
      };
    }
    if (params === null || typeof params !== "object" || Array.isArray(params)) {
      return {
        ok: false,
        issues: [{ path: "params", message: "Tool parameters must be an object" }],
      };
    }
    const parsed = tool.paramsSchema.safeParse(params);
    if (!parsed.success) {
      return {
        ok: false,
        issues: parsed.error.issues.map((issue) => ({
          path: issue.path.join("."),
          message: issue.message,
        })),
      };
    }
    return { ok: true, data: parsed.data as Record<string, unknown> };
  }
}
