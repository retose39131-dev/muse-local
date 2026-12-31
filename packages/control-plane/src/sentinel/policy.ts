import { formatSentinelReason, type PolicyDto, type SentinelReasonParams } from "@muse/shared";
import { compareRules, normalizeAction, normalizeRuleField, ruleMatches, type SentinelAction } from "./policy-matching.js";
import { browserPermissionKeyForTool, classifyNormalizedRisk, systemFileNameFromParams } from "./policy-risk.js";
import {
  defaultDecision, taintedEgressHostFor, taintedEgressReasonCode,
  type EvaluatePolicyOptions, type PolicyDecision,
} from "./policy-defaults.js";

export {
  compareRules, hostFromParams, matchPath, matchToolPath, normalizeAction,
  normalizeRuleField, ruleMatches, ruleSpecificity, toolPathFromParams,
} from "./policy-matching.js";
export type { NormalizedAction, SentinelAction, SentinelClientKind } from "./policy-matching.js";
export {
  browserPermissionKeyForTool, classifyActionRisk, classifyConnectorAccess,
  classifyNormalizedRisk, systemFileNameFromParams,
} from "./policy-risk.js";
export type { ActionRisk } from "./policy-risk.js";
export { defaultDecision, isBrowserBackgroundTelemetry, isLoopbackIpv4Literal } from "./policy-defaults.js";
export type { EvaluatePolicyOptions, PolicyDecision } from "./policy-defaults.js";

/**
 * Evaluates a Sentinel action against the ordered policy set.
 * Explicit Deny always beats Allow/Ask; Sensitive Write actions always require
 * approval and cannot be remembered; among Allow/Ask the most specific rule
 * wins; otherwise the layered system defaults (including persisted browser
 * permission matrix and permission presets) apply.
 */
export function evaluatePolicy(
  action: SentinelAction,
  policies: readonly PolicyDto[],
  options: EvaluatePolicyOptions = {},
): PolicyDecision {
  const normalized = normalizeAction(action);
  const matching = policies.filter((rule) => ruleMatches(rule, normalized));

  const deny = matching
    .filter((rule) => rule.effect === "deny")
    .sort(compareRules)[0];
  if (deny) {
    return {
      effect: "deny",
      source: "rule",
      policyId: deny.id,
      policyName: deny.name,
      reason: formatSentinelReason("rule_deny_matched", {
        policyName: deny.name,
      }),
      reasonCode: "rule_deny_matched",
      reasonParams: { policyName: deny.name },
    };
  }

  const browserKey =
    normalized.kind === "tool" && normalized.target.toLowerCase() === "browser"
      ? browserPermissionKeyForTool(normalized.method)
      : null;
  const browserEffect =
    browserKey && options.browserPermission
      ? options.browserPermission(browserKey)
      : null;
  if (browserEffect === "deny") {
    return {
      effect: "deny",
      source: "default",
      policyId: null,
      policyName: null,
      reason: formatSentinelReason("browser_permission_effect", {
        permission: browserKey ?? "",
        effect: "deny",
      }),
      reasonCode: "browser_permission_effect",
      reasonParams: { permission: browserKey ?? "", effect: "deny" },
    };
  }

  const risk = classifyNormalizedRisk(normalized);
  const lowerTarget = normalized.target.toLowerCase();
  if (
    risk.riskLevel === "sensitive_write" &&
    (risk.category === "credential_fill" ||
      risk.category === "protected_system_file" ||
      (risk.category === "destructive_delete" && lowerTarget === "forget"))
  ) {
    return {
      effect: "ask",
      source: "default",
      policyId: null,
      policyName: null,
      reason: formatSentinelReason("sensitive_write_always_requires_approval", {
        category: risk.category,
      }),
      reasonCode: "sensitive_write_always_requires_approval",
      reasonParams: { category: risk.category },
    };
  }

  if (
    normalized.kind === "tool" &&
    lowerTarget === "credentials" &&
    normalized.action === "credentials_check_api_access" &&
    options.runTaintSources?.includes("prompt_injection_detected")
  ) {
    const reasonParams: SentinelReasonParams = { host: "credentials_check_api_access" };
    return {
      effect: "ask",
      source: "default",
      policyId: null,
      policyName: null,
      reason: formatSentinelReason("prompt_injection_egress_requires_approval", reasonParams),
      reasonCode: "prompt_injection_egress_requires_approval",
      reasonParams,
    };
  }

  const explicit = matching
    .filter((rule) => rule.effect === "allow" || rule.effect === "ask")
    .sort(compareRules)[0];
  if (explicit) {
    return {
      effect: explicit.effect,
      source: "rule",
      policyId: explicit.id,
      policyName: explicit.name,
      reason: formatSentinelReason(
        explicit.effect === "allow" ? "rule_allow_matched" : "rule_ask_matched",
        { policyName: explicit.name },
      ),
      reasonCode:
        explicit.effect === "allow" ? "rule_allow_matched" : "rule_ask_matched",
      reasonParams: { policyName: explicit.name },
    };
  }

  const fallback = defaultDecision(normalized, options);
  const taintedEgressHost =
    options.runTainted && fallback.effect === "allow"
      ? taintedEgressHostFor(normalized)
      : null;
  if (taintedEgressHost) {
    const reasonParams: SentinelReasonParams = { host: taintedEgressHost };
    const reasonCode = taintedEgressReasonCode(options.runTaintSources);
    return {
      effect: "ask",
      source: "default",
      policyId: null,
      policyName: null,
      reason: formatSentinelReason(reasonCode, reasonParams),
      reasonCode,
      reasonParams,
    };
  }
  if (
    risk.riskLevel === "sensitive_write" &&
    fallback.effect === "allow" &&
    fallback.reasonCode !== "connector_permission_effect"
  ) {
    return {
      effect: "ask",
      source: "default",
      policyId: null,
      policyName: null,
      reason: formatSentinelReason("sensitive_write_requires_approval", {
        category: risk.category ?? "",
      }),
      reasonCode: "sensitive_write_requires_approval",
      reasonParams: { category: risk.category ?? "" },
    };
  }
  return fallback;
}

