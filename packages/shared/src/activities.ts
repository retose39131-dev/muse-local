import type { ArtifactDto } from "./artifacts.js";
import type { BrowserStateDto } from "./browser.js";
import type {
  RunDto,
  RunKind,
  RunStatus,
  RunStepDto,
  StepIconKind,
} from "./chat.js";

export const MAX_ACTIVITY_TITLE_LENGTH = 20;
export const MAX_ACTIVITY_SUMMARY_LENGTH = 160;
export const MAX_ACTIVITY_TITLE_DISPLAY_LENGTH = MAX_ACTIVITY_TITLE_LENGTH + 4;

const ACTIVITY_POLITE_PREFIX =
  /^(?:请(?:你)?(?:帮我)?|帮我|帮忙|麻烦(?:你)?|能不能|可以(?:帮我)?|我想(?:要)?|我要|我需要|给我|替我|please\b|can you\b|could you\b|help me\b|i want to\b|i need to\b)\s*[，,：:]?\s*/i;

export function collapseActivityText(value: string): string {
  return value.replace(/\s+/g, " ").trim();
}

export function truncateActivityText(value: string, maxLength: number): string {
  const chars = Array.from(value);
  if (chars.length <= maxLength) return value;
  return `${chars.slice(0, Math.max(1, maxLength - 1)).join("")}…`;
}

export function stripActivityPolitePrefix(value: string): string {
  let current = value.trim();
  for (let index = 0; index < 3; index += 1) {
    const next = current.replace(ACTIVITY_POLITE_PREFIX, "").trim();
    if (next === current) break;
    current = next;
  }
  return current;
}

export function isConciseActivityTitle(
  value: string | null | undefined,
): boolean {
  if (!value || /[\r\n]/.test(value)) return false;
  const clean = collapseActivityText(value);
  if (!clean) return false;
  return Array.from(clean).length <= MAX_ACTIVITY_TITLE_DISPLAY_LENGTH;
}

export function normalizeActivityTitleText(
  value: string | null | undefined,
  fallback = "处理任务",
): string {
  const clean = value ? collapseActivityText(value) : "";
  if (!clean) return fallback;
  const withoutListMarker = clean
    .replace(/^\s*\d+[.)、]\s*/, "")
    .replace(/^[-*+>#]+\s*/u, "");
  const firstClause =
    withoutListMarker.split(/[。！？；]|[.!?](?=\s|$)/u)[0]?.trim() ||
    withoutListMarker;
  const stripped = stripActivityPolitePrefix(firstClause)
    .replace(/^["“”'‘’「」『』]+|["“”'‘’「」『』]+$/g, "")
    .trim();
  return truncateActivityText(
    stripped || firstClause,
    MAX_ACTIVITY_TITLE_LENGTH,
  );
}

export function normalizeActivitySummaryText(
  value: string | null | undefined,
): string | null {
  if (!value) return null;
  const clean = collapseActivityText(value);
  if (!clean) return null;
  return truncateActivityText(clean, MAX_ACTIVITY_SUMMARY_LENGTH);
}

export type SubagentStatus =
  | "running"
  | "completed"
  | "failed"
  | "cancelled";

/** Persisted summary of a spawned Sub-agent within a Run. */
export interface SubagentDto {
  index: number;
  number: string;
  label: string;
  task: string;
  status: SubagentStatus;
  statusPhrase: string | null;
  summary: string | null;
  inputTokens: number;
  outputTokens: number;
  startedAt: string;
  completedAt: string | null;
}

export interface BrowserSnapshotDto {
  url: string;
  title: string;
  text: string | null;
}

export interface RunStepToolCallSummaryDto {
  name: string;
  argumentsSummary: string;
}

export interface RunStepDetailDto extends RunStepDto {
  iconKind: StepIconKind;
  artifacts: ArtifactDto[];
  browserSnapshot: BrowserSnapshotDto | null;
  reasoning: string | null;
  summaryText: string | null;
  toolCallSummary: string | null;
  toolCalls: RunStepToolCallSummaryDto[];
  hasVisibleContent: boolean;
  isEmptyModelTurn: boolean;
}

export interface SubagentDetailDto extends SubagentDto {
  steps: RunStepDetailDto[];
}

/** Timeline card for one Run grouped by calendar day in GET /api/activities. */
export interface ActivityDto {
  runId: string;
  threadId: string;
  threadTitle: string | null;
  title: string;
  activitySummary: string | null;
  statusPhrase: string | null;
  summary: string | null;
  status: RunStatus;
  routineId: string | null;
  runKind: RunKind;
  inputTokens: number;
  outputTokens: number;
  createdAt: string;
  startedAt: string | null;
  completedAt: string | null;
}

export interface ActivityGroupDto {
  date: string;
  activities: ActivityDto[];
}

export interface ActivitiesResponse {
  groups: ActivityGroupDto[];
}

export interface RunDetailResponse {
  run: RunDto;
  runId: string;
  threadId: string;
  title: string;
  activitySummary: string | null;
  statusPhrase: string | null;
  summary: string | null;
  status: RunStatus;
  routineId: string | null;
  runKind: RunKind;
  inputTokens: number;
  outputTokens: number;
  createdAt: string;
  startedAt: string | null;
  completedAt: string | null;
  mainSteps: RunStepDetailDto[];
  subagents: SubagentDetailDto[];
  artifacts: ArtifactDto[];
  browser: BrowserStateDto | null;
}
