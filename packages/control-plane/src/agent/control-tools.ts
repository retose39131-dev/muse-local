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
export const NOTHING_TO_DO_TOOL_NAME = "nothing_to_do";
export const MUSE_NOTHING_TO_DO_TOOL_NAME = "muse_nothing_to_do";
export const REACT_TO_USER_MESSAGE_TOOL_NAME = "react_to_user_message";
export const MUSE_REACT_TO_USER_MESSAGE_TOOL_NAME =
  "muse_react_to_user_message";

export const nothingToDoParamsSchema = z.object({
  reason: z.string().trim().max(500, "Reason is too long").optional(),
});

export type NothingToDoParams = z.infer<typeof nothingToDoParamsSchema>;

export const reactToUserMessageParamsSchema = z.object({
  emoji: z
    .string()
    .trim()
    .min(1, "Emoji is required")
    .max(32, "Emoji is too long"),
  messageId: z.number().int().positive().optional(),
});

export type ReactToUserMessageParams = z.infer<
  typeof reactToUserMessageParamsSchema
>;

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
  access: "read" | "write" = "read",
): SentinelAction {
  return {
    kind: "tool",
    target: "agent",
    method,
    access,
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
      "Present 1–5 interactive dashed quick-reply action button(s) embedded at the bottom of your assistant message. MUST be used both when asking the Owner to choose between 2–5 options AND whenever offering a clear single-step next action (1 option, such as retrying after a timeout/approval, immediately checking/seeding an Event Hook, or confirming a follow-up step). Each option has a short label, the exact sendText sent as the Owner's next message, and an optional subtitle. Do not duplicate the choice list as numbered prose.",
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

export function createNothingToDoTool(
  name: string = NOTHING_TO_DO_TOOL_NAME,
): AgentTool {
  return {
    name,
    description:
      "Explicitly mark the current Run as having nothing actionable to report (ideal for Heartbeat, Routine, or Event Hook checks). Suppresses completion notifications and avoids emitting noisy [NO_ACTION] chat messages.",
    paramsSchema: nothingToDoParamsSchema,
    buildAction(params) {
      return controlAction(NOTHING_TO_DO_TOOL_NAME, params, "read");
    },
    async execute(params, context) {
      if (!context.markNothingToDo) {
        throw new ToolExecutionError(
          "nothing_to_do is not available in this context",
        );
      }
      const parsed = nothingToDoParamsSchema.safeParse(params);
      if (!parsed.success) {
        throw new ToolExecutionError(
          `INVALID_ARGUMENTS: ${parsed.error.issues[0]?.message ?? "Invalid arguments"}`,
        );
      }
      const reason = parsed.data.reason || undefined;
      context.markNothingToDo(reason);
      return {
        ok: true,
        silent: true,
        reason: reason ?? null,
      };
    },
  };
}

export function createReactToUserMessageTool(
  name: string = REACT_TO_USER_MESSAGE_TOOL_NAME,
): AgentTool {
  return {
    name,
    description:
      "Add an emoji reaction to an Owner message in the current Thread (defaults to the latest Owner message when messageId is omitted) to acknowledge it lightly.",
    paramsSchema: reactToUserMessageParamsSchema,
    buildAction(params) {
      return controlAction(REACT_TO_USER_MESSAGE_TOOL_NAME, params, "write");
    },
    async execute(params, context) {
      if (!context.reactToOwnerMessage) {
        throw new ToolExecutionError(
          "Message reactions are not available in this context",
        );
      }
      const parsed = reactToUserMessageParamsSchema.safeParse(params);
      if (!parsed.success) {
        throw new ToolExecutionError(
          `INVALID_ARGUMENTS: ${parsed.error.issues[0]?.message ?? "Invalid arguments"}`,
        );
      }
      return context.reactToOwnerMessage(
        parsed.data.emoji,
        parsed.data.messageId,
      );
    },
  };
}

export function createBuiltinControlTools(): AgentTool[] {
  return [
    createSpawnSubagentTool(),
    createPresentOptionsTool(),
    createNothingToDoTool(),
    createNothingToDoTool(MUSE_NOTHING_TO_DO_TOOL_NAME),
    createReactToUserMessageTool(),
    createReactToUserMessageTool(MUSE_REACT_TO_USER_MESSAGE_TOOL_NAME),
  ];
}
