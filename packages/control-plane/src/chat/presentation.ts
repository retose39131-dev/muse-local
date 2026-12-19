import { MODEL_STATUS_PHRASE, toolStatusPhrase } from "@muse/shared";
import type {
  BrowserSnapshotDto,
  PresentedOptionDto,
  RunStepKind,
  StepIconKind,
} from "@muse/shared";

export const MAX_RUN_SUMMARY_LENGTH = 240;
export const MAX_ACTIVITY_TITLE_LENGTH = 20;
export const MAX_ACTIVITY_SUMMARY_LENGTH = 160;
export const MAX_STATUS_PHRASE_LENGTH = 80;

function collapseWhitespace(value: string): string {
  return value.replace(/\s+/g, " ").trim();
}

export function truncateChars(value: string, maxLength: number): string {
  const chars = Array.from(value);
  if (chars.length <= maxLength) return value;
  return `${chars.slice(0, Math.max(1, maxLength - 1)).join("")}…`;
}

function containsCjk(value: string): boolean {
  return /[\u3400-\u9fff]/u.test(value);
}

const POLITE_PREFIX =
  /^(?:请(?:你)?(?:帮我)?|帮我|帮忙|麻烦(?:你)?|能不能|可以(?:帮我)?|我想(?:要)?|我要|我需要|给我|替我|please\b|can you\b|could you\b|help me\b|i want to\b|i need to\b)\s*[，,：:]?\s*/i;

function stripPolitePrefix(value: string): string {
  let current = value.trim();
  for (let index = 0; index < 3; index += 1) {
    const next = current.replace(POLITE_PREFIX, "").trim();
    if (next === current) break;
    current = next;
  }
  return current;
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
  const raw = collapseWhitespace(input);
  if (!raw) return "处理任务";
  const routineMatch = /^\[Routine:\s*([^\]]+)\]/i.exec(raw);
  if (routineMatch?.[1]) {
    const routineName = collapseWhitespace(routineMatch[1]);
    if (routineName) {
      return truncateChars(routineName, options.maxLength ?? 24);
    }
  }
  if (/^\[Heartbeat\]/i.test(raw)) return "Heartbeat";
  if (options.preserveExact) {
    return truncateChars(
      raw,
      options.maxLength ?? MAX_ACTIVITY_TITLE_LENGTH,
    );
  }
  const firstLine = raw.split(/\r?\n/)[0] ?? raw;
  const stripped = stripTaskDecoration(stripPolitePrefix(firstLine));
  const fallback = stripped.length > 0 ? stripped : raw;
  const maxLength = options.maxLength ?? MAX_ACTIVITY_TITLE_LENGTH;
  const truncated = truncateChars(fallback, maxLength);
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
  return truncateChars(framed, maxLength + 4);
}

/** Short task label used inside live sub-agent status phrases. */
export function compactTaskLabel(input: string, maxLength = 16): string {
  const raw = collapseWhitespace(input);
  if (!raw) return "执行任务";
  const firstLine = raw.split(/\r?\n/)[0] ?? raw;
  const stripped = stripTaskDecoration(stripPolitePrefix(firstLine));
  return truncateChars(stripped || firstLine, maxLength);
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
  const clean = collapseWhitespace(input);
  if (!clean) return "";
  if (clean.length <= maxLength) return clean;
  return `${clean.slice(0, maxLength - 1)}…`;
}

