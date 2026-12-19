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
}

export interface GoalListResponse {
  goals: GoalDto[];
}

export interface GoalResponse {
  goal: GoalDto;
}
