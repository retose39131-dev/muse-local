import { z } from "zod";
import {
  presentOptionsParamsSchema,
  type PresentedOptionDto,
} from "@muse/shared";
import {
  ToolExecutionError,
  type AgentTool,
} from "./tools.js";
import type { SentinelAction } from "../sentinel/policy.js";

export const SPAWN_SUBAGENT_TOOL_NAME = "spawn_subagent";
export const PRESENT_OPTIONS_TOOL_NAME = "present_options";

export const spawnSubagentParamsSchema = z.object({
  task: z
    .string()
    .trim()
    .min(1, "Task is required")
    .max(8_000, "Task is too long"),
  label: z.string().trim().min(1).max(80).optional(),
});

export type SpawnSubagentParams = z.infer<typeof spawnSubagentParamsSchema>;

export interface SpawnSubagentResult {
  subagentIndex: number;
  number: string;
  label: string;
  status: "running" | "completed" | "failed" | "cancelled";
  summary: string | null;
  inputTokens: number;
  outputTokens: number;
}

function controlAction(
  method: string,
  params: Record<string, unknown>,
): SentinelAction {
  return {
    kind: "tool",
    target: "agent",
    method,
    access: "read",
    params,
  };
}

export function createSpawnSubagentTool(): AgentTool {
  return {
    name: SPAWN_SUBAGENT_TOOL_NAME,
    description:
      "Spawn an independent Sub-agent (auto-numbered 子智能体 01, 02, …) to carry out a focused file, shell, browser or connector task. The Sub-agent shares this Run's Sentinel policies, Approvals and budget limits, and returns a concise summary. Maximum nesting depth is 1: Sub-agents cannot spawn further Sub-agents.",
    paramsSchema: spawnSubagentParamsSchema,
    buildAction(params) {
      return controlAction(SPAWN_SUBAGENT_TOOL_NAME, params);
    },
    async execute(params, context) {
      if (!context.runSubagent) {
        throw new ToolExecutionError(
          "Sub-agent spawning is not available in this context",
        );
      }
      const parsed = spawnSubagentParamsSchema.safeParse(params);
      if (!parsed.success) {
        throw new ToolExecutionError(
          `INVALID_ARGUMENTS: ${parsed.error.issues[0]?.message ?? "Invalid arguments"}`,
        );
      }
      return context.runSubagent({
        task: parsed.data.task,
        ...(parsed.data.label !== undefined
          ? { label: parsed.data.label }
          : {}),
      });
    },
  };
}

export function createPresentOptionsTool(): AgentTool {
  return {
    name: PRESENT_OPTIONS_TOOL_NAME,
    description:
      "Present a short list of interactive quick-reply option cards/tabs for the Owner at the end of your reply. MUST be used whenever you ask the Owner to choose between options (typically 2–5): each option has a short label, the exact sendText to send as the Owner's next message, and an optional subtitle. Do not write numbered or bulleted choice lists in plain prose when this tool applies.",
    paramsSchema: presentOptionsParamsSchema,
    buildAction(params) {
      return controlAction(PRESENT_OPTIONS_TOOL_NAME, params);
    },
    async execute(params, context) {
      const parsed = presentOptionsParamsSchema.safeParse(params);
      if (!parsed.success) {
        throw new ToolExecutionError(
          `INVALID_ARGUMENTS: ${parsed.error.issues[0]?.message ?? "Invalid arguments"}`,
        );
      }
      const options: PresentedOptionDto[] = parsed.data.options.map(
        (option) => {
          const normalized: PresentedOptionDto = {
            label: option.label,
            sendText: option.sendText,
          };
          if (option.subtitle !== undefined) {
            normalized.subtitle = option.subtitle;
          }
          return normalized;
        },
      );
      await context.presentOptions?.(options);
      return {
        presented: options.length,
        options,
      };
    },
  };
}
