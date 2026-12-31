import {
  MAX_ACTIVITY_SUMMARY_LENGTH,
  MAX_ACTIVITY_TITLE_LENGTH,
  truncateActivityText,
} from "@muse/shared";
import type {
  BrowserSnapshotDto,
  PresentedOptionDto,
  RunStepKind,
  StepIconKind,
} from "@muse/shared";

function normalizeComparable(value: string): string {
  return value.replace(/\s+/g, " ").trim().toLocaleLowerCase();
}

export function cleanGeneratedActivityTitle(
  raw: string,
  ownerContent: string,
): string | null {
  let text = raw.trim();
  if (!text) return null;
  text = text
    .replace(/^(?:标题|title)\s*[:：]\s*/i, "")
    .replace(/^["'“”‘’`《》「」『』]+|["'“”‘’`《》「」『』]+$/g, "")
    .replace(/^[-*#>\d.\s]+/, "")
    .replace(/\*\*([^*]+)\*\*/g, "$1")
    .replace(/\s+/g, " ")
    .trim();
  text = text.replace(/[。.!！?？,，;；:：]+$/g, "").trim();
  if (!text) return null;
  if (!/[\u4e00-\u9fff]/.test(text)) return null;
  if (
    ownerContent.trim().length > 0 &&
    normalizeComparable(text) === normalizeComparable(ownerContent)
  ) {
    return null;
  }
  return truncateActivityText(text, MAX_ACTIVITY_TITLE_LENGTH);
}

export function cleanGeneratedActivitySummary(
  raw: string,
  ownerContent: string,
): string | null {
  let text = raw.trim();
  if (!text) return null;
  text = text
    .replace(/^(?:摘要|summary|活动摘要|结果摘要)\s*[:：]\s*/i, "")
    .replace(/```[a-zA-Z0-9_-]*/g, "")
    .replace(/\*\*([^*]+)\*\*/g, "$1")
    .replace(/`([^`]+)`/g, "$1")
    .replace(/\s+/g, " ")
    .trim();
  text = text.replace(/^["'“”‘’`「」『』]+|["'“”‘’`「」『』]+$/g, "").trim();
  text = text.replace(/^[-*+#>\s]+/, "").trim();
  if (!text) return null;
  if (!/[\u4e00-\u9fff]/.test(text)) return null;
  if (
    ownerContent.trim().length > 0 &&
    normalizeComparable(text) === normalizeComparable(ownerContent)
  ) {
    return null;
  }
  return truncateActivityText(text, MAX_ACTIVITY_SUMMARY_LENGTH);
}

export function parseGeneratedActivitySummary(
  raw: string,
  options: { ownerContent: string; fallbackTitle: string },
): { title: string | null; summary: string | null } | null {
  let text = raw.trim();
  if (!text) return null;
  const fenced = text.match(/```(?:json|\w+)?\s*([\s\S]*?)```/i);
  if (fenced?.[1]) text = fenced[1].trim();
  let titleRaw: string | null = null;
  let summaryRaw: string | null = null;
  const start = text.indexOf("{");
  const end = text.lastIndexOf("}");
  if (start >= 0 && end > start) {
    try {
      const parsed = JSON.parse(text.slice(start, end + 1)) as Record<
        string,
        unknown
      >;
      if (typeof parsed.title === "string") titleRaw = parsed.title;
      else if (typeof parsed.activityTitle === "string") {
        titleRaw = parsed.activityTitle;
      }
      if (typeof parsed.summary === "string") summaryRaw = parsed.summary;
      else if (typeof parsed.activitySummary === "string") {
        summaryRaw = parsed.activitySummary;
      }
    } catch {
      // Fall through to line-based extraction below.
    }
  }
  if (titleRaw === null && summaryRaw === null) {
    const lines = text
      .split(/\r?\n/)
      .map((line) => line.trim())
      .filter((line) => line.length > 0);
    for (const line of lines) {
      const titleMatch = /^(?:标题|title)\s*[:：]\s*(.+)$/i.exec(line);
      if (titleMatch?.[1]) {
        titleRaw = titleMatch[1];
        continue;
      }
      const summaryMatch = /^(?:摘要|summary|结果|成果)\s*[:：]\s*(.+)$/i.exec(
        line,
      );
      if (summaryMatch?.[1]) {
        summaryRaw = summaryMatch[1];
      }
    }
    if (titleRaw === null && summaryRaw === null) {
      if (lines.length >= 2) {
        titleRaw = lines[0] ?? null;
        summaryRaw = lines.slice(1).join(" ");
      } else if (lines.length === 1) {
        titleRaw = lines[0] ?? null;
      }
    }
  }
  const title = titleRaw
    ? cleanGeneratedActivityTitle(titleRaw, options.ownerContent)
    : null;
  const summary = summaryRaw
    ? cleanGeneratedActivitySummary(summaryRaw, options.ownerContent)
    : null;
  if (title === null && summary === null) return null;
  if (title !== null && title === options.fallbackTitle && summary === null) {
    return null;
  }
  return { title, summary };
}

export function resolveStepIconKind(
  kind: RunStepKind,
  toolName: string | null | undefined,
): StepIconKind {
  if (kind === "steering") return "steering";
  if (kind === "model") return "model";
  const name = (toolName ?? "").toLowerCase();
  if (!name) return "tool";
  if (name === "spawn_subagent" || name.startsWith("subagent_")) {
    return "subagent";
  }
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
  if (name.includes("routine") || name.includes("event_hook")) return "routine";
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
