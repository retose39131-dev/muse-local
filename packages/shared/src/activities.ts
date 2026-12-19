import type { ArtifactDto } from "./artifacts.js";
import type { BrowserStateDto } from "./browser.js";
import type {
  RunDto,
  RunKind,
  RunStatus,
  RunStepDto,
  StepIconKind,
} from "./chat.js";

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
