import {
  RUN_KINDS,
  type AttachmentDto,
  type ChatMessageDto,
  type MessageReactionDto,
  type ReplyPreviewDto,
  type RunKind,
  type RunStepDto,
  type RunStepKind,
  type RunStepStatus,
  type StepIconKind,
  type SubagentDto,
  type SubagentStatus,
  type ThreadDto,
} from "@muse/shared";
import {
  parsePresentedOptions,
  resolveStepIconKind,
} from "./presentation.js";
import {
  messages,
  runSteps,
  runSubagents,
  runs,
  threads,
} from "../db/schema.js";

export {
  buildModelStepDetail,
  clampStoredOutput,
  normalizeArguments,
  parseModelStepDetail,
  parseToolCalls,
  serializeToolResult,
  toolStepDetail,
  type PersistedModelStepDetail,
  type PersistedModelToolCall,
} from "./run-step-detail.js";

export type RunTerminalStatus =
  | "completed"
  | "failed"
  | "cancelled"
  | "paused"
  | "budget_exceeded";

export type ThreadRow = typeof threads.$inferSelect;
export type MessageRow = typeof messages.$inferSelect;
export type RunRow = typeof runs.$inferSelect;
export type RunStepRow = typeof runSteps.$inferSelect;
export type SubagentRow = typeof runSubagents.$inferSelect;

export interface InsertRunStepInput {
  runId: string;
  kind: RunStepKind;
  status: RunStepStatus;
  provider: string | null;
  model: string | null;
  toolName?: string | null;
  detail: string | null;
  output?: string | null;
  error?: string | null;
  inputTokens?: number | null;
  outputTokens?: number | null;
  subagentIndex?: number | null;
  subagentLabel?: string | null;
  iconKind?: StepIconKind;
  startedAt: number;
  completedAt?: number | null;
}

export interface UpdateRunStepPatch {
  status?: RunStepStatus;
  detail?: string | null;
  output?: string | null;
  error?: string | null;
  inputTokens?: number | null;
  outputTokens?: number | null;
  completedAt?: number | null;
}

export function resolveRunKind(
  value: string,
  routineId: string | null,
): RunKind {
  if ((RUN_KINDS as readonly string[]).includes(value) && value !== "chat") {
    return value as RunKind;
  }
  if (routineId) return "routine";
  return "chat";
}

export function toThreadDto(row: ThreadRow, unreadCount = 0): ThreadDto {
  return {
    id: row.id,
    kind: row.kind === "side" ? "side" : "main",
    title: row.title,
    pinned: row.pinned,
    titleManuallySet: row.titleManuallySet ?? false,
    archived: row.archived,
    lastReadAt:
      row.lastReadAt !== null ? new Date(row.lastReadAt).toISOString() : null,
    unreadCount,
    createdAt: new Date(row.createdAt).toISOString(),
    updatedAt: new Date(row.updatedAt).toISOString(),
  };
}

export function replySnippet(content: string): string {
  const clean = content.replace(/\s+/g, " ").trim();
  return clean.length > 160 ? `${clean.slice(0, 159)}…` : clean;
}

export function toMessageDto(
  row: MessageRow,
  attachmentList: AttachmentDto[] = [],
  reactions: MessageReactionDto[] = [],
  replyTo: ReplyPreviewDto | null = null,
): ChatMessageDto {
  return {
    id: row.id,
    threadId: row.threadId,
    role: row.role === "assistant" ? "assistant" : "owner",
    content: row.content,
    status:
      row.status === "streaming"
        ? "streaming"
        : row.status === "failed"
          ? "failed"
          : "complete",
    runId: row.runId,
    inputTokens: row.inputTokens,
    outputTokens: row.outputTokens,
    options: parsePresentedOptions(row.options),
    selectedOption: row.selectedOption ?? null,
    selectedOptionAt:
      row.selectedOptionAt !== null && row.selectedOptionAt !== undefined
        ? new Date(row.selectedOptionAt).toISOString()
        : null,
    replyToMessageId: row.replyToMessageId ?? null,
    replyTo,
    reactions,
    attachments: attachmentList,
    createdAt: new Date(row.createdAt).toISOString(),
    updatedAt: new Date(row.updatedAt).toISOString(),
  };
}

export function toStepDto(row: RunStepRow): RunStepDto {
  const kind: RunStepKind =
    row.kind === "steering" ? "steering" : row.kind === "tool" ? "tool" : "model";
  return {
    id: row.id,
    runId: row.runId,
    stepIndex: row.stepIndex,
    kind,
    status: row.status as RunStepStatus,
    provider: row.provider,
    model: row.model,
    toolName: row.toolName,
    inputTokens: row.inputTokens,
    outputTokens: row.outputTokens,
    detail: row.detail,
    output: row.output,
    error: row.error,
    durationMs:
      row.completedAt !== null
        ? Math.max(0, row.completedAt - row.startedAt)
        : null,
    subagentIndex: row.subagentIndex,
    subagentLabel: row.subagentLabel,
    iconKind:
      row.iconKind && row.iconKind !== ""
        ? (row.iconKind as StepIconKind)
        : resolveStepIconKind(kind, row.toolName),
    startedAt: new Date(row.startedAt).toISOString(),
    completedAt:
      row.completedAt !== null ? new Date(row.completedAt).toISOString() : null,
  };
}

export function toSubagentDto(row: SubagentRow): SubagentDto {
  const number = String(row.subagentIndex).padStart(2, "0");
  const statusValues: SubagentStatus[] = [
    "running",
    "completed",
    "failed",
    "cancelled",
  ];
  const status = statusValues.includes(row.status as SubagentStatus)
    ? (row.status as SubagentStatus)
    : "running";
  return {
    index: row.subagentIndex,
    number,
    label: row.label,
    task: row.task,
    status,
    statusPhrase: row.statusPhrase ?? null,
    summary: row.summary,
    inputTokens: row.inputTokens,
    outputTokens: row.outputTokens,
    startedAt: new Date(row.startedAt).toISOString(),
    completedAt:
      row.completedAt !== null
        ? new Date(row.completedAt).toISOString()
        : null,
  };
}

export function createAbortError(): Error {
  const error = new Error("The operation was aborted");
  error.name = "AbortError";
  return error;
}

export function nextWithAbort<T>(
  iterator: AsyncIterator<T>,
  signal: AbortSignal,
): Promise<IteratorResult<T>> {
  if (signal.aborted) return Promise.reject(createAbortError());
  return new Promise<IteratorResult<T>>((resolve, reject) => {
    let settled = false;
    const onAbort = () => {
      if (settled) return;
      settled = true;
      reject(createAbortError());
    };
    signal.addEventListener("abort", onAbort, { once: true });
    iterator.next().then(
      (result) => {
        signal.removeEventListener("abort", onAbort);
        if (settled) return;
        settled = true;
        resolve(result);
      },
      (error) => {
        signal.removeEventListener("abort", onAbort);
        if (settled) return;
        settled = true;
        reject(error);
      },
    );
  });
}