export interface RememberRuleSpec {
  name: string;
  description: string;
  target: string | null;
  connector: string | null;
  action: string | null;
  host: string | null;
  method: string | null;
  path: string | null;
}

export function deriveRememberRule(action: SentinelAction): RememberRuleSpec {
  const normalized = normalizeAction(action);
  if (normalized.kind === "connector") {
    return {
      name: `Remembered: ${normalized.target}:${normalized.method}`,
      description: "Auto-created when the Owner approved a connector action",
      target: null,
      connector: normalized.target.toLowerCase(),
      action: normalized.method.toLowerCase(),
      host: null,
      method: null,
      path: null,
    };
  }
  if (normalized.kind === "http") {
    return {
      name: `Remembered: ${normalized.method} ${normalized.target}${normalized.path ?? ""}`,
      description: "Auto-created when the Owner approved an outbound request",
      target: null,
      connector: null,
      action: null,
      host: normalized.target.toLowerCase(),
      method: normalized.method.toUpperCase(),
      path: normalized.path,
    };
  }
  const toolTarget = normalized.target.toLowerCase();
  const toolPath = normalizeRuleField(normalized.path);
  if (toolPath && toolPath.includes("*")) {
    throw new Error("Remembered tool approvals must bind an exact path without wildcards");
  }
  if (toolTarget === "system_file" && normalized.access === "write") {
    const file =
      systemFileNameFromParams(normalized.params) || toolPath;
    if (!file) {
      throw new Error("Protected System File approval must bind an exact path");
    }
    return {
      name: `Remembered: ${normalized.target}:${normalized.action}:${file}`,
      description:
        "Auto-created when the Owner approved a path-bound System File change",
      target: toolTarget,
      connector: null,
      action: normalized.action,
      host: null,
      method: null,
      path: file,
    };
  }
  return {
    name: `Remembered: ${normalized.target}:${normalized.action}${
      toolPath ? `:${toolPath}` : ""
    }`,
    description: "Auto-created when the Owner approved a tool action",
    target: toolTarget,
    connector: null,
    action: normalized.action,
    host: normalized.host,
    method: null,
    path: toolPath,
  };
}
