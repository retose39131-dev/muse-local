import {
  BACKGROUND_SUBAGENT_HANDOFF_MODES,
  BACKGROUND_SUBAGENT_KINDS,
  MAX_BACKGROUND_SUBAGENT_LABEL_CHARS,
  MAX_BACKGROUND_SUBAGENT_TASK_CHARS,
  MAX_BACKGROUND_SUBAGENT_TIMEOUT_MS,
  type BackgroundSubagentHandoffMode,
  type BackgroundSubagentKind,
  type BackgroundSubagentStatus,
} from "@muse/shared";
import type { backgroundSubagents } from "../db/schema.js";
import { AppError } from "../errors.js";
import { compactTaskLabel } from "./presentation.js";

export type BackgroundSubagentRow = typeof backgroundSubagents.$inferSelect;

const DEFAULT_LABEL = "后台子智能体";
const MAX_SUMMARY_CHARS = 8_000;

export const TERMINAL_BACKGROUND_SUBAGENT_STATUSES =
  new Set<BackgroundSubagentStatus>(["completed", "failed", "cancelled"]);

/**
 * Tools strictly forbidden to background Sub-agents regardless of registry
 * metadata: prevents recursive Sub-agent spawning, Owner UI/message forgery,
 * and persistent background backdoor creation.
 */
export const BACKGROUND_SUBAGENT_DENIED_TOOLS: ReadonlySet<string> = new Set([
  "subagent_spawn",
  "spawn_subagent",
  "subagent_cancel",
  "browser_browse",
  "browser_deep_research",
  "present_options",
  "nothing_to_do",
  "muse_nothing_to_do",
  "react_to_user_message",
  "muse_react_to_user_message",
  "post_to_thread",
  "routine_create",
  "create_routine",
  "routine_run",
  "run_routine",
  "create_reminder",
  "event_hook_create",
  "create_event_hook",
  "event_hook_update",
  "forget_confirm",
  "credentials_check_api_access",
  "self_improvement_configure",
  "update_event_hook",
  "event_hook_delete",
  "delete_event_hook",
  "update_system_file",
]);

export function clampBackgroundSummary(value: string): string | null {
  const trimmed = value.trim();
  if (!trimmed) return null;
  return trimmed.length > MAX_SUMMARY_CHARS
    ? `${trimmed.slice(0, MAX_SUMMARY_CHARS - 1)}…`
    : trimmed;
}

export function deriveBackgroundLabel(
  task: string,
  explicitLabel?: string,
): string {
  if (explicitLabel !== undefined) {
    const trimmed = explicitLabel.trim();
    if (trimmed.length > MAX_BACKGROUND_SUBAGENT_LABEL_CHARS) {
      throw new AppError(
        400,
        "VALIDATION_ERROR",
        `Background Sub-agent label exceeds ${MAX_BACKGROUND_SUBAGENT_LABEL_CHARS} characters`,
      );
    }
    if (trimmed.length > 0) return trimmed;
  }
  const compact = compactTaskLabel(task, 32).trim();
  if (!compact || compact === "执行任务") return DEFAULT_LABEL;
  return compact.slice(0, MAX_BACKGROUND_SUBAGENT_LABEL_CHARS);
}

export interface NormalizedSpawnFields {
  task: string;
  label: string;
  kind: BackgroundSubagentKind;
  handoffMode: BackgroundSubagentHandoffMode;
  timeoutMs: number;
}

export function validateSpawnFields(
  input: {
    task: string;
    label?: string;
    kind?: BackgroundSubagentKind;
    handoffMode?: BackgroundSubagentHandoffMode;
    timeoutMs?: number;
  },
  defaultTimeoutMs: number,
): NormalizedSpawnFields {
  const task = typeof input.task === "string" ? input.task.trim() : "";
  if (task.length < 1 || task.length > MAX_BACKGROUND_SUBAGENT_TASK_CHARS) {
    throw new AppError(
      400,
      "VALIDATION_ERROR",
      `Task must be between 1 and ${MAX_BACKGROUND_SUBAGENT_TASK_CHARS} characters`,
    );
  }
  const label = deriveBackgroundLabel(task, input.label);
  const kind = input.kind ?? "general";
  if (!(BACKGROUND_SUBAGENT_KINDS as readonly string[]).includes(kind)) {
    throw new AppError(
      400,
      "VALIDATION_ERROR",
      `Unsupported background Sub-agent kind: ${String(kind)}`,
    );
  }
  const handoffMode = input.handoffMode ?? "followup_run";
  if (
    !(BACKGROUND_SUBAGENT_HANDOFF_MODES as readonly string[]).includes(
      handoffMode,
    )
  ) {
    throw new AppError(
      400,
      "VALIDATION_ERROR",
      `Unsupported handoff mode: ${String(handoffMode)}`,
    );
  }
  let timeoutMs = defaultTimeoutMs;
  if (input.timeoutMs !== undefined) {
    if (
      typeof input.timeoutMs !== "number" ||
      !Number.isInteger(input.timeoutMs) ||
      input.timeoutMs < 1 ||
      input.timeoutMs > MAX_BACKGROUND_SUBAGENT_TIMEOUT_MS
    ) {
      throw new AppError(
        400,
        "VALIDATION_ERROR",
        `timeoutMs must be an integer between 1 and ${MAX_BACKGROUND_SUBAGENT_TIMEOUT_MS}`,
      );
    }
    timeoutMs = input.timeoutMs;
  }
  return { task, label, kind, handoffMode, timeoutMs };
}
