import type { AuditSource, PolicyDto, PolicyEffect } from "@muse/shared";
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
