import { z } from "zod";
import { MAX_ARTIFACT_TITLE_LENGTH, SPACE_ICON_IDS } from "./artifacts.js";

export const SPACE_RUNTIME_KINDS = ["static", "fullstack"] as const;
export type SpaceRuntimeKind = (typeof SPACE_RUNTIME_KINDS)[number];

export const SPACE_ACTION_CALLERS = [
  "agent",
  "owner",
  "space_ui",
  "routine",
] as const;
export type SpaceActionCaller = (typeof SPACE_ACTION_CALLERS)[number];

export const MAX_SPACE_ACTION_NAME_LENGTH = 80;
export const MAX_SPACE_ACTIONS_PER_SPACE = 32;
export const MAX_SPACE_ACTION_CODE_CHARS = 32_768;
export const MAX_SPACE_SCHEMA_SQL_CHARS = 65_536;
export const MAX_SPACE_ACTION_INPUT_BYTES = 128 * 1024;

export const MAX_CHAT_WIDGET_HTML_BYTES = 512 * 1024;
export const MIN_CHAT_WIDGET_HEIGHT = 120;
export const MAX_CHAT_WIDGET_HEIGHT = 720;
export const DEFAULT_CHAT_WIDGET_HEIGHT = 360;
export const MAX_CHAT_WIDGET_TITLE_LENGTH = 160;
export const MAX_CHAT_WIDGET_CAPTION_LENGTH = 400;

export const SPACE_ACTION_NAME_RE = /^[a-zA-Z][a-zA-Z0-9_-]{0,79}$/;

export const spaceActionDeclarationSchema = z.object({
  name: z
    .string()
    .trim()
    .min(1)
    .max(MAX_SPACE_ACTION_NAME_LENGTH)
    .regex(
      SPACE_ACTION_NAME_RE,
      "Action name must start with a letter and contain only letters, digits, _ or -",
    ),
  description: z.string().trim().min(1).max(400),
  inputSchema: z.record(z.string(), z.unknown()).optional(),
});

export type SpaceActionDeclarationDto = z.infer<
  typeof spaceActionDeclarationSchema
>;

export const spaceActionSourceSchema = spaceActionDeclarationSchema.extend({
  code: z.string().trim().min(1).max(MAX_SPACE_ACTION_CODE_CHARS),
});

export type SpaceActionSourceDto = z.infer<typeof spaceActionSourceSchema>;

export interface SpaceDefinitionDto {
  artifactId: string;
  runtimeKind: SpaceRuntimeKind;
  hasDb: boolean;
  actions: SpaceActionDeclarationDto[];
  updatedAt: string;
}

export interface SpaceActionInvocationDto {
  id: string;
  artifactId: string;
  action: string;
  caller: SpaceActionCaller;
  runId: string | null;
  threadId: string | null;
  input: Record<string, unknown>;
  result: unknown;
  status: "ok" | "error";
  error: string | null;
  durationMs: number;
  createdAt: string;
}

export const spaceActionInvokeRequestSchema = z.object({
  input: z.record(z.string(), z.unknown()).optional(),
  caller: z.enum(["owner", "space_ui"]).optional(),
});

export type SpaceActionInvokeRequest = z.infer<
  typeof spaceActionInvokeRequestSchema
>;

export interface SpaceActionInvokeResponse {
  ok: boolean;
  artifactId: string;
  action: string;
  invocationId: string;
  result: unknown;
  state?: Record<string, unknown>;
  error?: string;
  durationMs: number;
  invokedAt: string;
}

export interface SpaceActionListResponse {
  artifactId: string;
  runtimeKind: SpaceRuntimeKind;
  hasDb: boolean;
  actions: SpaceActionDeclarationDto[];
  invocations: SpaceActionInvocationDto[];
}

export const chatWidgetCreateSchema = z.object({
  title: z.string().trim().min(1).max(MAX_CHAT_WIDGET_TITLE_LENGTH),
  html: z.string().min(1).max(MAX_CHAT_WIDGET_HTML_BYTES),
  height: z
    .number()
    .int()
    .min(MIN_CHAT_WIDGET_HEIGHT)
    .max(MAX_CHAT_WIDGET_HEIGHT)
    .optional(),
  caption: z.string().trim().max(MAX_CHAT_WIDGET_CAPTION_LENGTH).optional(),
});

export type ChatWidgetCreateRequest = z.infer<typeof chatWidgetCreateSchema>;

export interface ChatWidgetDto {
  id: string;
  threadId: string;
  runId: string | null;
  messageId: number | null;
  title: string;
  caption: string | null;
  html: string;
  height: number;
  kind: "html";
  createdAt: string;
}

export interface ChatWidgetListResponse {
  widgets: ChatWidgetDto[];
}

export interface ChatWidgetResponse {
  widget: ChatWidgetDto;
}

export const UI_SIDEBAR_ACTIONS = [
  "list",
  "pin",
  "unpin",
  "reorder",
  "set_icon",
  "rename",
] as const;

export type UiSidebarAction = (typeof UI_SIDEBAR_ACTIONS)[number];

export const uiSidebarParamsSchema = z.object({
  action: z.enum(UI_SIDEBAR_ACTIONS),
  artifactId: z.string().trim().min(1).max(200).optional(),
  id: z.string().trim().min(1).max(200).optional(),
  order: z.array(z.string().trim().min(1).max(200)).max(200).optional(),
  icon: z.enum(SPACE_ICON_IDS).nullable().optional(),
  title: z.string().trim().min(1).max(MAX_ARTIFACT_TITLE_LENGTH).optional(),
});

export type UiSidebarParams = z.infer<typeof uiSidebarParamsSchema>;
