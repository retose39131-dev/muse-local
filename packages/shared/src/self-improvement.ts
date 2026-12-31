import { z } from "zod";

export const SELF_IMPROVEMENT_TASKS = [
  "memory_consolidation",
  "people_dossiers",
  "feed_ideas_curation",
  "skill_review",
] as const;

export type SelfImprovementTaskKind = (typeof SELF_IMPROVEMENT_TASKS)[number];

export const SELF_IMPROVEMENT_TRIGGERS = [
  "scheduled",
  "manual",
  "agent",
] as const;

export type SelfImprovementTrigger = (typeof SELF_IMPROVEMENT_TRIGGERS)[number];

export const SELF_IMPROVEMENT_RUN_STATUSES = [
  "running",
  "completed",
  "failed",
  "skipped",
] as const;

export type SelfImprovementRunStatus =
  (typeof SELF_IMPROVEMENT_RUN_STATUSES)[number];

export const selfImprovementSettingsUpdateSchema = z
  .object({
    enabled: z.boolean().optional(),
    intervalMinutes: z.number().int().min(15).max(10_080).optional(),
    memoryConsolidationEnabled: z.boolean().optional(),
    peopleDossiersEnabled: z.boolean().optional(),
    feedIdeasCurationEnabled: z.boolean().optional(),
    skillReviewEnabled: z.boolean().optional(),
  })
  .refine((value) => Object.values(value).some((v) => v !== undefined), {
    message: "At least one self-improvement setting must be provided",
  });

export type SelfImprovementSettingsUpdateRequest = z.infer<
  typeof selfImprovementSettingsUpdateSchema
>;

export const selfImprovementRunRequestSchema = z.object({
  tasks: z.array(z.enum(SELF_IMPROVEMENT_TASKS)).min(1).max(4).optional(),
});

export type SelfImprovementRunRequest = z.infer<
  typeof selfImprovementRunRequestSchema
>;

export interface SelfImprovementSettingsDto {
  enabled: boolean;
  intervalMinutes: number;
  memoryConsolidationEnabled: boolean;
  peopleDossiersEnabled: boolean;
  feedIdeasCurationEnabled: boolean;
  skillReviewEnabled: boolean;
  lastRunAt: string | null;
  nextRunAt: string | null;
  updatedAt: string;
}

export interface SelfImprovementRunDto {
  id: string;
  trigger: SelfImprovementTrigger;
  tasks: SelfImprovementTaskKind[];
  status: SelfImprovementRunStatus;
  summary: string | null;
  details: Record<string, unknown>;
  error: string | null;
  startedAt: string;
  completedAt: string | null;
}

export interface SelfImprovementSettingsResponse {
  settings: SelfImprovementSettingsDto;
}

export interface SelfImprovementRunResponse {
  run: SelfImprovementRunDto;
}

export interface SelfImprovementRunListResponse {
  runs: SelfImprovementRunDto[];
}