function stripMarkdownForSummary(value: string): string {
  return collapseWhitespace(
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
    ? collapseWhitespace(input.ownerContent).toLocaleLowerCase()
    : null;
  const details: string[] = [];
  const seen = new Set<string>();
  for (const rawDetail of input.stepDetails ?? []) {
    const detail = collapseWhitespace(rawDetail ?? "");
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
      return truncateChars(joined, MAX_ACTIVITY_SUMMARY_LENGTH);
    }
  }
  const content = input.assistantContent
    ? stripMarkdownForSummary(input.assistantContent)
    : "";
  if (content) {
    const firstSentence = content.split(/(?<=[。.!！?？])\s*/u)[0] ?? content;
    const candidate = truncateChars(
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
  return truncateChars(fallback, MAX_ACTIVITY_SUMMARY_LENGTH);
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
  return truncateChars(phrase, MAX_STATUS_PHRASE_LENGTH);
}

export function resolveStepIconKind(
  kind: RunStepKind,
  toolName: string | null | undefined,
): StepIconKind {
  if (kind === "steering") return "steering";
  if (kind === "model") return "model";
  const name = (toolName ?? "").toLowerCase();
  if (!name) return "tool";
  if (name === "spawn_subagent") return "subagent";
  if (name === "present_options") return "options";
  if (
    name === "publish_artifact" ||
    name === "list_artifacts" ||
    name === "read_artifact" ||
    name === "delete_artifact" ||
    name === "create_space" ||
    name === "create_document" ||
    name === "update_artifact"
  ) {
    return "artifact";
  }
  if (name.startsWith("browser_")) return "browser";
  if (name === "sandbox_run_command") return "terminal";
  if (
    name === "sandbox_read_file" ||
    name === "sandbox_write_file" ||
    name === "sandbox_list_dir" ||
    name === "list_system_files" ||
    name === "read_system_file" ||
    name === "update_system_file"
  ) {
    return "file";
  }
  if (name.includes("memory")) return "memory";
  if (name.includes("routine")) return "routine";
  if (
    name.startsWith("gmail_") ||
    name.startsWith("calendar_") ||
    name.startsWith("google_") ||
    name.startsWith("mcp_") ||
    name.startsWith("mcporter_")
  ) {
    return "connector";
  }
  if (name === "web_fetch") return "search";
  if (name.includes("search")) return "search";
  return "tool";
}

export function parsePresentedOptions(
  raw: string | null | undefined,
): PresentedOptionDto[] {
  if (!raw) return [];
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    const options: PresentedOptionDto[] = [];
    for (const item of parsed) {
      if (!item || typeof item !== "object" || Array.isArray(item)) continue;
      const record = item as Record<string, unknown>;
      if (
        typeof record.label !== "string" ||
        typeof record.sendText !== "string"
      ) {
        continue;
      }
      const label = record.label.trim();
      const sendText = record.sendText.trim();
      if (!label || !sendText) continue;
      const option: PresentedOptionDto = { label, sendText };
      if (typeof record.subtitle === "string" && record.subtitle.trim()) {
        option.subtitle = record.subtitle.trim();
      }
      options.push(option);
    }
    return options;
  } catch {
    return [];
  }
}

export function serializePresentedOptions(
  options: readonly PresentedOptionDto[],
): string {
  return JSON.stringify(
    options.map((option) => {
      const normalized: PresentedOptionDto = {
        label: option.label.trim(),
        sendText: option.sendText.trim(),
      };
      if (option.subtitle?.trim()) normalized.subtitle = option.subtitle.trim();
      return normalized;
    }),
  );
}

export function parseBrowserSnapshot(
  output: string | null | undefined,
): BrowserSnapshotDto | null {
  if (!output) return null;
  try {
    const parsed: unknown = JSON.parse(output);
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
      return null;
    }
    const record = parsed as Record<string, unknown>;
    if (typeof record.url !== "string") return null;
    if (typeof record.title !== "string") return null;
    return {
      url: record.url,
      title: record.title,
      text: typeof record.text === "string" ? record.text : null,
    };
  } catch {
    return null;
  }
}

export function extractPublishedArtifactId(
  output: string | null | undefined,
): string | null {
  if (!output) return null;
  try {
    const parsed: unknown = JSON.parse(output);
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
      return null;
    }
    const record = parsed as Record<string, unknown>;
    if (typeof record.id === "string" && record.id.length > 0) {
      return record.id;
    }
  } catch {
    // Non-JSON output cannot reference an Artifact directly.
  }
  return null;
}
