import { z } from "zod";
import type { AgentTool } from "../../agent/tools.js";
import { ToolExecutionError } from "../../agent/tools.js";
import type { SentinelAction } from "../../sentinel/policy.js";
import {
  formatMcpToolResult,
  type McpCallToolResult,
} from "./client.js";

export interface McpToolCaller {
  callTool(
    serverId: string,
    toolName: string,
    args: Record<string, unknown>,
    signal?: AbortSignal,
  ): Promise<McpCallToolResult>;
}

export interface McpAgentToolInput {
  serverId: string;
  toolName: string;
  agentToolName: string;
  description: string | null;
  inputSchema: Record<string, unknown>;
  readOnly: boolean;
  caller: McpToolCaller;
}

export function createMcpAgentTool(input: McpAgentToolInput): AgentTool {
  const description =
    input.description?.trim() ||
    `MCP tool "${input.toolName}" exposed through a Control Plane-managed MCP server.`;
  return {
    name: input.agentToolName,
    description,
    paramsSchema: z.record(z.string(), z.unknown()),
    inputSchema: input.inputSchema,
    buildAction(params): SentinelAction {
      return {
        kind: "connector",
        target: `mcp:${input.serverId}`,
        method: input.toolName,
        params,
        access: input.readOnly ? "read" : "write",
      };
    },
    async execute(params, context) {
      const result = await input.caller.callTool(
        input.serverId,
        input.toolName,
        params,
        context.signal,
      );
      const formatted = formatMcpToolResult(result);
      if (!formatted.ok) {
        throw new ToolExecutionError(
          formatted.output || `MCP tool ${input.toolName} returned an error`,
        );
      }
      return formatted.output;
    },
  };
}
