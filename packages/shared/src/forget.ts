import { z } from "zod";

export const FORGET_DOMAINS = [
  "memories",
  "threads",
  "messages",
  "system_files",
  "artifacts",
  "goals",
  "feed",
  "ideas",
  "routines",
  "event_hooks",
] as const;

export type ForgetDomain = (typeof FORGET_DOMAINS)[number];

export const FORGET_PLAN_STATUSES = [
  "pending",
  "confirmed",
  "cancelled",
  "expired",
] as const;

export type ForgetPlanStatus = (typeof FORGET_PLAN_STATUSES)[number];

export const forgetPlanCreateRequestSchema = z.object({
  query: z.string().trim().min(1, "Query is required").max(500),
  domains: z.array(z.enum(FORGET_DOMAINS)).min(1).max(FORGET_DOMAINS.length).optional(),
  maxPerDomain: z.number().int().min(1).max(100).optional(),
});

export type ForgetPlanCreateRequest = z.infer<
  typeof forgetPlanCreateRequestSchema
>;

export const forgetConfirmRequestSchema = z.object({
  expectedTotalCount: z.number().int().min(0).optional(),
});

export type ForgetConfirmRequest = z.infer<typeof forgetConfirmRequestSchema>;

export interface ForgetTargetItem {
  domain: ForgetDomain;
  id: string;
  label: string;
  snippet: string;
}

export type ForgetDomainCounts = Record<ForgetDomain, number>;

export interface ForgetPlanDto {
  id: string;
  threadId: string | null;
  runId: string | null;
  query: string;
  domains: ForgetDomain[];
  targets: ForgetTargetItem[];
  counts: ForgetDomainCounts;
  totalCount: number;
  status: ForgetPlanStatus;
  expiresAt: string;
  createdAt: string;
  confirmedAt: string | null;
  deletedCounts: Partial<ForgetDomainCounts> | null;
  totalDeleted: number | null;
}

export interface ForgetPlanListResponse {
  plans: ForgetPlanDto[];
}

export interface ForgetPlanResponse {
  plan: ForgetPlanDto;
}
