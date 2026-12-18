import { z } from "zod";
import type { ModelProviderId } from "./models.js";

export const USAGE_ROLES = [
  "reasoning",
  "vision",
  "memory",
  "embedding",
] as const;

export type UsageRole = (typeof USAGE_ROLES)[number];

export const DEFAULT_BUDGET_SETTINGS = {
  maxStepsPerRun: 16,
  maxCostPerRunUsd: 5,
  dailyBudgetUsd: 25,
  monthlyBudgetUsd: 200,
} as const;

const MAX_USD_LIMIT = 1_000_000;
const MAX_STEP_LIMIT = 10_000;

const usdLimitSchema = z
  .number()
  .finite()
  .min(0, "Budget limit cannot be negative")
  .max(MAX_USD_LIMIT, "Budget limit is too large");

const stepLimitSchema = z
  .number()
  .int()
  .min(1, "Step limit must be at least 1")
  .max(MAX_STEP_LIMIT, "Step limit is too large");

export const budgetSettingsUpdateRequestSchema = z
  .object({
    maxStepsPerRun: stepLimitSchema.optional(),
    maxCostPerRunUsd: usdLimitSchema.optional(),
    dailyBudgetUsd: usdLimitSchema.optional(),
    monthlyBudgetUsd: usdLimitSchema.optional(),
  })
  .refine((value) => Object.keys(value).length > 0, {
    message: "At least one budget field must be provided",
  });

export type BudgetSettingsUpdateRequest = z.infer<
  typeof budgetSettingsUpdateRequestSchema
>;

export const budgetRelaxRequestSchema = z.object({
  maxSteps: stepLimitSchema.optional(),
  maxCostPerRunUsd: usdLimitSchema.optional(),
  dailyBudgetUsd: usdLimitSchema.optional(),
  monthlyBudgetUsd: usdLimitSchema.optional(),
});

export type BudgetRelaxRequest = z.infer<typeof budgetRelaxRequestSchema>;

export interface ModelPricing {
  inputPerMillionUsd: number;
  outputPerMillionUsd: number;
}

/**
 * Estimated list prices in USD per million tokens. The Control Plane uses
 * these deterministic rates to meter every cloud call and enforce hard spend
 * ceilings without depending on provider billing APIs.
 */
export const MODEL_PRICING: Record<string, ModelPricing> = {
  "anthropic:claude-sonnet-4-5": {
    inputPerMillionUsd: 3,
    outputPerMillionUsd: 15,
  },
  "anthropic:claude-opus-4-1": {
    inputPerMillionUsd: 15,
    outputPerMillionUsd: 75,
  },
  "anthropic:claude-haiku-4-5": {
    inputPerMillionUsd: 1,
    outputPerMillionUsd: 5,
  },
  "openai:gpt-5": {
    inputPerMillionUsd: 1.25,
    outputPerMillionUsd: 10,
  },
  "openai:gpt-5-mini": {
    inputPerMillionUsd: 0.25,
    outputPerMillionUsd: 2,
  },
  "openai:gpt-4.1": {
    inputPerMillionUsd: 2,
    outputPerMillionUsd: 8,
  },
  "openai:gpt-4.1-mini": {
    inputPerMillionUsd: 0.4,
    outputPerMillionUsd: 1.6,
  },
  "openai:text-embedding-3-small": {
    inputPerMillionUsd: 0.02,
    outputPerMillionUsd: 0,
  },
  "gemini:gemini-2.5-pro": {
    inputPerMillionUsd: 1.25,
    outputPerMillionUsd: 10,
  },
  "gemini:gemini-2.5-flash": {
    inputPerMillionUsd: 0.3,
    outputPerMillionUsd: 2.5,
  },
  "gemini:gemini-2.0-flash": {
    inputPerMillionUsd: 0.1,
    outputPerMillionUsd: 0.4,
  },
  "gemini:gemini-embedding-001": {
    inputPerMillionUsd: 0.15,
    outputPerMillionUsd: 0,
  },
  "openrouter:anthropic/claude-sonnet-4.5": {
    inputPerMillionUsd: 3,
    outputPerMillionUsd: 15,
  },
  "openrouter:openai/gpt-5": {
    inputPerMillionUsd: 1.25,
    outputPerMillionUsd: 10,
  },
  "openrouter:google/gemini-2.5-pro": {
    inputPerMillionUsd: 1.25,
    outputPerMillionUsd: 10,
  },
  "openrouter:openai/text-embedding-3-small": {
    inputPerMillionUsd: 0.02,
    outputPerMillionUsd: 0,
  },
};

