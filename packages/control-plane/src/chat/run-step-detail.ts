import type { LlmToolCall } from "../llm/gateway.js";
import { MAX_TOOL_OUTPUT_CHARS, summarizeToolInput } from "../sandbox/tools.js";
import { summarizeRunText } from "./presentation.js";

const MAX_TOOL_RESULT_LENGTH = 20_000;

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
