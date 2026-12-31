import { z } from "zod";
import {
  FEED_TOOL_NAMES,
  MAX_FEED_GUIDANCE_LENGTH,
  MAX_FEED_POST_CONTENT_LENGTH,
  MAX_FEED_POST_TITLE_LENGTH,
  feedPostUrlSchema,
  feedRegenerateRequestSchema,
  feedTagsSchema,
  type FeedPostCreateRequest,
} from "@muse/shared";
import { ToolExecutionError, type AgentTool } from "../agent/tools.js";
import type { SentinelAction } from "../sentinel/policy.js";
import type { FeedRegenerateService } from "./feed-regenerate-service.js";
import type { FeedService } from "./service.js";
import { summaryFromResult, toolErrorMessage } from "../agent/tool-utils.js";

export { FEED_TOOL_NAMES };

export function createFeedAgentTools(
  feed: FeedService,
  regenerateService?: FeedRegenerateService,
): AgentTool[] {
  const publishTool: AgentTool = {
    name: FEED_TOOL_NAMES.publish,
    description:
      "Publish a structured Feed post/briefing to the Owner's persistent Feed (SQLite feed_posts + /api/feed + realtime update). Follow the Owner's Feed guidance.",
    paramsSchema: z.object({
      title: z.string().trim().min(1).max(MAX_FEED_POST_TITLE_LENGTH),
      content: z
        .string()
        .trim()
        .max(MAX_FEED_POST_CONTENT_LENGTH)
        .optional(),
      body: z.string().trim().max(MAX_FEED_POST_CONTENT_LENGTH).optional(),
      text: z.string().trim().max(MAX_FEED_POST_CONTENT_LENGTH).optional(),
      summary: z
        .string()
        .trim()
        .max(MAX_FEED_POST_CONTENT_LENGTH)
        .nullable()
        .optional(),
      url: feedPostUrlSchema,
      source: z.string().trim().max(200).nullable().optional(),
      category: z.string().trim().max(120).nullable().optional(),
      tags: feedTagsSchema,
    }),
    buildAction(params): SentinelAction {
      return {
        kind: "tool",
        target: "feed",
        method: "publish_feed_post",
        params,
        access: "write",
      };
    },
    describeStep(_params, result) {
      return summaryFromResult(result, "发布动态");
    },
    async execute(params, context) {
      const title = typeof params.title === "string" ? params.title.trim() : "";
      if (!title) {
        throw new ToolExecutionError("INVALID_ARGUMENTS: title is required");
      }
      try {
        const post = feed.create({
          ...(params as unknown as FeedPostCreateRequest),
          title,
          threadId: context.threadId,
          runId: context.runId,
        });
        return {
          post,
          feedPost: post,
          id: post.id,
          summary: `已发布动态「${post.title}」`,
        };
      } catch (error) {
        throw new ToolExecutionError(toolErrorMessage(error));
      }
    },
  };

  const listTool: AgentTool = {
    name: FEED_TOOL_NAMES.list,
    description:
      "List the Owner's published Feed posts (newest first), including title, content, source, category, tags, liked state and provenance ids.",
    paramsSchema: z.object({
      limit: z.number().int().min(1).max(200).optional(),
    }),
    buildAction(params): SentinelAction {
      return {
        kind: "tool",
        target: "feed",
        method: "list_feed_posts",
        params,
        access: "read",
      };
    },
    describeStep(_params, result) {
      if (
        result &&
        typeof result === "object" &&
        Array.isArray((result as Record<string, unknown>).posts)
      ) {
        return `找到 ${
          ((result as Record<string, unknown>).posts as unknown[]).length
        } 条动态`;
      }
      return "列出动态";
    },
    async execute(params) {
      const limit =
        typeof params.limit === "number" ? params.limit : undefined;
      const posts = feed.list(limit);
      return {
        posts,
        count: posts.length,
        summary: `找到 ${posts.length} 条动态`,
      };
    },
  };

  const deleteTool: AgentTool = {
    name: FEED_TOOL_NAMES.delete,
    description: "Delete a Feed post permanently by its post id.",
    paramsSchema: z.object({
      postId: z.string().trim().min(1).max(200).optional(),
      id: z.string().trim().min(1).max(200).optional(),
    }),
    buildAction(params): SentinelAction {
      return {
        kind: "tool",
        target: "feed",
        method: "delete_feed_post",
        params,
        access: "write",
      };
    },
    describeStep(_params, result) {
      return summaryFromResult(result, "删除动态");
    },
    async execute(params) {
      const postId =
        typeof params.postId === "string"
          ? params.postId.trim()
          : typeof params.id === "string"
            ? params.id.trim()
            : "";
      if (!postId) {
        throw new ToolExecutionError("INVALID_ARGUMENTS: postId is required");
      }
      try {
        feed.delete(postId);
        return { deleted: true, postId, summary: "已删除动态" };
      } catch (error) {
        throw new ToolExecutionError(toolErrorMessage(error));
      }
    },
  };

  const promptGetTool: AgentTool = {
    name: FEED_TOOL_NAMES.promptGet,
    description:
      "Read the Owner's current Feed generation prompt/guidance and its last updated timestamp.",
    paramsSchema: z.object({}),
    buildAction(params): SentinelAction {
      return {
        kind: "tool",
        target: "feed",
        method: FEED_TOOL_NAMES.promptGet,
        params,
        access: "read",
      };
    },
    describeStep(_params, result) {
      return summaryFromResult(result, "读取动态指引");
    },
    async execute() {
      const settings = feed.getSettings();
      return {
        guidance: settings.guidance,
        updatedAt: settings.updatedAt,
        summary: "已读取动态生成指引",
      };
    },
  };

  const promptUpdateParamsSchema = z.object({
    guidance: z.string().trim().max(MAX_FEED_GUIDANCE_LENGTH).optional(),
    prompt: z.string().trim().max(MAX_FEED_GUIDANCE_LENGTH).optional(),
  });

  const promptUpdateTool: AgentTool = {
    name: FEED_TOOL_NAMES.promptUpdate,
    description:
      "Update the Owner's persistent Feed generation prompt/guidance used for future Feed briefings and regenerations.",
    paramsSchema: promptUpdateParamsSchema,
    buildAction(params): SentinelAction {
      return {
        kind: "tool",
        target: "feed",
        method: FEED_TOOL_NAMES.promptUpdate,
        params,
        access: "write",
      };
    },
    describeStep(_params, result) {
      return summaryFromResult(result, "更新动态指引");
    },
    async execute(params) {
      const parsed = promptUpdateParamsSchema.safeParse(params);
      if (!parsed.success) {
        throw new ToolExecutionError(
          `INVALID_ARGUMENTS: ${parsed.error.issues[0]?.message ?? "invalid guidance"}`,
        );
      }
      const nextGuidance = parsed.data.guidance ?? parsed.data.prompt;
      if (nextGuidance === undefined) {
        throw new ToolExecutionError("INVALID_ARGUMENTS: guidance is required");
      }
      try {
        const settings = feed.updateSettings({ guidance: nextGuidance });
        return {
          settings,
          guidance: settings.guidance,
          summary: "已更新动态生成指引",
        };
      } catch (error) {
        throw new ToolExecutionError(toolErrorMessage(error));
      }
    },
  };

  const tools: AgentTool[] = [
    publishTool,
    listTool,
    deleteTool,
    promptGetTool,
    promptUpdateTool,
  ];

  if (regenerateService) {
    const regenerateTool: AgentTool = {
      name: FEED_TOOL_NAMES.regenerate,
      description:
        "Generate and publish fresh grounded Feed posts using the Owner's Feed guidance, Memory, and active Goals.",
      paramsSchema: feedRegenerateRequestSchema,
      buildAction(params): SentinelAction {
        return {
          kind: "tool",
          target: "feed",
          method: FEED_TOOL_NAMES.regenerate,
          params,
          access: "write",
        };
      },
      describeStep(_params, result) {
        return summaryFromResult(result, "重新生成动态");
      },
      async execute(params, context) {
        const parsed = feedRegenerateRequestSchema.safeParse(params);
        if (!parsed.success) {
          throw new ToolExecutionError(
            `INVALID_ARGUMENTS: ${parsed.error.issues[0]?.message ?? "invalid regenerate parameters"}`,
          );
        }
        try {
          const result = await regenerateService.regenerate({
            count: parsed.data.count,
            topic: parsed.data.topic,
            threadId: context.threadId,
            runId: context.runId,
            signal: context.signal,
          });
          return {
            ...result,
            summary: `已生成 ${result.generated} 条动态`,
          };
        } catch (error) {
          throw new ToolExecutionError(toolErrorMessage(error));
        }
      },
    };
    tools.push(regenerateTool);
  }

  return tools;
}
