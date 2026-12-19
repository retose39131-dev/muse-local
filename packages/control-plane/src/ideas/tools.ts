import { z } from "zod";
import {
  IDEA_STATUSES,
  IDEA_TOOL_NAMES,
  MAX_IDEA_CATEGORY_LENGTH,
  MAX_IDEA_DESCRIPTION_LENGTH,
  MAX_IDEA_PROMPT_LENGTH,
  MAX_IDEA_TITLE_LENGTH,
  type IdeaCreateRequest,
  type IdeaStatus,
} from "@muse/shared";
import { ToolExecutionError, type AgentTool } from "../agent/tools.js";
import { summaryFromResult, toolErrorMessage } from "../agent/tool-utils.js";
import type { SentinelAction } from "../sentinel/policy.js";
import type { IdeasService } from "./service.js";

export { IDEA_TOOL_NAMES };

function ideaAction(
  method: string,
  access: "read" | "write",
  params: Record<string, unknown>,
): SentinelAction {
  return { kind: "tool", target: "idea", method, params, access };
}

export function createIdeaAgentTools(ideas: IdeasService): AgentTool[] {
  const listTool: AgentTool = {
    name: IDEA_TOOL_NAMES.list,
    description:
      "List personalized Ideas (active by default) saved for the Owner, including category, title, description, prompt, status and source.",
    paramsSchema: z.object({
      status: z.enum([...IDEA_STATUSES, "all"]).optional(),
    }),
    buildAction(params) {
      return ideaAction("list_ideas", "read", params);
    },
    describeStep(_params, result) {
      if (
        result &&
        typeof result === "object" &&
        Array.isArray((result as Record<string, unknown>).ideas)
      ) {
        return `找到 ${
          ((result as Record<string, unknown>).ideas as unknown[]).length
        } 个点子`;
      }
      return "列出点子";
    },
    async execute(params) {
      const status = params.status as IdeaStatus | "all" | undefined;
      const list = ideas.list(status ? { status } : {});
      return {
        ideas: list,
        count: list.length,
        summary: `找到 ${list.length} 个点子`,
      };
    },
  };

  const createTool: AgentTool = {
    name: IDEA_TOOL_NAMES.create,
    description:
      "Proactively create a personalized Idea for the Owner based on Memory, Goals and conversations.",
    paramsSchema: z.object({
      category: z
        .string()
        .trim()
        .min(1)
        .max(MAX_IDEA_CATEGORY_LENGTH)
        .optional(),
      title: z.string().trim().min(1).max(MAX_IDEA_TITLE_LENGTH),
      description: z
        .string()
        .trim()
        .max(MAX_IDEA_DESCRIPTION_LENGTH)
        .nullable()
        .optional(),
      prompt: z
        .string()
        .trim()
        .max(MAX_IDEA_PROMPT_LENGTH)
        .nullable()
        .optional(),
    }),
    buildAction(params) {
      return ideaAction("create_idea", "write", params);
    },
    describeStep(_params, result) {
      return summaryFromResult(result, "创建点子");
    },
    async execute(params) {
      const title = typeof params.title === "string" ? params.title.trim() : "";
      if (!title) {
        throw new ToolExecutionError("INVALID_ARGUMENTS: title is required");
      }
      try {
        const idea = ideas.create(params as unknown as IdeaCreateRequest, {
          source: "agent",
        });
        return { idea, summary: `已创建点子「${idea.title}」` };
      } catch (error) {
        throw new ToolExecutionError(toolErrorMessage(error));
      }
    },
  };

  const dismissTool: AgentTool = {
    name: IDEA_TOOL_NAMES.dismiss,
    description:
      "Dismiss an Idea the Owner is not interested in so it stays hidden and does not reappear.",
    paramsSchema: z.object({
      ideaId: z.string().trim().min(1).max(200).optional(),
      id: z.string().trim().min(1).max(200).optional(),
    }),
    buildAction(params) {
      return ideaAction("dismiss_idea", "write", params);
    },
    describeStep(_params, result) {
      return summaryFromResult(result, "忽略点子");
    },
    async execute(params) {
      const ideaId =
        typeof params.ideaId === "string"
          ? params.ideaId.trim()
          : typeof params.id === "string"
            ? params.id.trim()
            : "";
      if (!ideaId) {
        throw new ToolExecutionError("INVALID_ARGUMENTS: ideaId is required");
      }
      try {
        const idea = ideas.update(ideaId, { status: "dismissed" });
        return {
          idea,
          dismissed: true,
          summary: `已忽略点子「${idea.title}」`,
        };
      } catch (error) {
        throw new ToolExecutionError(toolErrorMessage(error));
      }
    },
  };

  return [listTool, createTool, dismissTool];
}
