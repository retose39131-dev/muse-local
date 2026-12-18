import type {
  AuditSource,
  PolicyDto,
  PolicyEffect,
  SentinelActionKind,
} from "@muse/shared";

export type SentinelClientKind = "browser" | "script" | "unknown";

export interface SentinelAction {
  kind: SentinelActionKind;
  /** Domain or service / tool name. */
  target: string;
  /** HTTP method, connector action name or tool name. */
  method: string;
  path?: string | null;
  params: Record<string, unknown>;
  access?: "read" | "write";
  /** Classifies outbound HTTP traffic originating from a browser or script. */
  client?: SentinelClientKind;
}

export interface PolicyDecision {
  effect: PolicyEffect;
  source: AuditSource;
  policyId: string | null;
  policyName: string | null;
  reason: string;
}

export interface NormalizedAction {
  kind: SentinelActionKind;
  target: string;
  method: string;
  path: string | null;
  connector: string | null;
  action: string | null;
  host: string | null;
  httpMethod: string | null;
  access: "read" | "write";
  client: SentinelClientKind;
}

function classifyConnectorAccess(actionName: string): "read" | "write" {
  const name = actionName.trim().toLowerCase();
  return /^(get|list|search|read|fetch|find|query|retrieve|view|describe|status|ping|check)(_|$)/.test(
    name,
  )
    ? "read"
    : "write";
}

export function normalizeAction(action: SentinelAction): NormalizedAction {
  const kind = action.kind;
  const target = action.target.trim();
  const method = action.method.trim();
  const path = kind === "http" ? (action.path ?? null) : null;
  const access =
    action.access ??
    (kind === "connector"
      ? classifyConnectorAccess(method)
      : kind === "http"
        ? "read"
        : "write");
  return {
    kind,
    target,
    method,
    path,
    connector: kind === "connector" ? target.toLowerCase() : null,
    action:
      kind === "connector" || kind === "tool" ? method.toLowerCase() : null,
    host: kind === "http" ? target.toLowerCase() : null,
    httpMethod: kind === "http" ? method.toUpperCase() : null,
    access,
    client: action.client ?? "unknown",
  };
}

function normalizeRuleField(value: string | null | undefined): string | null {
  if (value === undefined || value === null) return null;
  const trimmed = value.trim();
  return trimmed ? trimmed : null;
}

