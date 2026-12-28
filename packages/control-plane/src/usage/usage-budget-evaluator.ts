import type { BudgetRelaxRequest } from "@muse/shared";
import { formatUsdMicros, toMicros } from "./usage-window.js";

export type BudgetExceededKind =
  | "max_steps"
  | "max_cost_run"
  | "daily_budget"
  | "monthly_budget";

export interface BudgetLimitCheck {
  current: number;
  limit: number;
  exceeded: boolean;
}

export interface BudgetRunEvaluation {
  steps: BudgetLimitCheck;
  runCost: BudgetLimitCheck;
  daily: BudgetLimitCheck;
  monthly: BudgetLimitCheck;
  exceeded: boolean;
  kind: BudgetExceededKind | null;
  message: string | null;
}

export interface BudgetLimits {
  maxStepsPerRun: number;
  maxCostPerRunMicros: number;
  dailyBudgetMicros: number;
  monthlyBudgetMicros: number;
}

export interface RunBudgetOverride {
  maxSteps: number | null;
  maxCostMicros: number | null;
  dailyBudgetMicros: number | null;
  monthlyBudgetMicros: number | null;
}

export interface BudgetUsageSnapshot {
  steps: number;
  runCostMicros: number;
  dailySpendMicros: number;
  monthlySpendMicros: number;
}

export function mergeBudgetLimits(
  base: BudgetLimits,
  override: RunBudgetOverride | undefined,
): BudgetLimits {
  return {
    maxStepsPerRun: override?.maxSteps ?? base.maxStepsPerRun,
    maxCostPerRunMicros: override?.maxCostMicros ?? base.maxCostPerRunMicros,
    dailyBudgetMicros: override?.dailyBudgetMicros ?? base.dailyBudgetMicros,
    monthlyBudgetMicros:
      override?.monthlyBudgetMicros ?? base.monthlyBudgetMicros,
  };
}

function limitCheck(current: number, limit: number): BudgetLimitCheck {
  return { current, limit, exceeded: current >= limit };
}

export function evaluateBudgetLimits(
  limits: BudgetLimits,
  usage: BudgetUsageSnapshot,
): BudgetRunEvaluation {
  const steps = limitCheck(usage.steps, limits.maxStepsPerRun);
  const runCost = limitCheck(usage.runCostMicros, limits.maxCostPerRunMicros);
  const daily = limitCheck(usage.dailySpendMicros, limits.dailyBudgetMicros);
  const monthly = limitCheck(
    usage.monthlySpendMicros,
    limits.monthlyBudgetMicros,
  );

  let kind: BudgetExceededKind | null = null;
  let message: string | null = null;
  if (steps.exceeded) {
    kind = "max_steps";
    message = `Per-Run step limit reached (${usage.steps}/${limits.maxStepsPerRun} reasoning steps). Temporarily raise the limit to continue.`;
  } else if (runCost.exceeded) {
    kind = "max_cost_run";
    message = `Per-Run cost limit reached (${formatUsdMicros(usage.runCostMicros)} of ${formatUsdMicros(limits.maxCostPerRunMicros)}). Temporarily raise the limit to continue.`;
  } else if (daily.exceeded) {
    kind = "daily_budget";
    message = `Daily budget limit reached (${formatUsdMicros(usage.dailySpendMicros)} of ${formatUsdMicros(limits.dailyBudgetMicros)}). Temporarily raise the limit to continue.`;
  } else if (monthly.exceeded) {
    kind = "monthly_budget";
    message = `Monthly budget limit reached (${formatUsdMicros(usage.monthlySpendMicros)} of ${formatUsdMicros(limits.monthlyBudgetMicros)}). Temporarily raise the limit to continue.`;
  }

  return {
    steps,
    runCost,
    daily,
    monthly,
    exceeded: kind !== null,
    kind,
    message,
  };
}

export function resolveRelaxedOverride(
  existing: RunBudgetOverride | undefined,
  evaluation: BudgetRunEvaluation,
  request: BudgetRelaxRequest,
): RunBudgetOverride {
  let maxSteps = existing?.maxSteps ?? null;
  let maxCostMicros = existing?.maxCostMicros ?? null;
  let dailyBudgetMicros = existing?.dailyBudgetMicros ?? null;
  let monthlyBudgetMicros = existing?.monthlyBudgetMicros ?? null;

  if (request.maxSteps !== undefined) {
    maxSteps = request.maxSteps;
  } else if (evaluation.steps.exceeded) {
    maxSteps = Math.max(
      evaluation.steps.limit * 2,
      evaluation.steps.current + 1,
    );
  }

  if (request.maxCostPerRunUsd !== undefined) {
    maxCostMicros = toMicros(request.maxCostPerRunUsd);
  } else if (evaluation.runCost.exceeded) {
    maxCostMicros = Math.max(
      evaluation.runCost.limit * 2,
      evaluation.runCost.current * 2,
      evaluation.runCost.current + 1,
    );
  }

  if (request.dailyBudgetUsd !== undefined) {
    dailyBudgetMicros = toMicros(request.dailyBudgetUsd);
  } else if (evaluation.daily.exceeded) {
    dailyBudgetMicros = Math.max(
      evaluation.daily.limit * 2,
      evaluation.daily.current * 2,
      evaluation.daily.current + 1,
    );
  }

  if (request.monthlyBudgetUsd !== undefined) {
    monthlyBudgetMicros = toMicros(request.monthlyBudgetUsd);
  } else if (evaluation.monthly.exceeded) {
    monthlyBudgetMicros = Math.max(
      evaluation.monthly.limit * 2,
      evaluation.monthly.current * 2,
      evaluation.monthly.current + 1,
    );
  }

  return {
    maxSteps,
    maxCostMicros,
    dailyBudgetMicros,
    monthlyBudgetMicros,
  };
}
