import type {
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

export function auditEntryToSimulatorDraft(
  entry: AuditLogEntryDto,
): SentinelSimulatorDraft {
  return {
    actionKind: entry.actionKind,
    target: entry.target,
    method: entry.method,
    path: entry.path ?? "",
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
    draft.host = entry.target;
    draft.method = entry.method;
    draft.path = entry.path ?? "";
  } else if (entry.actionKind === "connector") {
    draft.connector = entry.target;
    draft.action = entry.method;
  } else {
    draft.target = entry.target;
    draft.action = entry.method;
    draft.path = entry.path ?? "";
  }
  return draft;
}
