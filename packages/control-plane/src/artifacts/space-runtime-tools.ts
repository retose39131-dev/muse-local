import { z } from "zod";
import {
  MAX_ARTIFACT_FILE_NAME_LENGTH,
  MAX_ARTIFACT_TITLE_LENGTH,
  MAX_SPACE_ACTIONS_PER_SPACE,
  MAX_SPACE_ACTION_NAME_LENGTH,
  MAX_SPACE_SCHEMA_SQL_CHARS,
  SPACE_ACTION_NAME_RE,
  SPACE_ICON_IDS,
  spaceActionSourceSchema,
  type ArtifactDto,
  type SpaceActionCaller,
  type SpaceActionListResponse,
} from "@muse/shared";
import { ToolExecutionError, type AgentTool } from "../agent/tools.js";
import { pickString, toolErrorMessage } from "../agent/tool-utils.js";
import {
  artifactAction,
  pickFileNameParam,
} from "./artifact-workspace-publish.js";
import type { SpaceRuntimeService } from "./space-runtime.js";

export const SPACE_RUNTIME_TOOL_NAMES = {
  createFullstack: "create_fullstack_space",
  createFullstackAlias: "artifact_create_web_fullstack",
  invokeAction: "invoke_space_action",
  invokeActionAlias: "artifact_invoke_action",
  listActions: "list_space_actions",
  listActionsAlias: "artifact_list_actions",
} as const;

const createFullstackSpaceParamsSchema = z.object({
  title: z.string().trim().min(1).max(MAX_ARTIFACT_TITLE_LENGTH),
  html: z.string().min(1).max(2_000_000),
  actions: z
    .array(spaceActionSourceSchema)
    .min(1)
    .max(MAX_SPACE_ACTIONS_PER_SPACE),
  schemaSql: z.string().max(MAX_SPACE_SCHEMA_SQL_CHARS).optional(),
  initialState: z.record(z.string(), z.unknown()).optional(),
  fileName: z.string().trim().max(MAX_ARTIFACT_FILE_NAME_LENGTH).optional(),
  filename: z.string().trim().max(MAX_ARTIFACT_FILE_NAME_LENGTH).optional(),
  icon: z.enum(SPACE_ICON_IDS).optional(),
  pinned: z.boolean().optional(),
});

const invokeSpaceActionParamsSchema = z.object({
  artifactId: z.string().trim().min(1).max(200).optional(),
  id: z.string().trim().min(1).max(200).optional(),
  action: z
    .string()
    .trim()
    .min(1)
    .max(MAX_SPACE_ACTION_NAME_LENGTH)
    .regex(
      SPACE_ACTION_NAME_RE,
      "Action name must start with a letter and contain only letters, digits, _ or -",
    ),
  input: z.record(z.string(), z.unknown()).optional(),
});

const listSpaceActionsParamsSchema = z.object({
  artifactId: z.string().trim().min(1).max(200).optional(),
  id: z.string().trim().min(1).max(200).optional(),
  limit: z.number().int().min(1).max(100).optional(),
});

function buildCreateFullstackSpaceTool(
  runtime: SpaceRuntimeService,
  name: string,
  alias: boolean,
): AgentTool {
  return {
    name,
    description: `${alias ? `Alias for ${SPACE_RUNTIME_TOOL_NAMES.createFullstack}. ` : ""}Create a fullstack interactive Space (HTML Artifact backed by an isolated per-Space SQLite app.db, structured state, and sandboxed custom actions). Actions receive (ctx, input) with ctx.db.{query,get,run,exec}, ctx.state.{get,set,patch}, ctx.emit, ctx.artifact, ctx.tool, and ctx.inference.`,
    paramsSchema: createFullstackSpaceParamsSchema,
    buildAction(params) {
      return artifactAction(name, "write", params);
    },
    describeStep(params, result) {
      const titleFromResult =
        result && typeof result === "object"
          ? ((result as { artifact?: Partial<ArtifactDto> }).artifact?.title ??
            (result as { title?: string }).title)
          : undefined;
      if (typeof titleFromResult === "string" && titleFromResult.trim()) {
        return `已创建全栈空间「${titleFromResult.trim()}」`;
      }
      const title = typeof params.title === "string" ? params.title.trim() : "";
      return title ? `创建全栈空间「${title}」` : "创建全栈空间";
    },
    async execute(params, context) {
      const parsed = createFullstackSpaceParamsSchema.safeParse(params);
      if (!parsed.success) {
        const issue = parsed.error.issues[0];
        throw new ToolExecutionError(
          `INVALID_ARGUMENTS: ${issue?.path.join(".") || "params"} ${issue?.message ?? "Invalid fullstack Space arguments"}`.trim(),
        );
      }
      try {
        const created = await runtime.createFullstackSpace({
          title: parsed.data.title,
          html: parsed.data.html,
          actions: parsed.data.actions,
          ...(parsed.data.schemaSql !== undefined
            ? { schemaSql: parsed.data.schemaSql }
            : {}),
          ...(parsed.data.initialState !== undefined
            ? { initialState: parsed.data.initialState }
            : {}),
          ...(pickFileNameParam(params)
            ? { fileName: pickFileNameParam(params)! }
            : {}),
          ...(parsed.data.icon !== undefined ? { icon: parsed.data.icon } : {}),
          ...(parsed.data.pinned !== undefined
            ? { pinned: parsed.data.pinned }
            : {}),
          threadId: context.threadId,
          runId: context.runId,
          signal: context.signal,
        });
        return {
          artifact: created.artifact,
          definition: created.definition,
          id: created.artifact.id,
          artifactId: created.artifact.id,
          title: created.artifact.title,
          runtimeKind: created.definition.runtimeKind,
          hasDb: created.definition.hasDb,
          actions: created.definition.actions,
          summary: `已创建全栈空间「${created.artifact.title}」（${created.definition.actions.length} 个动作）`,
        };
      } catch (error) {
        throw new ToolExecutionError(
          toolErrorMessage(error, { includeCode: true }),
        );
      }
    },
  };
}

