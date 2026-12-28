import {
  DEFAULT_ROUTINE_FAILURE_THRESHOLD,
  type RoutineCreateRequest,
  type RoutineDto,
  type RoutineScheduleType,
  type RoutineUpdateRequest,
} from "@muse/shared";
import type { Translate } from "./i18n";
import { fromDateTimeLocalInput, toDateTimeLocalInput } from "./schedule";

export const DEFAULT_ROUTINE_CRON = "0 8 * * *";

export interface RoutineDraft {
  name: string;
  scheduleType: RoutineScheduleType;
  cronExpression: string;
  runAt: string;
  timezone: string;
  instruction: string;
  threadId: string;
  failureThreshold: string;
}

export type RoutineRequestBuildResult<T> =
  | { ok: true; request: T }
  | { ok: false; errorText: string };

export function emptyRoutineDraft(): RoutineDraft {
  return {
    name: "",
    scheduleType: "cron",
    cronExpression: DEFAULT_ROUTINE_CRON,
    runAt: "",
    timezone: "",
    instruction: "",
    threadId: "main",
    failureThreshold: String(DEFAULT_ROUTINE_FAILURE_THRESHOLD),
  };
}

export function routineToEditDraft(
  routine: RoutineDto,
  ownerTimezone: string,
): RoutineDraft {
  return {
    name: routine.name,
    scheduleType: routine.scheduleType === "once" ? "once" : "cron",
    cronExpression: routine.cronExpression ?? "",
    runAt: toDateTimeLocalInput(routine.runAt, routine.timezone ?? ownerTimezone),
    timezone: routine.timezone ?? "",
    instruction: routine.instruction,
    threadId: routine.threadId,
    failureThreshold: String(routine.failureThreshold),
  };
}

export function parseFailureThreshold(raw: string): number | null {
  const value = Number(raw);
  if (!Number.isInteger(value) || value < 1 || value > 50) return null;
  return value;
}

export function serializeRoutineSchedule(
  scheduleType: RoutineScheduleType,
  cronExpression: string,
  runAtIso: string | null,
): { cronExpression: string } | { runAt: string } {
  if (scheduleType === "once") {
    if (!runAtIso) {
      throw new Error("A valid one-shot reminder time is required.");
    }
    return { runAt: runAtIso };
  }
  return { cronExpression };
}

interface ValidatedRoutineDraft {
  name: string;
  instruction: string;
  cronExpression: string;
  runAtIso: string | null;
  timezone: string;
  threadId: string;
  failureThreshold: number;
}

function validateRoutineDraft(
  draft: RoutineDraft,
  ownerTimezone: string,
  t: Translate,
): ({ ok: true } & ValidatedRoutineDraft) | { ok: false; errorText: string } {
  const name = draft.name.trim();
  const instruction = draft.instruction.trim();
  const cronExpression = draft.cronExpression.trim();
  const timezone = draft.timezone.trim();
  if (!name || !instruction) {
    return { ok: false, errorText: t("Name and instruction are required.") };
  }
  if (draft.scheduleType === "cron" && !cronExpression) {
    return { ok: false, errorText: t("Cron expression is required.") };
  }
  const runAtIso = fromDateTimeLocalInput(
    draft.runAt,
    timezone || ownerTimezone,
  );
  if (draft.scheduleType === "once" && !runAtIso) {
    return {
      ok: false,
      errorText: t("A valid one-shot reminder time is required."),
    };
  }
  const failureThreshold = parseFailureThreshold(draft.failureThreshold);
  if (failureThreshold === null) {
    return {
      ok: false,
      errorText: t("Failure threshold must be an integer between 1 and 50."),
    };
  }
  return {
    ok: true,
    name,
    instruction,
    cronExpression,
    runAtIso,
    timezone,
    threadId: draft.threadId,
    failureThreshold,
  };
}

export function buildRoutineCreateRequest(
  draft: RoutineDraft,
  ownerTimezone: string,
  t: Translate,
): RoutineRequestBuildResult<RoutineCreateRequest> {
  const validated = validateRoutineDraft(draft, ownerTimezone, t);
  if (!validated.ok) return validated;
  return {
    ok: true,
    request: {
      name: validated.name,
      scheduleType: draft.scheduleType,
      ...serializeRoutineSchedule(
        draft.scheduleType,
        validated.cronExpression,
        validated.runAtIso,
      ),
      ...(validated.timezone ? { timezone: validated.timezone } : {}),
      instruction: validated.instruction,
      threadId: validated.threadId,
      failureThreshold: validated.failureThreshold,
    },
  };
}

export function buildRoutineUpdateRequest(
  draft: RoutineDraft,
  ownerTimezone: string,
  t: Translate,
): RoutineRequestBuildResult<RoutineUpdateRequest> {
  const validated = validateRoutineDraft(draft, ownerTimezone, t);
  if (!validated.ok) return validated;
  return {
    ok: true,
    request: {
      name: validated.name,
      scheduleType: draft.scheduleType,
      ...serializeRoutineSchedule(
        draft.scheduleType,
        validated.cronExpression,
        validated.runAtIso,
      ),
      timezone: validated.timezone ? validated.timezone : null,
      instruction: validated.instruction,
      threadId: validated.threadId,
      failureThreshold: validated.failureThreshold,
    },
  };
}
