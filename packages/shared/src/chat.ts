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

export const RUN_KINDS = ["chat", "routine", "heartbeat"] as const;
export type RunKind = (typeof RUN_KINDS)[number];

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
  replyToMessageId: z.number().int().positive().nullable().optional(),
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

export const messageOptionSelectionRequestSchema = z.object({
  option: z.string().trim().min(1).max(2_000),
});

export type MessageOptionSelectionRequest = z.infer<
  typeof messageOptionSelectionRequestSchema
>;

export const messageReactionRequestSchema = z.object({
  emoji: z.string().trim().min(1).max(32),
});

export type MessageReactionRequest = z.infer<
  typeof messageReactionRequestSchema
>;

export interface MessageReactionDto {
  emoji: string;
  createdAt: string;
}

export interface ReplyPreviewDto {
  id: number;
  role: ChatMessageRole;
  content: string;
}

export interface ThreadDto {
  id: string;
  kind: ThreadKind;
  title: string | null;
  pinned: boolean;
  titleManuallySet: boolean;
  archived: boolean;
  lastReadAt: string | null;
  unreadCount: number;
  createdAt: string;
  updatedAt: string;
  /** Optional latest message preview shown in Recent Chats search results. */
  preview?: string | null;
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
  /** Selected option (sendText) once the Owner answered this option group. */
  selectedOption: string | null;
  selectedOptionAt: string | null;
  replyToMessageId: number | null;
  replyTo: ReplyPreviewDto | null;
  reactions: MessageReactionDto[];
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
  activitySummary: string | null;
  statusPhrase: string | null;
  summary: string | null;
  status: RunStatus;
  triggerMessageId: number | null;
  routineId: string | null;
  runKind: RunKind;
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

export interface SelectMessageOptionResponse {
  message: ChatMessageDto;
  /** True when this request recorded the selection (and the option should be sent). */
  selected: boolean;
}

export interface MessageResponse {
  message: ChatMessageDto;
}

export interface MessageReactionResponse {
  message: ChatMessageDto;
}

export const THREAD_SESSION_COMMANDS = [
  "/status",
  "/compact",
  "/clear",
] as const;

export type ThreadSessionCommand = (typeof THREAD_SESSION_COMMANDS)[number];

export const threadCommandRequestSchema = z.object({
  command: z.preprocess(
    (value) => {
      if (typeof value !== "string") return value;
      const trimmed = value.trim();
      if (!trimmed) return trimmed;
      return trimmed.startsWith("/") ? trimmed : `/${trimmed}`;
    },
    z.enum(THREAD_SESSION_COMMANDS),
  ),
  usageDisplay: z.boolean().optional(),
});

export type ThreadCommandRequest = z.infer<typeof threadCommandRequestSchema>;

export interface ThreadCommandResponse {
  messages: ChatMessageDto[];
}
