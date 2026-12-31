import {
  normalizeSystemFileName,
  type PolicyDto,
  type SentinelActionKind,
} from "@muse/shared";

export type SentinelClientKind = "browser" | "script" | "hook" | "unknown";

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
  params: Record<string, unknown>;
}

export function classifyConnectorAccess(actionName: string): "read" | "write" {
  const name = actionName.trim().toLowerCase();
  return /^(get|list|search|read|fetch|find|query|retrieve|view|describe|status|ping|check)(_|$)/.test(
    name,
  )
    ? "read"
    : "write";
}

export function toolPathFromParams(params: Record<string, unknown>): string | null {
  for (const key of ["path", "name", "file", "fileName"]) {
    const value = params[key];
    if (typeof value !== "string" || value.trim().length === 0) continue;
    const trimmed = value.trim();
    const systemFile = normalizeSystemFileName(trimmed);
    if (systemFile) return systemFile;
    return trimmed.replace(/\\/g, "/");
  }
  return null;
}

export function hostFromParams(params: Record<string, unknown>): string | null {
  const candidate = params.url;
  if (typeof candidate !== "string" || candidate.trim().length === 0) {
    return null;
  }
  try {
    return new URL(candidate).hostname.toLowerCase();
  } catch {
    return null;
  }
}

export function normalizeAction(action: SentinelAction): NormalizedAction {
  const kind = action.kind;
  const target = action.target.trim();
  const method = action.method.trim();
  const params = action.params ?? {};
  const path =
    kind === "http"
      ? (action.path ?? null)
      : kind === "tool"
        ? (action.path ?? toolPathFromParams(params))
        : null;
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
    host: kind === "http" ? target.toLowerCase() : hostFromParams(params),
    httpMethod: kind === "http" ? method.toUpperCase() : null,
    access,
    client: action.client ?? "unknown",
    params,
  };
}

export function normalizeRuleField(value: string | null | undefined): string | null {
  if (value === undefined || value === null) return null;
  const trimmed = value.trim();
  return trimmed ? trimmed : null;
}

export function matchPath(rulePath: string, actionPath: string | null): boolean {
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

/**
 * Tool rules must bind to an exact resource path. Wildcards are intentionally
 * rejected so a remembered approval can never broaden into a protected file or
 * cross-resource allow rule.
 */
export function matchToolPath(rulePath: string, actionPath: string | null): boolean {
  if (!actionPath) return false;
  const pattern = rulePath.trim();
  if (!pattern || pattern.includes("*")) return false;
  const normalizedPattern =
    normalizeSystemFileName(pattern) ?? pattern.replace(/\\/g, "/");
  const normalizedAction =
    normalizeSystemFileName(actionPath) ?? actionPath.replace(/\\/g, "/");
  return normalizedAction === normalizedPattern;
}

export function ruleMatches(rule: PolicyDto, action: NormalizedAction): boolean {
  if (!rule.enabled) return false;
  const target = normalizeRuleField(rule.target);
  const connector = normalizeRuleField(rule.connector);
  const actionName = normalizeRuleField(rule.action);
  const host = normalizeRuleField(rule.host);
  const method = normalizeRuleField(rule.method);
  const path = normalizeRuleField(rule.path);
  if (!target && !connector && !actionName && !host && !method && !path) {
    return false;
  }

  if (target && action.target.toLowerCase() !== target.toLowerCase()) return false;
  if (connector && action.connector !== connector.toLowerCase()) return false;
  if (actionName && action.action !== actionName.toLowerCase()) return false;
  if (host && action.host !== host.toLowerCase()) return false;
  if (method && action.httpMethod !== method.toUpperCase()) return false;
  if (path) {
    if (action.kind === "http") {
      if (!matchPath(path, action.path)) return false;
    } else if (action.kind === "tool") {
      if (!matchToolPath(path, action.path)) return false;
    } else {
      return false;
    }
  }
  return true;
}

const SPECIFICITY_WEIGHTS = {
  target: 45,
  connector: 50,
  action: 50,
  host: 30,
  method: 25,
  path: 25,
} as const;

export function ruleSpecificity(rule: PolicyDto): number {
  let score = 0;
  if (normalizeRuleField(rule.target)) score += SPECIFICITY_WEIGHTS.target;
  if (normalizeRuleField(rule.connector)) score += SPECIFICITY_WEIGHTS.connector;
  if (normalizeRuleField(rule.action)) score += SPECIFICITY_WEIGHTS.action;
  if (normalizeRuleField(rule.host)) score += SPECIFICITY_WEIGHTS.host;
  if (normalizeRuleField(rule.method)) score += SPECIFICITY_WEIGHTS.method;
  if (normalizeRuleField(rule.path)) score += SPECIFICITY_WEIGHTS.path;
  return score;
}

export function compareRules(a: PolicyDto, b: PolicyDto): number {
  const specificity = ruleSpecificity(b) - ruleSpecificity(a);
  if (specificity !== 0) return specificity;
  if (a.priority !== b.priority) return a.priority - b.priority;
  if (a.createdAt !== b.createdAt) return a.createdAt.localeCompare(b.createdAt);
  return a.id.localeCompare(b.id);
}
