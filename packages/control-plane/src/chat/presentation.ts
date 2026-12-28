import {
  MAX_ACTIVITY_SUMMARY_LENGTH,
  MAX_ACTIVITY_TITLE_LENGTH,
  MODEL_STATUS_PHRASE,
  collapseActivityText,
  stripActivityPolitePrefix,
  toolStatusPhrase,
  truncateActivityText,
} from "@muse/shared";

export {
  cleanGeneratedActivitySummary,
  cleanGeneratedActivityTitle,
  extractPublishedArtifactId,
  parseBrowserSnapshot,
  parseGeneratedActivitySummary,
  parsePresentedOptions,
  resolveStepIconKind,
  serializePresentedOptions,
} from "./presentation-parsing.js";

export const MAX_RUN_SUMMARY_LENGTH = 240;
export const MAX_STATUS_PHRASE_LENGTH = 80;

function containsCjk(value: string): boolean {
  return /[\u3400-\u9fff]/u.test(value);
}

function stripTaskDecoration(value: string): string {
  let current = value
    .replace(/^\s*[-*+>#]+\s*/u, "")
    .replace(/```[a-zA-Z0-9_-]*/g, "")
    .replace(/`([^`]+)`/g, "$1")
    .replace(/\*\*([^*]+)\*\*/g, "$1")
    .replace(/^["“”'‘’「」『』]+|["“”'‘’「」『』]+$/g, "")
    .trim();
  current = current.replace(/[。.!！?？,，;；~～…\s]+$/u, "");
  current = current.replace(/(?:一下|吧|呢|吗|呀|啊|哦|谢谢)$/u, "").trim();
  const clause = current.split(/[，,；;。.!！?？]/u)[0]?.trim();
  if (clause) current = clause;
  return current;
}

/**
 * Derives a concise task title for an Activity row. The Owner's raw message is
 * never copied verbatim as the title: polite wrappers are stripped and terse
 * instructions are framed as a short action task until the AI summary lands.
 */
export function deriveRunTitle(
  input: string,
  options: { preserveExact?: boolean; maxLength?: number } = {},
): string {
  const raw = collapseActivityText(input);
  if (!raw) return "处理任务";
  const routineMatch = /^\[Routine:\s*([^\]]+)\]/i.exec(raw);
  if (routineMatch?.[1]) {
    const routineName = collapseActivityText(routineMatch[1]);
    if (routineName) {
      return truncateActivityText(routineName, options.maxLength ?? 24);
    }
  }
  if (/^\[Heartbeat\]/i.test(raw)) return "Heartbeat";
  if (options.preserveExact) {
    return truncateActivityText(
      raw,
      options.maxLength ?? MAX_ACTIVITY_TITLE_LENGTH,
    );
  }
  const firstLine = raw.split(/\r?\n/)[0] ?? raw;
  const stripped = stripTaskDecoration(stripActivityPolitePrefix(firstLine));
  const fallback = stripped.length > 0 ? stripped : raw;
  const maxLength = options.maxLength ?? MAX_ACTIVITY_TITLE_LENGTH;
  const truncated = truncateActivityText(fallback, maxLength);
  const unchangedFromRaw =
    fallback.toLocaleLowerCase() === firstLine.toLocaleLowerCase();
  const wasTruncated = Array.from(fallback).length > maxLength;
  if (truncated.toLocaleLowerCase() !== raw.toLocaleLowerCase() &&
    truncated.toLocaleLowerCase() !== firstLine.toLocaleLowerCase() &&
    !(unchangedFromRaw && wasTruncated)
  ) {
    return truncated;
  }
  const framed = `处理：${truncated}`;
  return truncateActivityText(framed, maxLength + 4);
}

/** Short task label used inside live sub-agent status phrases. */
export function compactTaskLabel(input: string, maxLength = 16): string {
  const raw = collapseActivityText(input);
  if (!raw) return "执行任务";
  const firstLine = raw.split(/\r?\n/)[0] ?? raw;
  const stripped = stripTaskDecoration(stripActivityPolitePrefix(firstLine));
  return truncateActivityText(stripped || firstLine, maxLength);
}

/**
 * Normalizes an assistant response into a short human-readable activity
 * summary. Short answers are preserved verbatim; long markdown responses are
 * collapsed and truncated.
 */
export function summarizeRunText(
  input: string,
  maxLength = MAX_RUN_SUMMARY_LENGTH,
): string {
  const clean = collapseActivityText(input);
  if (!clean) return "";
  if (clean.length <= maxLength) return clean;
  return `${clean.slice(0, maxLength - 1)}…`;
}

function stripMarkdownForSummary(value: string): string {
  return collapseActivityText(
    value
      .replace(/```[a-zA-Z0-9_-]*\n?/g, "")
      .replace(/`([^`]+)`/g, "$1")
      .replace(/!\[([^\]]*)\]\([^)]*\)/g, "$1")
      .replace(/\[([^\]]+)\]\([^)]*\)/g, "$1")
      .replace(/\*\*([^*]+)\*\*/g, "$1")
      .replace(/__([^_]+)__/g, "$1")
      .replace(/^[#>*\-+\s]+/gm, "")
      .replace(/\s+/g, " "),
  );
}

/**
 * Heuristic one-line outcome summary used immediately on Run completion and
 * whenever the configured summarization LLM route is unavailable. Never
 * repeats the Owner's raw prompt verbatim.
 */
export function deriveActivitySummary(input: {
  assistantContent?: string | null;
  stepDetails?: ReadonlyArray<string | null | undefined>;
  title?: string | null;
  ownerContent?: string | null;
}): string {
  const owner = input.ownerContent
    ? collapseActivityText(input.ownerContent).toLocaleLowerCase()
    : null;
  const details: string[] = [];
  const seen = new Set<string>();
  for (const rawDetail of input.stepDetails ?? []) {
    const detail = collapseActivityText(rawDetail ?? "");
    if (!detail || !containsCjk(detail)) continue;
    if (/^[a-z0-9_]+\s/i.test(detail)) continue;
    const key = detail.toLocaleLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    details.push(detail);
    if (details.length >= 2) break;
  }
  if (details.length > 0) {
    const joined = details.join("；");
    if (!owner || joined.toLocaleLowerCase() !== owner) {
      return truncateActivityText(joined, MAX_ACTIVITY_SUMMARY_LENGTH);
    }
  }
  const content = input.assistantContent
    ? stripMarkdownForSummary(input.assistantContent)
    : "";
  if (content) {
    const firstSentence = content.split(/(?<=[。.!！?？])\s*/u)[0] ?? content;
    const candidate = truncateActivityText(
      firstSentence.trim(),
      MAX_ACTIVITY_SUMMARY_LENGTH,
    );
    if (
      candidate &&
      (!owner || candidate.toLocaleLowerCase() !== owner)
    ) {
      return candidate;
    }
  }
  const title = input.title?.trim();
  const fallback = title ? `已完成：${title}` : "任务已完成";
  return truncateActivityText(fallback, MAX_ACTIVITY_SUMMARY_LENGTH);
}

/** Concise Chinese status phrase for a tool invocation. */
export function deriveToolStatusPhrase(toolName: string): string {
  return toolStatusPhrase(toolName);
}

export function deriveModelStatusPhrase(): string {
  return MODEL_STATUS_PHRASE;
}

export function deriveSubagentStatusPhrase(label: string, task: string): string {
  const phrase = `${label}：${compactTaskLabel(task)}`;
  return truncateActivityText(phrase, MAX_STATUS_PHRASE_LENGTH);
}