const FALLBACK_PRICING: ModelPricing = {
  inputPerMillionUsd: 1,
  outputPerMillionUsd: 5,
};

export function resolveModelPricing(
  provider: ModelProviderId | string,
  model: string,
): ModelPricing {
  const exact = MODEL_PRICING[`${provider}:${model}`];
  if (exact) return exact;
  const normalized = model.trim().toLowerCase();
  const match = Object.entries(MODEL_PRICING).find(
    ([key]) => key.split(":")[1]?.toLowerCase() === normalized,
  );
  if (match) return match[1];
  if (normalized.includes("embedding")) {
    return { inputPerMillionUsd: 0.02, outputPerMillionUsd: 0 };
  }
  if (normalized.includes("haiku") || normalized.includes("mini")) {
    return { inputPerMillionUsd: 0.25, outputPerMillionUsd: 1.25 };
  }
  return FALLBACK_PRICING;
}

/**
 * Converts token usage into integer micro-USD so aggregate sums stay exact.
 * Price is USD per million tokens; tokens * price is already micro-USD.
 */
export function estimateCostMicros(
  provider: ModelProviderId | string,
  model: string,
  inputTokens: number,
  outputTokens: number,
): number {
  const pricing = resolveModelPricing(provider, model);
  const usd =
    (Math.max(0, inputTokens) / 1_000_000) * pricing.inputPerMillionUsd +
    (Math.max(0, outputTokens) / 1_000_000) * pricing.outputPerMillionUsd;
  return Math.max(0, Math.round(usd * 1_000_000));
}

export interface UsageRecordDto {
  id: number;
  provider: string;
  model: string;
  role: UsageRole;
  threadId: string | null;
  runId: string | null;
  routineId: string | null;
  inputTokens: number;
  outputTokens: number;
  costUsd: number;
  createdAt: string;
}

export interface UsageRecordListResponse {
  records: UsageRecordDto[];
}

export interface BudgetSettingsDto {
  maxStepsPerRun: number;
  maxCostPerRunUsd: number;
  dailyBudgetUsd: number;
  monthlyBudgetUsd: number;
  updatedAt: string;
}

export interface BudgetSettingsResponse {
  budget: BudgetSettingsDto;
}

export interface UsageTotalsDto {
  inputTokens: number;
  outputTokens: number;
  costUsd: number;
  calls: number;
}

export interface UsageBudgetProgressDto extends UsageTotalsDto {
  limitUsd: number;
  ratio: number;
  exceeded: boolean;
}

export interface UsageTodayProgressDto extends UsageBudgetProgressDto {
  date: string;
}

export interface UsageMonthProgressDto extends UsageBudgetProgressDto {
  month: string;
}

export interface UsageByDayDto extends UsageTotalsDto {
  date: string;
}

export interface UsageByModelDto extends UsageTotalsDto {
  provider: string;
  model: string;
}

export interface UsageByRoleDto extends UsageTotalsDto {
  role: UsageRole;
}

export interface UsageByThreadDto extends UsageTotalsDto {
  threadId: string | null;
  threadTitle: string | null;
}

export interface UsageByRoutineDto extends UsageTotalsDto {
  routineId: string | null;
}

export interface UsageOverviewResponse {
  budget: BudgetSettingsDto;
  totals: UsageTotalsDto;
  today: UsageTodayProgressDto;
  month: UsageMonthProgressDto;
  byDay: UsageByDayDto[];
  byModel: UsageByModelDto[];
  byRole: UsageByRoleDto[];
  byThread: UsageByThreadDto[];
  byRoutine: UsageByRoutineDto[];
}
