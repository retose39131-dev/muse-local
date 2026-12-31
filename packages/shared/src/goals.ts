import { z } from "zod";

export const GOAL_KINDS = ["tracking", "goal"] as const;
export type GoalKind = (typeof GOAL_KINDS)[number];

export const GOAL_CATEGORIES = [
  "health",
  "relationships",
  "finance",
  "career",
  "interests",
  "productivity",
  "other",
] as const;
export type GoalCategory = (typeof GOAL_CATEGORIES)[number];

export const GOAL_STATUSES = ["active", "paused", "completed", "archived"] as const;
export type GoalStatus = (typeof GOAL_STATUSES)[number];

export const MAX_GOAL_TITLE_LENGTH = 200;
export const MAX_GOAL_DESCRIPTION_LENGTH = 2_000;
export const MAX_GOAL_CRON_LENGTH = 120;
export const GOAL_DEFAULT_CHECK_IN_CRON = "0 9 * * 1";

const nullableTrimmed = (max: number) =>
  z.string().trim().max(max).nullable().optional();

export const goalCreateRequestSchema = z.object({
  title: z
    .string()
    .trim()
    .min(1, "Goal title is required")
    .max(MAX_GOAL_TITLE_LENGTH, "Goal title is too long"),
  description: nullableTrimmed(MAX_GOAL_DESCRIPTION_LENGTH),
  kind: z.enum(GOAL_KINDS).optional(),
  category: z.enum(GOAL_CATEGORIES).optional(),
  status: z.enum(GOAL_STATUSES).optional(),
  checkInCron: nullableTrimmed(MAX_GOAL_CRON_LENGTH),
  routineId: nullableTrimmed(200),
});

export type GoalCreateRequest = z.infer<typeof goalCreateRequestSchema>;

export const goalUpdateRequestSchema = z
  .object({
    title: z
      .string()
      .trim()
      .min(1, "Goal title is required")
      .max(MAX_GOAL_TITLE_LENGTH, "Goal title is too long")
      .optional(),
    description: nullableTrimmed(MAX_GOAL_DESCRIPTION_LENGTH),
    kind: z.enum(GOAL_KINDS).optional(),
    category: z.enum(GOAL_CATEGORIES).optional(),
    status: z.enum(GOAL_STATUSES).optional(),
    checkInCron: nullableTrimmed(MAX_GOAL_CRON_LENGTH),
    routineId: nullableTrimmed(200),
    progress: z.number().int().min(0).max(100).optional(),
  })
  .refine(
    (value) => Object.values(value).some((entry) => entry !== undefined),
    { message: "At least one goal field must be provided" },
  );

export type GoalUpdateRequest = z.infer<typeof goalUpdateRequestSchema>;

export interface GoalDto {
  id: string;
  title: string;
  description: string | null;
  kind: GoalKind;
  category: GoalCategory;
  status: GoalStatus;
  checkInCron: string | null;
  routineId: string | null;
  progress: number;
  lastCheckInAt: string | null;
  createdAt: string;
  updatedAt: string;
  subgoalCount?: number;
  completedSubgoalCount?: number;
}

export const GOAL_PROGRESS_SOURCES = ["owner", "agent", "routine"] as const;
export type GoalProgressSource = (typeof GOAL_PROGRESS_SOURCES)[number];

export const goalSubgoalCreateRequestSchema = z.object({
  title: z.string().trim().min(1, "Subgoal title is required").max(200),
  sortOrder: z.number().int().min(0).max(10_000).optional(),
});

export type GoalSubgoalCreateRequest = z.infer<
  typeof goalSubgoalCreateRequestSchema
>;

export const goalSubgoalUpdateRequestSchema = z
  .object({
    title: z.string().trim().min(1).max(200).optional(),
    completed: z.boolean().optional(),
    sortOrder: z.number().int().min(0).max(10_000).optional(),
  })
  .refine((value) => Object.values(value).some((v) => v !== undefined), {
    message: "At least one subgoal field must be provided",
  });

export type GoalSubgoalUpdateRequest = z.infer<
  typeof goalSubgoalUpdateRequestSchema
>;

const ENTRY_DATE_RE = /^(\d{4})-(\d{2})-(\d{2})$/;

export function isValidCalendarDate(value: string): boolean {
  const match = ENTRY_DATE_RE.exec(value);
  if (!match) return false;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  if (month < 1 || month > 12 || day < 1 || day > 31) return false;
  const parsed = new Date(Date.UTC(year, month - 1, day));
  return (
    parsed.getUTCFullYear() === year &&
    parsed.getUTCMonth() === month - 1 &&
    parsed.getUTCDate() === day
  );
}

export const goalProgressCreateRequestSchema = z.object({
  entryDate: z
    .string()
    .trim()
    .regex(ENTRY_DATE_RE, "entryDate must use YYYY-MM-DD format")
    .refine(isValidCalendarDate, "entryDate must be a valid calendar date")
    .optional(),
  note: z.string().trim().min(1, "Progress note is required").max(2_000),
  deltaPercent: z.number().int().min(-100).max(100).nullable().optional(),
  progressPercent: z.number().int().min(0).max(100).nullable().optional(),
  subgoalId: z.string().trim().min(1).max(200).nullable().optional(),
  source: z.enum(GOAL_PROGRESS_SOURCES).optional(),
});

export type GoalProgressCreateRequest = z.infer<
  typeof goalProgressCreateRequestSchema
>;

export interface GoalSubgoalDto {
  id: string;
  goalId: string;
  title: string;
  completed: boolean;
  sortOrder: number;
  completedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface GoalProgressEntryDto {
  id: string;
  goalId: string;
  entryDate: string;
  note: string;
  deltaPercent: number | null;
  progressPercent: number | null;
  subgoalId: string | null;
  source: GoalProgressSource;
  runId: string | null;
  createdAt: string;
}

export interface GoalSubgoalListResponse {
  subgoals: GoalSubgoalDto[];
}

export interface GoalSubgoalResponse {
  subgoal: GoalSubgoalDto;
  goal: GoalDto;
}

export interface GoalProgressListResponse {
  entries: GoalProgressEntryDto[];
}

export interface GoalProgressResponse {
  entry: GoalProgressEntryDto;
  goal: GoalDto;
}

export interface GoalListResponse {
  goals: GoalDto[];
}

export interface GoalResponse {
  goal: GoalDto;
}
