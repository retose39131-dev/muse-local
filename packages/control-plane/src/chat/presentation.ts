import type {
  BrowserSnapshotDto,
  PresentedOptionDto,
  RunStepKind,
  StepIconKind,
} from "@muse/shared";

export const MAX_RUN_TITLE_LENGTH = 80;
export const MAX_RUN_SUMMARY_LENGTH = 240;

function collapseWhitespace(value: string): string {
  return value.replace(/\s+/g, " ").trim();
}

/**
 * Derives a concise activity title for a Run from its originating instruction.
 * Deterministic so background Routines never spend model tokens just to label
 * their timeline entry.
 */
export function deriveRunTitle(input: string): string {
  const clean = collapseWhitespace(input);
  if (!clean) return "New activity";
  if (clean.length <= MAX_RUN_TITLE_LENGTH) return clean;
  return `${clean.slice(0, MAX_RUN_TITLE_LENGTH - 1)}…`;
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
  if (name === "publish_artifact") return "artifact";
  if (name.startsWith("browser_")) return "browser";
  if (name === "sandbox_run_command") return "terminal";
  if (
    name === "sandbox_read_file" ||
    name === "sandbox_write_file" ||
    name === "sandbox_list_dir"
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
