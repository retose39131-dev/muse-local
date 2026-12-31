import { z } from "zod";
import { isValidIanaTimeZone } from "./timezone.js";

export const DEFAULT_ROUTINE_FAILURE_THRESHOLD = 3;
export const MAX_ROUTINE_FAILURE_THRESHOLD = 50;
export const MAX_ROUTINE_NAME_LENGTH = 120;
export const MAX_ROUTINE_CRON_LENGTH = 120;
export const MAX_ROUTINE_INSTRUCTION_LENGTH = 20_000;

export const ROUTINE_SCHEDULE_TYPES = ["cron", "once"] as const;

export type RoutineScheduleType = (typeof ROUTINE_SCHEDULE_TYPES)[number];

export const ROUTINE_PAUSE_REASONS = [
  "owner",
  "consecutive_failures",
  "budget_limit",
] as const;

export type RoutinePauseReason = (typeof ROUTINE_PAUSE_REASONS)[number];

const cronExpressionSchema = z
  .string()
  .trim()
  .min(1, "Cron expression is required")
  .max(MAX_ROUTINE_CRON_LENGTH, "Cron expression is too long");

const instructionSchema = z
  .string()
  .trim()
  .min(1, "Routine instruction is required")
  .max(MAX_ROUTINE_INSTRUCTION_LENGTH, "Routine instruction is too long");

const threadIdSchema = z.string().trim().min(1).max(200);

const scheduleTypeSchema = z.enum(ROUTINE_SCHEDULE_TYPES);

export const runAtSchema = z
  .string()
  .trim()
  .min(1, "runAt timestamp is required")
  .max(120, "runAt timestamp is too long")
  .refine(
    (value) => !Number.isNaN(Date.parse(value)),
    "runAt must be a valid ISO 8601 timestamp",
  );

export const timezoneSchema = z
  .string()
  .trim()
  .min(1, "Timezone is required")
  .max(100, "Timezone is too long")
  .refine(isValidIanaTimeZone, "Timezone must be a valid IANA timezone");

const failureThresholdSchema = z
  .number()
  .int("Failure threshold must be an integer")
  .min(1, "Failure threshold must be at least 1")
  .max(MAX_ROUTINE_FAILURE_THRESHOLD, "Failure threshold is too large");

const routineCreateBaseSchema = z.object({
  name: z
    .string()
    .trim()
    .min(1, "Routine name is required")
    .max(MAX_ROUTINE_NAME_LENGTH, "Routine name is too long"),
  scheduleType: scheduleTypeSchema.optional(),
  cronExpression: cronExpressionSchema.optional(),
  schedule: cronExpressionSchema.optional(),
  runAt: runAtSchema.optional(),
  timezone: timezoneSchema.nullable().optional(),
  instruction: instructionSchema.optional(),
  prompt: instructionSchema.optional(),
  threadId: threadIdSchema.optional(),
  targetThreadId: threadIdSchema.optional(),
  enabled: z.boolean().optional(),
  failureThreshold: failureThresholdSchema.optional(),
  maxConsecutiveFailures: failureThresholdSchema.optional(),
});

export const routineCreateRequestSchema = routineCreateBaseSchema
  .refine(
    (value) => {
      const once =
        value.scheduleType === "once" ||
        (value.scheduleType === undefined && value.runAt !== undefined);
      return once
        ? value.runAt !== undefined
        : Boolean(value.cronExpression ?? value.schedule);
    },
    { message: "Either cronExpression or runAt is required", path: ["cronExpression"] },
  )
  .refine((value) => Boolean(value.instruction ?? value.prompt), {
    message: "Routine instruction is required",
    path: ["instruction"],
  });

export type RoutineCreateRequest = z.infer<typeof routineCreateRequestSchema>;

export const routineUpdateRequestSchema = z
  .object({
    name: z
      .string()
      .trim()
      .min(1, "Routine name is required")
      .max(MAX_ROUTINE_NAME_LENGTH, "Routine name is too long")
      .optional(),
    scheduleType: scheduleTypeSchema.optional(),
    cronExpression: cronExpressionSchema.optional(),
    schedule: cronExpressionSchema.optional(),
    runAt: runAtSchema.nullable().optional(),
    timezone: timezoneSchema.nullable().optional(),
    instruction: instructionSchema.optional(),
    prompt: instructionSchema.optional(),
    threadId: threadIdSchema.optional(),
    targetThreadId: threadIdSchema.optional(),
    enabled: z.boolean().optional(),
    failureThreshold: failureThresholdSchema.optional(),
    maxConsecutiveFailures: failureThresholdSchema.optional(),
  })
  .refine(
    (value) =>
      Object.values(value).some((entry) => entry !== undefined),
    { message: "At least one Routine field must be provided" },
  );

export type RoutineUpdateRequest = z.infer<typeof routineUpdateRequestSchema>;

export const routineRunNowRequestSchema = z.object({}).optional();

export interface RoutineDto {
  id: string;
  name: string;
  scheduleType: RoutineScheduleType;
  cronExpression: string | null;
  runAt: string | null;
  timezone: string | null;
  instruction: string;
  threadId: string;
  enabled: boolean;
  consecutiveFailures: number;
  failureThreshold: number;
  pausedReason: RoutinePauseReason | null;
  lastRunId: string | null;
  lastRunAt: string | null;
  lastStatus: string | null;
  lastError: string | null;
  nextRunAt: string | null;
  completedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface RoutineListResponse {
  routines: RoutineDto[];
}

export interface RoutineResponse {
  routine: RoutineDto;
}

export interface RoutineRunResponse {
  routine: RoutineDto;
  runId: string;
}

export const ROUTINE_TOOL_NAMES = {
  create: "routine_create",
  update: "routine_update",
  delete: "routine_delete",
  enable: "routine_enable",
  pause: "routine_pause",
  list: "routine_list",
  run: "routine_run",
  view: "routine_view",
  runs: "routine_runs",
  status: "routine_status",
  createReminder: "create_reminder",
} as const;
