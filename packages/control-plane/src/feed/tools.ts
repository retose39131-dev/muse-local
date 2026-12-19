import { z } from "zod";
import {
  FEED_TOOL_NAMES,
  MAX_FEED_POST_CONTENT_LENGTH,
  MAX_FEED_POST_TITLE_LENGTH,
  feedTagsSchema,
  type FeedPostCreateRequest,
} from "@muse/shared";
import { ToolExecutionError, type AgentTool } from "../agent/tools.js";
import type { SentinelAction } from "../sentinel/policy.js";
import type { FeedService } from "./service.js";
import { summaryFromResult, toolErrorMessage } from "../agent/tool-utils.js";

export { FEED_TOOL_NAMES };

export function createFeedAgentTools(feed: FeedService): AgentTool[] {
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
      url: z.string().trim().max(2_048).nullable().optional(),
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

  return [publishTool, listTool, deleteTool];
}
