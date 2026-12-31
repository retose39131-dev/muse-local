import type { ApprovalDto } from "./sentinel.js";
import type { ArtifactDto } from "./artifacts.js";
import type { ChatWidgetDto } from "./spaces.js";

export type ThreadKind = "main" | "side";

export type ChatMessageRole = "owner" | "assistant";
export type ChatMessageStatus = "streaming" | "complete" | "failed";

export const RUN_STATUSES = [
  "queued",
  "running",
  "waiting_approval",
  "waiting_takeover",
  "budget_exceeded",
  "paused",
  "completed",
  "failed",
  "cancelled",
] as const;

export type RunStatus = (typeof RUN_STATUSES)[number];

export const RUN_KINDS = [
  "chat",
  "routine",
  "event_hook",
  "heartbeat",
  "subagent",
] as const;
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

export type RunStepStatus =
  | "running"
  | "waiting_approval"
  | "waiting_takeover"
  | "completed"
  | "denied"
  | "failed"
  | "paused"
  | "cancelled";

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
  eventHookId?: string | null;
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
  widgets?: ChatWidgetDto[];
  clearedAfterMessageId?: number | null;
  clearedAt?: string | null;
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

export interface ThreadCommandResponse {
  messages: ChatMessageDto[];
  cleared?: boolean;
  clearedAfterMessageId?: number;
}
