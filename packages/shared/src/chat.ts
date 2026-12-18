import { z } from "zod";
import type { ApprovalDto } from "./sentinel.js";
import type { ArtifactDto } from "./artifacts.js";

export const MAIN_THREAD_ID = "main";
export const MAX_MESSAGE_LENGTH = 50_000;
export const MAX_THREAD_TITLE_LENGTH = 120;
export const MAX_ATTACHMENT_BYTES = 10 * 1024 * 1024;
export const MAX_ATTACHMENT_NAME_LENGTH = 255;
export const MAX_ATTACHMENTS_PER_MESSAGE = 20;
export const DEFAULT_SIDE_THREAD_TITLE = "New side chat";

export type ThreadKind = "main" | "side";

export type ChatMessageRole = "owner" | "assistant";
export type ChatMessageStatus = "streaming" | "complete" | "failed";

export const RUN_STATUSES = [
  "queued",
  "running",
  "waiting_approval",
  "waiting_takeover",
  "budget_exceeded",
  "waiting_takeover",
  "paused",
  "completed",
  "failed",
  "cancelled",
] as const;

export type RunStatus = (typeof RUN_STATUSES)[number];

export const ACTIVE_RUN_STATUSES: readonly RunStatus[] = [
  "queued",
  "running",
  "waiting_takeover",
];

export const TERMINAL_RUN_STATUSES: readonly RunStatus[] = [
  "paused",
  "completed",
  "failed",
  "cancelled",
];

export type RunStepKind = "model" | "steering" | "tool";

export type StepIconKind =
  | "model"
  | "search"
  | "browser"
  | "file"
  | "terminal"
  | "connector"
  | "artifact"
  | "options"
  | "steering"
  | "subagent"
  | "approval"
  | "memory"
  | "routine"
  | "tool";

export const presentedOptionSchema = z.object({
  label: z.string().trim().min(1).max(160),
  sendText: z.string().trim().min(1).max(2_000),
  subtitle: z.string().trim().min(1).max(240).optional(),
});

export type PresentedOption = z.infer<typeof presentedOptionSchema>;

/**
 * Quick-reply option persisted with an assistant message by the
 * `present_options` tool. `sendText` is sent verbatim as the Owner's next
 * message when the Owner clicks the option.
 */
export interface PresentedOptionDto {
  label: string;
  sendText: string;
  subtitle?: string;
}

export const presentOptionsParamsSchema = z.object({
  options: z.array(presentedOptionSchema).min(1).max(12),
});

export type PresentOptionsParams = z.infer<typeof presentOptionsParamsSchema>;
export type RunStepStatus =
  | "running"
  | "waiting_approval"
  | "waiting_takeover"
  | "completed"
  | "denied"
  | "failed"
  | "paused"
  | "cancelled";

export const sendMessageRequestSchema = z.object({
  content: z
    .string()
    .trim()
    .min(1, "Message cannot be empty")
    .max(MAX_MESSAGE_LENGTH, "Message is too long"),
  attachmentIds: z
    .array(z.string().trim().min(1).max(120))
    .max(MAX_ATTACHMENTS_PER_MESSAGE)
    .optional(),
});

export type SendMessageRequest = z.infer<typeof sendMessageRequestSchema>;

export const threadCreateRequestSchema = z.object({
  title: z
    .string()
    .trim()
    .min(1, "Thread title cannot be empty")
    .max(MAX_THREAD_TITLE_LENGTH, "Thread title is too long")
    .optional(),
});

export type ThreadCreateRequest = z.infer<typeof threadCreateRequestSchema>;

export const threadUpdateRequestSchema = z
  .object({
    title: z
      .string()
      .trim()
      .min(1, "Thread title cannot be empty")
      .max(MAX_THREAD_TITLE_LENGTH, "Thread title is too long")
      .optional(),
    pinned: z.boolean().optional(),
    archived: z.boolean().optional(),
  })
  .refine(
    (value) =>
      value.title !== undefined ||
      value.pinned !== undefined ||
      value.archived !== undefined,
    { message: "At least one field must be provided" },
  );

export type ThreadUpdateRequest = z.infer<typeof threadUpdateRequestSchema>;

export const threadArchiveFilterSchema = z
  .enum(["active", "archived", "all"])
  .default("active");

export type ThreadArchiveFilter = z.infer<typeof threadArchiveFilterSchema>;

export interface ThreadDto {
  id: string;
  kind: ThreadKind;
  title: string | null;
  pinned: boolean;
  titleManuallySet: boolean;
  archived: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface ThreadListResponse {
  threads: ThreadDto[];
}

export interface ThreadResponse {
  thread: ThreadDto;
}

export interface AttachmentDto {
  id: string;
  threadId: string;
  messageId: number | null;
  name: string;
  workspacePath: string;
  mimeType: string;
  size: number;
  createdAt: string;
}

export interface AttachmentListResponse {
  attachments: AttachmentDto[];
}

export interface AttachmentResponse {
  attachment: AttachmentDto;
}

export interface ChatMessageDto {
  id: number;
  threadId: string;
  role: ChatMessageRole;
  content: string;
  status: ChatMessageStatus;
  runId: string | null;
  inputTokens: number;
  outputTokens: number;
  /** Quick-reply options persisted by the `present_options` tool. */
  options: PresentedOptionDto[];
  attachments?: AttachmentDto[];
  createdAt: string;
  updatedAt: string;
}

export interface RunStepDto {
  id: number;
  runId: string;
  stepIndex: number;
  kind: RunStepKind;
  status: RunStepStatus;
  provider: string | null;
  model: string | null;
  toolName: string | null;
  inputTokens: number | null;
  outputTokens: number | null;
  detail: string | null;
  output: string | null;
  error: string | null;
  durationMs: number | null;
  subagentIndex: number | null;
  subagentLabel: string | null;
  iconKind: StepIconKind;
  startedAt: string;
  completedAt: string | null;
}

export interface RunDto {
  id: string;
  threadId: string;
  title: string;
  summary: string | null;
  status: RunStatus;
  triggerMessageId: number | null;
  routineId: string | null;
  error: string | null;
  inputTokens: number;
  outputTokens: number;
  createdAt: string;
  startedAt: string | null;
  completedAt: string | null;
  steps: RunStepDto[];
}

export interface MainChatStateResponse {
  thread: ThreadDto;
  messages: ChatMessageDto[];
  activeRun: RunDto | null;
  latestRun: RunDto | null;
  approvals: ApprovalDto[];
  artifacts: ArtifactDto[];
}

export interface SendMessageResponse {
  message: ChatMessageDto;
  run: RunDto;
  steering: boolean;
}
