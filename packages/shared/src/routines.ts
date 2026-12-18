import { z } from "zod";

export const DEFAULT_ROUTINE_FAILURE_THRESHOLD = 3;
export const MAX_ROUTINE_FAILURE_THRESHOLD = 50;
export const MAX_ROUTINE_NAME_LENGTH = 120;
export const MAX_ROUTINE_CRON_LENGTH = 120;
export const MAX_ROUTINE_INSTRUCTION_LENGTH = 20_000;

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
  cronExpression: cronExpressionSchema.optional(),
  schedule: cronExpressionSchema.optional(),
  instruction: instructionSchema.optional(),
  prompt: instructionSchema.optional(),
  threadId: threadIdSchema.optional(),
  targetThreadId: threadIdSchema.optional(),
  enabled: z.boolean().optional(),
  failureThreshold: failureThresholdSchema.optional(),
  maxConsecutiveFailures: failureThresholdSchema.optional(),
});

export const routineCreateRequestSchema = routineCreateBaseSchema
  .refine((value) => Boolean(value.cronExpression ?? value.schedule), {
    message: "Cron expression is required",
    path: ["cronExpression"],
  })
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
    cronExpression: cronExpressionSchema.optional(),
    schedule: cronExpressionSchema.optional(),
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
  cronExpression: string;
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
  nextRunAt: string;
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
} as const;
