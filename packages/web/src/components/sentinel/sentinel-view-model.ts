import type {
  ApprovalDto,
  AuditLogEntryDto,
  AuditSource,
  PolicyDto,
  PolicyEffect,
} from "@muse/shared";
import type { PolicyFormState } from "../../hooks/use-sentinel";
import type { SentinelSimulatorDraft } from "../../hooks/use-sentinel-simulator";
import type { BadgeTone } from "../ui/badge";

export interface SentinelAuditFilters {
  decision: string;
  source: string;
  reasonCode: string;
  target: string;
  runId: string;
  from: string;
  to: string;
}

export const APPROVAL_HISTORY_FILTER_TABS = [
  "all",
  "approved",
  "denied",
  "revocable",
] as const;

export type ApprovalHistoryFilterTab =
  (typeof APPROVAL_HISTORY_FILTER_TABS)[number];

export function isRevocableApproval(approval: ApprovalDto): boolean {
  return (
    (approval.decisionKind === "approved_always" ||
      approval.decisionKind === "approved_site") &&
    Boolean(approval.policyId) &&
    !approval.policyRevoked
  );
}

export function filterApprovalHistory(
  approvals: readonly ApprovalDto[],
  tab: ApprovalHistoryFilterTab,
): ApprovalDto[] {
  switch (tab) {
    case "all":
      return [...approvals];
    case "approved":
      return approvals.filter(
        (approval) =>
          approval.status === "approved" || approval.status === "edited",
      );
    case "denied":
      return approvals.filter(
        (approval) =>
          approval.status === "denied" ||
          approval.status === "expired" ||
          approval.status === "cancelled",
      );
    case "revocable":
      return approvals.filter(isRevocableApproval);
  }
}

export function countApprovalHistory(
  approvals: readonly ApprovalDto[],
): Record<ApprovalHistoryFilterTab, number> {
  return {
    all: filterApprovalHistory(approvals, "all").length,
    approved: filterApprovalHistory(approvals, "approved").length,
    denied: filterApprovalHistory(approvals, "denied").length,
    revocable: filterApprovalHistory(approvals, "revocable").length,
  };
}

export const AUDIT_SOURCE_META: Record<
  AuditSource,
  { label: string; tone: BadgeTone }
> = {
  rule: { label: "Policy rule", tone: "accent" },
  security: { label: "Security", tone: "warning" },
  default: { label: "Default", tone: "neutral" },
};

export function translateAuditSource(
  source: AuditSource,
  t: (key: string) => string,
): string {
  switch (source) {
    case "rule":
      return t("Policy rule");
    case "security":
      return t("Security");
    case "default":
      return t("Default");
  }
}

export function auditSourceTone(source: AuditSource): BadgeTone {
  return AUDIT_SOURCE_META[source].tone;
}

export function effectBadgeTone(effect: PolicyEffect): BadgeTone {
  switch (effect) {
    case "allow":
      return "success";
    case "deny":
      return "danger";
    case "ask":
      return "warning";
  }
}

export function sentinelEffectLabel(effect: PolicyEffect): string {
  switch (effect) {
    case "allow":
      return "Allow";
    case "ask":
      return "Ask";
    case "deny":
      return "Deny";
  }
}

export function policyMatchSummary(policy: PolicyDto): string {
  const parts: string[] = [];
  if (policy.target) parts.push(`target=${policy.target}`);
  if (policy.connector) parts.push(`connector=${policy.connector}`);
  if (policy.action) parts.push(`action=${policy.action}`);
  if (policy.host) parts.push(`host=${policy.host}`);
  if (policy.method) parts.push(`method=${policy.method}`);
  if (policy.path) parts.push(`path=${policy.path}`);
  return parts.join(" · ");
}

function simulatorTaintForReasonCode(
  reasonCode: AuditLogEntryDto["reasonCode"],
): SentinelSimulatorDraft["taintMode"] {
  if (
    reasonCode === "prompt_injection_detected" ||
    reasonCode === "prompt_injection_egress_requires_approval"
  ) {
    return "prompt_injection";
  }
  if (reasonCode === "tainted_egress_requires_approval") {
    return "sensitive_data";
  }
  return "none";
}

function clampField(value: string | null | undefined, max: number): string {
  return (value ?? "").trim().slice(0, max);
}

function clampPath(value: string | null | undefined, max = 500): string {
  const trimmed = (value ?? "").trim();
  if (trimmed.length <= max) return trimmed;
  try {
    const parsed = new URL(trimmed);
    const withoutQuery = `${parsed.origin}${parsed.pathname}`;
    return withoutQuery.slice(0, max);
  } catch {
    const queryIndex = trimmed.indexOf("?");
    const candidate = queryIndex > 0 ? trimmed.slice(0, queryIndex) : trimmed;
    return candidate.slice(0, max);
  }
}

export function auditEntryToSimulatorDraft(
  entry: AuditLogEntryDto,
): SentinelSimulatorDraft {
  return {
    actionKind: entry.actionKind,
    target: clampField(entry.target, 255),
    method: clampField(entry.method, 64),
    path: clampPath(entry.path, 500),
    taintMode: simulatorTaintForReasonCode(entry.reasonCode),
  };
}

const AUDIT_TO_POLICY_EFFECT: Record<PolicyEffect, PolicyEffect> = {
  allow: "deny",
  deny: "allow",
  ask: "allow",
};

function policyDraftEffect(decision: PolicyEffect): PolicyEffect {
  return AUDIT_TO_POLICY_EFFECT[decision] ?? "ask";
}

function policyDraftName(
  effect: PolicyEffect,
  entry: AuditLogEntryDto,
): string {
  const effectLabel =
    effect === "allow" ? "Allow" : effect === "deny" ? "Deny" : "Ask";
  const subject =
    entry.actionKind === "http"
      ? `${entry.method} ${entry.target}${entry.path ?? ""}`
      : `${entry.target} ${entry.method}${entry.path ? ` ${entry.path}` : ""}`;
  return `${effectLabel} ${subject}`.trim().slice(0, 120);
}

export function auditEntryToPolicyDraft(
  entry: AuditLogEntryDto,
): Partial<PolicyFormState> {
  const effect = policyDraftEffect(entry.decision);
  const draft: Partial<PolicyFormState> = {
    name: policyDraftName(effect, entry),
    effect,
  };
  if (entry.actionKind === "http") {
    draft.host = clampField(entry.target, 255);
    draft.method = clampField(entry.method, 32);
    draft.path = clampPath(entry.path, 500);
  } else if (entry.actionKind === "connector") {
    draft.connector = clampField(entry.target, 120);
    draft.action = clampField(entry.method, 120);
  } else {
    draft.target = clampField(entry.target, 120);
    draft.action = clampField(entry.method, 120);
    const clampedToolPath = clampPath(entry.path, 500);
    draft.path = clampedToolPath.includes("*") ? "" : clampedToolPath;
  }
  return draft;
}