function matchPath(rulePath: string, actionPath: string | null): boolean {
  if (!actionPath) return false;
  const pattern = rulePath.trim();
  if (!pattern) return false;
  if (pattern === "*") return true;
  if (pattern.includes("*")) {
    const escaped = pattern
      .split("*")
      .map((part) => part.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"))
      .join(".*");
    return new RegExp(`^${escaped}$`).test(actionPath);
  }
  return actionPath === pattern;
}

function ruleMatches(rule: PolicyDto, action: NormalizedAction): boolean {
  if (!rule.enabled) return false;
  const connector = normalizeRuleField(rule.connector);
  const actionName = normalizeRuleField(rule.action);
  const host = normalizeRuleField(rule.host);
  const method = normalizeRuleField(rule.method);
  const path = normalizeRuleField(rule.path);
  if (!connector && !actionName && !host && !method && !path) return false;

  if (connector && action.connector !== connector.toLowerCase()) return false;
  if (actionName && action.action !== actionName.toLowerCase()) return false;
  if (host && action.host !== host.toLowerCase()) return false;
  if (method && action.httpMethod !== method.toUpperCase()) return false;
  if (path && !(action.kind === "http" && matchPath(path, action.path))) {
    return false;
  }
  return true;
}

const SPECIFICITY_WEIGHTS = {
  connector: 50,
  action: 50,
  host: 30,
  method: 25,
  path: 25,
} as const;

function ruleSpecificity(rule: PolicyDto): number {
  let score = 0;
  if (normalizeRuleField(rule.connector)) score += SPECIFICITY_WEIGHTS.connector;
  if (normalizeRuleField(rule.action)) score += SPECIFICITY_WEIGHTS.action;
  if (normalizeRuleField(rule.host)) score += SPECIFICITY_WEIGHTS.host;
  if (normalizeRuleField(rule.method)) score += SPECIFICITY_WEIGHTS.method;
  if (normalizeRuleField(rule.path)) score += SPECIFICITY_WEIGHTS.path;
  return score;
}

function compareRules(a: PolicyDto, b: PolicyDto): number {
  const specificity = ruleSpecificity(b) - ruleSpecificity(a);
  if (specificity !== 0) return specificity;
  if (a.priority !== b.priority) return a.priority - b.priority;
  if (a.createdAt !== b.createdAt) return a.createdAt.localeCompare(b.createdAt);
  return a.id.localeCompare(b.id);
}

function defaultDecision(
  action: NormalizedAction,
  options: EvaluatePolicyOptions,
): PolicyDecision {
  switch (action.kind) {
    case "connector": {
      const connectorEffect =
        action.connector !== null
          ? options.connectorDefaultEffect?.(action.connector, action.access) ??
            null
          : null;
      if (connectorEffect) {
        return {
          effect: connectorEffect,
          source: "default",
          policyId: null,
          policyName: null,
          reason: `Connector permission: ${action.connector} ${action.access} is ${connectorEffect}`,
        };
      }
      if (action.access === "read") {
        return {
          effect: "allow",
          source: "default",
          policyId: null,
          policyName: null,
          reason: "Default: Connector read actions are allowed",
        };
      }
      return {
        effect: "ask",
        source: "default",
        policyId: null,
        policyName: null,
        reason: "Default: Connector write actions require approval",
      };
    }
    case "http":
      if (action.httpMethod === "CONNECT") {
        if (action.client === "script") {
          return {
            effect: "ask",
            source: "default",
            policyId: null,
            policyName: null,
            reason:
              "Default: Script outbound connections require approval",
          };
        }
        return {
          effect: "allow",
          source: "default",
          policyId: null,
          policyName: null,
          reason: "Default: Passthrough domain-level connection is allowed",
        };
      }
      if (
        action.httpMethod === "GET" ||
        action.httpMethod === "HEAD" ||
        action.httpMethod === "OPTIONS"
      ) {
        if (action.client === "script") {
          return {
            effect: "ask",
            source: "default",
            policyId: null,
            policyName: null,
            reason:
              "Default: Script outbound HTTP requests require approval",
          };
        }
        return {
          effect: "allow",
          source: "default",
          policyId: null,
          policyName: null,
          reason: "Default: Public web GET browsing is allowed",
        };
      }
      return {
        effect: "ask",
        source: "default",
        policyId: null,
        policyName: null,
        reason:
          "Default: Non-whitelisted outbound HTTP write requests require approval",
      };
    case "tool": {
      const target = action.target.toLowerCase();
      if (target === "sandbox") {
        return {
          effect: "allow",
          source: "default",
          policyId: null,
          policyName: null,
          reason: "Default: Sandbox workspace tools are allowed",
        };
      }
      if (target === "browser") {
        return {
          effect: "allow",
          source: "default",
          policyId: null,
          policyName: null,
          reason:
            "Default: Browser control tools are allowed; outbound requests are governed by the Sentinel proxy",
        };
      }
      if (target === "routine") {
        return {
          effect: "allow",
          source: "default",
          policyId: null,
          policyName: null,
          reason: "Default: Routine management tools are allowed",
        };
      }
      if (action.access === "read") {
        return {
          effect: "allow",
          source: "default",
          policyId: null,
          policyName: null,
          reason: "Default: Read-only tool actions are allowed",
        };
      }
      return {
        effect: "ask",
        source: "default",
        policyId: null,
        policyName: null,
        reason: "Default: Tool actions require approval",
      };
    }
  }
}

export interface EvaluatePolicyOptions {
  connectorDefaultEffect?: (
    connector: string,
    access: "read" | "write",
  ) => PolicyEffect | null;
}

/**
 * Evaluates a Sentinel action against the ordered policy set.
 * Explicit Deny always beats explicit Allow/Ask; among Allow/Ask the most
 * specific rule wins; otherwise the layered system defaults apply.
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
      reason: `Deny rule "${deny.name}" matched`,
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
      reason: `${explicit.effect === "allow" ? "Allow" : "Ask"} rule "${explicit.name}" matched`,
    };
  }

  return defaultDecision(normalized, options);
}

export interface RememberRuleSpec {
  name: string;
  description: string;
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
      connector: null,
      action: null,
      host: normalized.target.toLowerCase(),
      method: normalized.method.toUpperCase(),
      path: normalized.path,
    };
  }
  return {
    name: `Remembered: ${normalized.target}`,
    description: "Auto-created when the Owner approved a tool action",
    connector: null,
    action: normalized.action,
    host: null,
    method: null,
    path: null,
  };
}
