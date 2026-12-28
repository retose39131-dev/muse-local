import { z } from "zod";
import type {
  SentinelReasonCode,
  SentinelReasonParams,
} from "./sentinel-reasons.js";
import {
  SENTINEL_ACTION_KINDS,
  type ApprovalStatus,
  type PolicyEffect,
  type SentinelActionKind,
} from "./sentinel-types.js";

export * from "./sentinel-reasons.js";
export * from "./sentinel-types.js";

export const SENTINEL_SIMULATE_TAINT_MODES = [
  "none",
  "sensitive_data",
  "prompt_injection",
] as const;
export type SentinelSimulateTaintMode =
  (typeof SENTINEL_SIMULATE_TAINT_MODES)[number];

const nullableTrimmed = (max: number) =>
  z.string().trim().max(max).nullable().optional();

export const sentinelSimulateRequestSchema = z.object({
  actionKind: z.enum(SENTINEL_ACTION_KINDS),
  target: z.string().trim().min(1, "Target is required").max(255),
  method: z.string().trim().min(1, "Method is required").max(64),
  path: nullableTrimmed(500),
  params: z.record(z.string(), z.unknown()).optional(),
  taintMode: z.enum(SENTINEL_SIMULATE_TAINT_MODES).optional(),
  runId: nullableTrimmed(120),
});
export type SentinelSimulateRequest = z.infer<
  typeof sentinelSimulateRequestSchema
>;

export interface SentinelSimulateResponse {
  decision: {
    effect: PolicyEffect;
    source: AuditSource;
    policyId: string | null;
    policyName: string | null;
    reason: string;
    reasonCode: SentinelReasonCode | null;
    reasonParams: SentinelReasonParams | null;
  };
  normalizedAction: {
    kind: SentinelActionKind;
    target: string;
    method: string;
    path: string | null;
    host: string | null;
  };
  taintContext: {
    runTainted: boolean;
    taintMode: SentinelSimulateTaintMode;
    sources: string[];
  };
}

export const AUDIT_SOURCES = ["rule", "default", "security"] as const;
export type AuditSource = (typeof AUDIT_SOURCES)[number];

export interface AuditLogEntryDto {
  id: number;
  createdAt: string;
  threadId: string | null;
  runId: string | null;
  toolCallId: string | null;
  toolName: string | null;
  actionKind: SentinelActionKind;
  target: string;
  method: string;
  path: string | null;
  params: Record<string, unknown>;
  decision: PolicyEffect;
  source: AuditSource;
  policyId: string | null;
  policyName: string | null;
  reason: string;
  reasonCode: SentinelReasonCode | null;
  reasonParams: SentinelReasonParams | null;
  approvalId: string | null;
  approvalStatus: ApprovalStatus | null;
  approvalFeedback: string | null;
}

export interface AuditLogSummaryDto {
  total: number;
  allow: number;
  ask: number;
  deny: number;
  security: number;
  promptInjection: number;
}

export interface AuditLogListResponse {
  entries: AuditLogEntryDto[];
  total: number;
  summary?: AuditLogSummaryDto;
}

export const SENTINEL_PROXY_TOOL_NAME = "sentinel_proxy";
