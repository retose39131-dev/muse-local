import type {
  BackgroundSubagentDto,
  BackgroundSubagentHandoffMode,
  BackgroundSubagentKind,
  BackgroundSubagentStatus,
  RunDto,
  RunStatus,
} from "@muse/shared";
import type { BackgroundSubagentRow } from "./background-subagent-contract.js";
import { resolveRunKind, toStepDto, type RunRow } from "./run-model.js";
import type { RunStepLedger } from "./run-step-ledger.js";

function parseResultJson(raw: string | null): unknown {
  if (raw === null) return null;
  try {
    return JSON.parse(raw);
  } catch {
    return null;
  }
}

export function toBackgroundSubagentDto(
  row: BackgroundSubagentRow,
): BackgroundSubagentDto {
  return {
    id: row.id,
    threadId: row.threadId,
    parentRunId: row.parentRunId,
    workerRunId: row.workerRunId,
    label: row.label,
    task: row.task,
    kind: row.kind as BackgroundSubagentKind,
    status: row.status as BackgroundSubagentStatus,
    statusPhrase: row.statusPhrase ?? null,
    summary: row.summary ?? null,
    result: parseResultJson(row.resultJson),
    error: row.error ?? null,
    inputTokens: row.inputTokens,
    outputTokens: row.outputTokens,
    handoffMode: row.handoffMode as BackgroundSubagentHandoffMode,
    handoffRunId: row.handoffRunId ?? null,
    createdAt: new Date(row.createdAt).toISOString(),
    startedAt:
      row.startedAt !== null ? new Date(row.startedAt).toISOString() : null,
    completedAt:
      row.completedAt !== null
        ? new Date(row.completedAt).toISOString()
        : null,
    updatedAt: new Date(row.updatedAt).toISOString(),
  };
}

export function toBackgroundWorkerRunDto(
  row: RunRow,
  runSteps: Pick<RunStepLedger, "list">,
): RunDto {
  return {
    id: row.id,
    threadId: row.threadId,
    title: row.title,
    activitySummary: row.activitySummary,
    statusPhrase: row.statusPhrase,
    summary: row.summary,
    status: row.status as RunStatus,
    triggerMessageId: row.triggerMessageId,
    routineId: row.routineId,
    eventHookId: row.eventHookId ?? null,
    runKind: resolveRunKind(row.runKind, row.routineId),
    error: row.error,
    inputTokens: row.inputTokens,
    outputTokens: row.outputTokens,
    createdAt: new Date(row.createdAt).toISOString(),
    startedAt:
      row.startedAt !== null ? new Date(row.startedAt).toISOString() : null,
    completedAt:
      row.completedAt !== null
        ? new Date(row.completedAt).toISOString()
        : null,
    steps: runSteps.list(row.id).map(toStepDto),
  };
}