function buildInvokeSpaceActionTool(
  runtime: SpaceRuntimeService,
  name: string,
  alias: boolean,
  resolveCaller?: (runId: string) => SpaceActionCaller,
): AgentTool {
  return {
    name,
    description: `${alias ? `Alias for ${SPACE_RUNTIME_TOOL_NAMES.invokeAction}. ` : ""}Invoke a declared custom action (or built-in get_state / set_state / patch_state fallback) on an interactive Space Artifact and broadcast live updates to open views.`,
    paramsSchema: invokeSpaceActionParamsSchema,
    buildAction(params) {
      return artifactAction(name, "write", params);
    },
    describeStep(params) {
      const action =
        typeof params.action === "string" ? params.action.trim() : "";
      return action ? `调用空间动作「${action}」` : "调用空间动作";
    },
    async execute(params, context) {
      const parsed = invokeSpaceActionParamsSchema.safeParse(params);
      if (!parsed.success) {
        const issue = parsed.error.issues[0];
        throw new ToolExecutionError(
          `INVALID_ARGUMENTS: ${issue?.path.join(".") || "params"} ${issue?.message ?? "Invalid action invocation arguments"}`.trim(),
        );
      }
      const artifactId = pickString(params, ["artifactId", "id"]);
      if (!artifactId) {
        throw new ToolExecutionError(
          "INVALID_ARGUMENTS: artifactId is required",
        );
      }
      try {
        const caller = resolveCaller
          ? resolveCaller(context.runId)
          : runtime.resolveCallerForRun(context.runId);
        return await runtime.invokeAction({
          artifactId,
          action: parsed.data.action,
          ...(parsed.data.input !== undefined
            ? { input: parsed.data.input }
            : {}),
          caller,
          runId: context.runId,
          threadId: context.threadId,
          signal: context.signal,
        });
      } catch (error) {
        throw new ToolExecutionError(
          toolErrorMessage(error, { includeCode: true }),
        );
      }
    },
  };
}

function buildListSpaceActionsTool(
  runtime: SpaceRuntimeService,
  name: string,
  alias: boolean,
): AgentTool {
  return {
    name,
    description: `${alias ? `Alias for ${SPACE_RUNTIME_TOOL_NAMES.listActions}. ` : ""}List a Space's declared actions (without source code) and recent action invocation ledger entries.`,
    paramsSchema: listSpaceActionsParamsSchema,
    buildAction(params) {
      return artifactAction(name, "read", params);
    },
    describeStep(_params, result) {
      const list = result as Partial<SpaceActionListResponse> | undefined;
      if (list && Array.isArray(list.actions)) {
        return `查看空间动作（${list.actions.length} 个动作）`;
      }
      return "查看空间动作";
    },
    async execute(params) {
      const parsed = listSpaceActionsParamsSchema.safeParse(params);
      if (!parsed.success) {
        const issue = parsed.error.issues[0];
        throw new ToolExecutionError(
          `INVALID_ARGUMENTS: ${issue?.path.join(".") || "params"} ${issue?.message ?? "Invalid list actions arguments"}`.trim(),
        );
      }
      const artifactId = pickString(params, ["artifactId", "id"]);
      if (!artifactId) {
        throw new ToolExecutionError(
          "INVALID_ARGUMENTS: artifactId is required",
        );
      }
      try {
        return runtime.listActions(artifactId, {
          ...(parsed.data.limit !== undefined
            ? { limit: parsed.data.limit }
            : {}),
        });
      } catch (error) {
        throw new ToolExecutionError(
          toolErrorMessage(error, { includeCode: true }),
        );
      }
    },
  };
}

export interface SpaceRuntimeToolsOptions {
  resolveCaller?: (runId: string) => SpaceActionCaller;
}

export function createSpaceRuntimeTools(
  runtime: SpaceRuntimeService,
  options: SpaceRuntimeToolsOptions = {},
): AgentTool[] {
  return [
    buildCreateFullstackSpaceTool(
      runtime,
      SPACE_RUNTIME_TOOL_NAMES.createFullstack,
      false,
    ),
    buildCreateFullstackSpaceTool(
      runtime,
      SPACE_RUNTIME_TOOL_NAMES.createFullstackAlias,
      true,
    ),
    buildInvokeSpaceActionTool(
      runtime,
      SPACE_RUNTIME_TOOL_NAMES.invokeAction,
      false,
      options.resolveCaller,
    ),
    buildInvokeSpaceActionTool(
      runtime,
      SPACE_RUNTIME_TOOL_NAMES.invokeActionAlias,
      true,
      options.resolveCaller,
    ),
    buildListSpaceActionsTool(
      runtime,
      SPACE_RUNTIME_TOOL_NAMES.listActions,
      false,
    ),
    buildListSpaceActionsTool(
      runtime,
      SPACE_RUNTIME_TOOL_NAMES.listActionsAlias,
      true,
    ),
  ];
}
