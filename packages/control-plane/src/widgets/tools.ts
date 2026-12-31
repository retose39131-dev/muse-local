import { z } from "zod";
import { chatWidgetCreateSchema } from "@muse/shared";
import { ToolExecutionError, type AgentTool } from "../agent/tools.js";
import { pickString, toolErrorMessage } from "../agent/tool-utils.js";
import { artifactAction } from "../artifacts/artifact-workspace-publish.js";
import type { ChatWidgetService } from "./service.js";

export const WIDGET_TOOL_NAMES = {
  createHtml: "widget_create_html_widget",
  createHtmlAlias: "create_html_widget",
  delete: "widget_delete",
} as const;

const widgetDeleteParamsSchema = z.object({
  widgetId: z.string().trim().min(1).max(200).optional(),
  id: z.string().trim().min(1).max(200).optional(),
});

function createHtmlWidgetTool(
  widgets: ChatWidgetService,
  name: string,
  alias = false,
): AgentTool {
  return {
    name,
    description: `${alias ? "Alias for widget_create_html_widget. " : ""}Render a lightweight standalone inline HTML widget directly inside the current Thread (charts, tables, interactive calculators, KPI cards) without publishing a full Space in the Library. HTML must be self-contained and at most 512 KB.`,
    paramsSchema: chatWidgetCreateSchema,
    buildAction(params) {
      return artifactAction(WIDGET_TOOL_NAMES.createHtml, "write", params);
    },
    describeStep(params, result) {
      const resultTitle =
        result && typeof result === "object" && !Array.isArray(result)
          ? (result as { title?: unknown }).title
          : undefined;
      const title =
        typeof resultTitle === "string" && resultTitle.trim()
          ? resultTitle.trim()
          : typeof params.title === "string"
            ? params.title.trim()
            : "";
      return title ? `创建行内组件「${title}」` : "创建行内组件";
    },
    async execute(params, context) {
      const title = typeof params.title === "string" ? params.title : "";
      const html = typeof params.html === "string" ? params.html : "";
      const height =
        typeof params.height === "number" ? params.height : undefined;
      const caption =
        typeof params.caption === "string" ? params.caption : undefined;
      try {
        const widget = widgets.create({
          threadId: context.threadId,
          runId: context.runId,
          title,
          html,
          ...(height !== undefined ? { height } : {}),
          ...(caption !== undefined ? { caption } : {}),
        });
        return {
          widget,
          id: widget.id,
          title: widget.title,
          height: widget.height,
          summary: `已创建行内组件「${widget.title}」`,
        };
      } catch (error) {
        throw new ToolExecutionError(
          toolErrorMessage(error, { includeCode: true }),
        );
      }
    },
  };
}

function createDeleteWidgetTool(widgets: ChatWidgetService): AgentTool {
  return {
    name: WIDGET_TOOL_NAMES.delete,
    description: "Permanently delete an inline HTML Chat Widget by its ID.",
    paramsSchema: widgetDeleteParamsSchema,
    buildAction(params) {
      return artifactAction(WIDGET_TOOL_NAMES.delete, "write", params);
    },
    describeStep(_params, result) {
      const title =
        result && typeof result === "object" && !Array.isArray(result)
          ? (result as { title?: unknown }).title
          : undefined;
      return typeof title === "string" && title.trim()
        ? `已删除行内组件「${title.trim()}」`
        : "删除行内组件";
    },
    async execute(params) {
      const widgetId = pickString(params, ["widgetId", "id"]);
      if (!widgetId) {
        throw new ToolExecutionError("INVALID_ARGUMENTS: widgetId is required");
      }
      try {
        const existing = widgets.get(widgetId);
        widgets.delete(widgetId);
        return {
          deleted: true,
          widgetId,
          id: widgetId,
          title: existing.title,
          summary: `已删除行内组件「${existing.title}」`,
        };
      } catch (error) {
        throw new ToolExecutionError(
          toolErrorMessage(error, { includeCode: true }),
        );
      }
    },
  };
}

export function createWidgetAgentTools(
  widgets: ChatWidgetService,
): AgentTool[] {
  return [
    createHtmlWidgetTool(widgets, WIDGET_TOOL_NAMES.createHtml),
    createHtmlWidgetTool(widgets, WIDGET_TOOL_NAMES.createHtmlAlias, true),
    createDeleteWidgetTool(widgets),
  ];
}
