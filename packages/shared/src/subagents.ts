import { z } from "zod";

export const BACKGROUND_SUBAGENT_KINDS = [
  "general",
  "browse",
  "deep_research",
] as const;
export type BackgroundSubagentKind = (typeof BACKGROUND_SUBAGENT_KINDS)[number];

export const BACKGROUND_SUBAGENT_STATUSES = [
  "queued",
  "running",
  "completed",
  "failed",
  "cancelled",
] as const;
export type BackgroundSubagentStatus =
  (typeof BACKGROUND_SUBAGENT_STATUSES)[number];

export const BACKGROUND_SUBAGENT_HANDOFF_MODES = [
  "followup_run",
  "notify",
  "none",
] as const;
export type BackgroundSubagentHandoffMode =
  (typeof BACKGROUND_SUBAGENT_HANDOFF_MODES)[number];

export const MAX_BACKGROUND_SUBAGENT_TASK_CHARS = 16_000;
export const MAX_BACKGROUND_SUBAGENT_LABEL_CHARS = 120;
export const MAX_BACKGROUND_SUBAGENT_TIMEOUT_MS = 30 * 60_000;

export interface BackgroundSubagentDto {
  id: string;
  threadId: string;
  parentRunId: string | null;
  workerRunId: string | null;
  label: string;
  task: string;
  kind: BackgroundSubagentKind;
  status: BackgroundSubagentStatus;
  statusPhrase: string | null;
  summary: string | null;
  result: unknown;
  error: string | null;
  inputTokens: number;
  outputTokens: number;
  handoffMode: BackgroundSubagentHandoffMode;
  handoffRunId: string | null;
  createdAt: string;
  startedAt: string | null;
  completedAt: string | null;
  updatedAt: string;
}

export interface BackgroundSubagentListResponse {
  subagents: BackgroundSubagentDto[];
}

export interface BackgroundSubagentResponse {
  subagent: BackgroundSubagentDto;
}

export const subagentSpawnParamsSchema = z.object({
  task: z.string().trim().min(1).max(MAX_BACKGROUND_SUBAGENT_TASK_CHARS),
  label: z.string().trim().min(1).max(MAX_BACKGROUND_SUBAGENT_LABEL_CHARS).optional(),
  background: z.boolean().optional(),
  kind: z.enum(BACKGROUND_SUBAGENT_KINDS).optional(),
  handoff: z.enum(BACKGROUND_SUBAGENT_HANDOFF_MODES).optional(),
  timeoutMs: z.number().int().min(1).max(MAX_BACKGROUND_SUBAGENT_TIMEOUT_MS).optional(),
});

export const backgroundSubagentSpawnSchema = subagentSpawnParamsSchema;

export type SubagentSpawnParams = z.infer<typeof subagentSpawnParamsSchema>;

export const subagentListQuerySchema = z.object({
  threadId: z.string().trim().min(1).max(200).optional(),
  status: z.enum(BACKGROUND_SUBAGENT_STATUSES).optional(),
  limit: z.coerce.number().int().min(1).max(100).optional(),
});

export type SubagentListQuery = z.infer<typeof subagentListQuerySchema>;

export const browserBrowseParamsSchema = z.object({
  url: z.string().trim().min(1).max(2048),
  goal: z.string().trim().min(1).max(4000),
  maxSteps: z.number().int().min(1).max(12).optional(),
  includeScreenshot: z.boolean().optional(),
  background: z.boolean().optional(),
  label: z.string().trim().min(1).max(MAX_BACKGROUND_SUBAGENT_LABEL_CHARS).optional(),
});

export type BrowserBrowseParams = z.infer<typeof browserBrowseParamsSchema>;

export const browserDeepResearchParamsSchema = z.object({
  topic: z.string().trim().min(1).max(2000),
  queries: z.array(z.string().trim().min(1).max(400)).min(1).max(5).optional(),
  maxSources: z.number().int().min(1).max(8).optional(),
  depth: z.enum(["quick", "standard", "deep"]).optional(),
  background: z.boolean().optional(),
  label: z.string().trim().min(1).max(MAX_BACKGROUND_SUBAGENT_LABEL_CHARS).optional(),
});

export type BrowserDeepResearchParams = z.infer<
  typeof browserDeepResearchParamsSchema
>;
