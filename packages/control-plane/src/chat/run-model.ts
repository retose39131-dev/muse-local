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
import type { LlmToolCall } from "../llm/gateway.js";
import { MAX_TOOL_OUTPUT_CHARS, summarizeToolInput } from "../sandbox/tools.js";
import {
  parsePresentedOptions,
  resolveStepIconKind,
  summarizeRunText,
} from "./presentation.js";
import {
  messages,
  runSteps,
  runSubagents,
  runs,
  threads,
} from "../db/schema.js";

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

const MAX_TOOL_RESULT_LENGTH = 20_000;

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

export interface PersistedModelToolCall {
  name: string;
  argumentsSummary: string;
}

export interface PersistedModelStepDetail {
  reasoning: string | null;
  textPreview: string | null;
  toolCalls: PersistedModelToolCall[];
  hasVisibleContent: boolean;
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

export function normalizeArguments(value: unknown): Record<string, unknown> {
  return value && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {};
}

export function parseToolCalls(raw: string | null): LlmToolCall[] {
  if (!raw) return [];
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    const calls: LlmToolCall[] = [];
    for (const item of parsed) {
      if (!item || typeof item !== "object") continue;
      const record = item as Record<string, unknown>;
      if (typeof record.id !== "string" || typeof record.name !== "string") {
        continue;
      }
      calls.push({
        id: record.id,
        name: record.name,
        arguments: normalizeArguments(record.arguments),
      });
    }
    return calls;
  } catch {
    return [];
  }
}

export function serializeToolResult(value: unknown): string {
  let text: string;
  if (typeof value === "string") {
    text = value;
  } else {
    try {
      text = JSON.stringify(value ?? null);
    } catch {
      text = String(value);
    }
  }
  return text.length > MAX_TOOL_RESULT_LENGTH
    ? `${text.slice(0, MAX_TOOL_RESULT_LENGTH)}…[truncated]`
    : text;
}

export function clampStoredOutput(output: string): string | null {
  if (!output) return null;
  return output.length > MAX_TOOL_OUTPUT_CHARS
    ? `${output.slice(0, MAX_TOOL_OUTPUT_CHARS)}\n…[output truncated for storage]`
    : output;
}

export function toolStepDetail(
  toolName: string,
  params: Record<string, unknown>,
  tool?: {
    describeStep?: (
      params: Record<string, unknown>,
      result?: unknown,
    ) => string;
  },
  result?: unknown,
): string {
  if (tool?.describeStep) {
    try {
      const described = tool.describeStep(params, result);
      if (described.trim().length > 0) return described;
    } catch {
      // Fall back to the generic tool summary when a custom label fails.
    }
  }
  return `${toolName} ${summarizeToolInput(params)}`;
}

export function buildModelStepDetail(
  reasoning: string,
  content: string,
  toolCalls: LlmToolCall[],
): string {
  const trimmedReasoning = reasoning.trim();
  const preview = summarizeRunText(content, 500);
  const detail: PersistedModelStepDetail = {
    reasoning: trimmedReasoning.length > 0 ? trimmedReasoning : null,
    textPreview: preview.length > 0 ? preview : null,
    toolCalls: toolCalls.map((call) => ({
      name: call.name,
      argumentsSummary: summarizeToolInput(call.arguments),
    })),
    hasVisibleContent: content.trim().length > 0,
  };
  return JSON.stringify(detail);
}

export function parseModelStepDetail(
  raw: string | null | undefined,
): PersistedModelStepDetail | null {
  if (!raw) return null;
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
      return null;
    }
    const record = parsed as Record<string, unknown>;
    const reasoning =
      typeof record.reasoning === "string" && record.reasoning.trim().length > 0
        ? record.reasoning
        : null;
    const textPreview =
      typeof record.textPreview === "string" &&
      record.textPreview.trim().length > 0
        ? record.textPreview
        : null;
    const toolCalls: PersistedModelToolCall[] = [];
    if (Array.isArray(record.toolCalls)) {
      for (const item of record.toolCalls) {
        if (!item || typeof item !== "object" || Array.isArray(item)) continue;
        const entry = item as Record<string, unknown>;
        if (typeof entry.name !== "string") continue;
        toolCalls.push({
          name: entry.name,
          argumentsSummary:
            typeof entry.argumentsSummary === "string"
              ? entry.argumentsSummary
              : "",
        });
      }
    }
    return {
      reasoning,
      textPreview,
      toolCalls,
      hasVisibleContent: record.hasVisibleContent === true,
    };
  } catch {
    return null;
  }
}
