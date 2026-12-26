import {
  PROTECTED_SYSTEM_FILE_NAMES,
  normalizeSystemFileName,
  type BrowserPermissionKey,
  type PolicyDto,
  type PolicyEffect,
  type SentinelActionKind,
  type AuditSource,
  formatSentinelReason,
  type SentinelReasonCode,
  type SentinelReasonParams,
  SENSITIVE_WRITE_CATEGORIES,
  type SensitiveWriteCategory,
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
  reasonCode: SentinelReasonCode;
  reasonParams?: SentinelReasonParams;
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

export interface ActionRisk {
  riskLevel: "normal" | "sensitive_write";
  category: SensitiveWriteCategory | null;
}

function classifyConnectorAccess(actionName: string): "read" | "write" {
  const name = actionName.trim().toLowerCase();
  return /^(get|list|search|read|fetch|find|query|retrieve|view|describe|status|ping|check)(_|$)/.test(
    name,
  )
    ? "read"
    : "write";
}

function toolPathFromParams(params: Record<string, unknown>): string | null {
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

function hostFromParams(params: Record<string, unknown>): string | null {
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

/**
 * Tool rules must bind to an exact resource path. Wildcards are intentionally
 * rejected so a remembered approval can never broaden into a protected file or
 * cross-resource allow rule.
 */
function matchToolPath(rulePath: string, actionPath: string | null): boolean {
  if (!actionPath) return false;
  const pattern = rulePath.trim();
  if (!pattern || pattern.includes("*")) return false;
  const normalizedPattern =
    normalizeSystemFileName(pattern) ?? pattern.replace(/\\/g, "/");
  const normalizedAction =
    normalizeSystemFileName(actionPath) ?? actionPath.replace(/\\/g, "/");
  return normalizedAction === normalizedPattern;
}

function ruleMatches(rule: PolicyDto, action: NormalizedAction): boolean {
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

function ruleSpecificity(rule: PolicyDto): number {
  let score = 0;
  if (normalizeRuleField(rule.target)) score += SPECIFICITY_WEIGHTS.target;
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

function systemFileNameFromParams(params: Record<string, unknown>): string {
  for (const key of ["path", "name", "file", "fileName"]) {
    const value = params[key];
    if (typeof value === "string" && value.trim().length > 0) {
      return normalizeSystemFileName(value) ?? value.trim();
    }
  }
  return "";
}

const PROTECTED_SYSTEM_FILES = new Set<string>(PROTECTED_SYSTEM_FILE_NAMES);

function classifyNormalizedRisk(action: NormalizedAction): ActionRisk {
  const method = action.method.toLowerCase();
  const target = action.target.toLowerCase();

  if (
    action.kind === "tool" &&
    target === "browser" &&
    method === "browser_fill_credential"
  ) {
    return { riskLevel: "sensitive_write", category: "credential_fill" };
  }

  if (action.kind === "tool" && target === "system_file" && action.access === "write") {
    const file =
      systemFileNameFromParams(action.params) ||
      (action.path ? normalizeSystemFileName(action.path) ?? action.path : "");
    if (PROTECTED_SYSTEM_FILES.has(file)) {
      return { riskLevel: "sensitive_write", category: "protected_system_file" };
    }
  }

  if (
    /(^|_)(send_email|send_mail)(_|$)/.test(method) ||
    (target.includes("gmail") && method === "send")
  ) {
    return { riskLevel: "sensitive_write", category: "email_send" };
  }

  if (
    (action.kind === "http" && action.httpMethod === "DELETE") ||
    (action.kind === "connector" &&
      /(^|_)(delete|remove|destroy|trash|purge)(_|$)/.test(method))
  ) {
    return { riskLevel: "sensitive_write", category: "destructive_delete" };
  }

  if (
    /(^|_)(checkout|payment|purchase|pay|pay_now|submit_order|place_order)(_|$)/.test(
      method,
    ) ||
    (method.includes("checkout") && (action.kind === "tool" || action.kind === "connector"))
  ) {
    return { riskLevel: "sensitive_write", category: "payment_submit" };
  }

  return { riskLevel: "normal", category: null };
}

export function classifyActionRisk(action: SentinelAction): ActionRisk {
  return classifyNormalizedRisk(normalizeAction(action));
}

export function browserPermissionKeyForTool(
  toolName: string,
): BrowserPermissionKey | null {
  const name = toolName.trim().toLowerCase();
  if (name === "browser_fill_credential" || name === "browser_list_credentials") {
    return name === "browser_fill_credential" ? "credentials" : "visit";
  }
  if (name === "browser_fill" || name === "browser_keyboard") return "form";
  if (name === "browser_download") return "download";
  if (name === "browser_upload") return "upload";
  if (
    name === "browser_navigate" ||
    name === "browser_read" ||
    name === "browser_snapshot" ||
    name === "browser_screenshot" ||
    name === "browser_thumbnail" ||
    name === "browser_click" ||
    name === "browser_scroll" ||
    name === "browser_back" ||
    name === "browser_tabs" ||
    name === "browser_wait" ||
    name === "browser_close_tab"
  ) {
    return "visit";
  }
  return null;
}

function normalizedHeaderRecord(
  value: unknown,
): Record<string, string> | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const headers: Record<string, string> = {};
  for (const [key, raw] of Object.entries(value)) {
    if (typeof raw === "string") {
      headers[key.toLowerCase()] = raw.trim().toLowerCase();
      continue;
    }
    if (Array.isArray(raw)) {
      const first = raw.find((entry): entry is string => typeof entry === "string");
      if (first) headers[key.toLowerCase()] = first.trim().toLowerCase();
    }
  }
  return headers;
}

function requestHeaderValue(
  params: Record<string, unknown>,
  name: string,
): string | null {
  const headerName = name.toLowerCase();
  const nested = normalizedHeaderRecord(params.headers);
  if (nested && nested[headerName] !== undefined) return nested[headerName]!;
  const direct = normalizedHeaderRecord(params);
  return direct?.[headerName] ?? null;
}

function isBrowserBackgroundTelemetry(action: NormalizedAction): boolean {
  if (action.kind !== "http" || action.client !== "browser") return false;
  const method = action.httpMethod;
  if (!method || ["GET", "HEAD", "OPTIONS", "CONNECT"].includes(method)) {
    return false;
  }
  const mode = requestHeaderValue(action.params, "sec-fetch-mode");
  const dest = requestHeaderValue(action.params, "sec-fetch-dest");
  const site = requestHeaderValue(action.params, "sec-fetch-site");
  return (
    mode === "no-cors" &&
    dest === "empty" &&
    (site === "none" || site === "same-site" || site === "same-origin")
  );
}

function defaultDecision(
  action: NormalizedAction,
  options: EvaluatePolicyOptions,
): PolicyDecision {
  switch (action.kind) {
    case "connector": {
      if (options.connectorPreset === "always") {
        return {
          effect: "ask",
          source: "default",
          policyId: null,
          policyName: null,
          reason: formatSentinelReason("connector_preset_always_ask"),
          reasonCode: "connector_preset_always_ask",
        };
      }
      const connectorEffect =
        action.connector !== null
          ? options.connectorDefaultEffect?.(action.connector, action.access) ??
            null
          : null;
      if (connectorEffect) {
        const reasonParams: SentinelReasonParams = {
          connector: action.connector ?? "",
          access: action.access,
          effect: connectorEffect,
        };
        return {
          effect: connectorEffect,
          source: "default",
          policyId: null,
          policyName: null,
          reason: formatSentinelReason(
            "connector_permission_effect",
            reasonParams,
          ),
          reasonCode: "connector_permission_effect",
          reasonParams,
        };
      }
      if (action.access === "read") {
        return {
          effect: "allow",
          source: "default",
          policyId: null,
          policyName: null,
          reason: formatSentinelReason("connector_read_allowed"),
          reasonCode: "connector_read_allowed",
        };
      }
      return {
        effect: "ask",
        source: "default",
        policyId: null,
        policyName: null,
        reason: formatSentinelReason("connector_write_requires_approval"),
        reasonCode: "connector_write_requires_approval",
      };
    }
    case "http": {
      if (options.networkPreset === "always") {
        return {
          effect: "ask",
          source: "default",
          policyId: null,
          policyName: null,
          reason: formatSentinelReason("network_preset_always_ask"),
          reasonCode: "network_preset_always_ask",
        };
      }
      if (action.params.operation === "web_search") {
        return {
          effect: "allow",
          source: "default",
          policyId: null,
          policyName: null,
          reason: formatSentinelReason("web_search_allowed"),
          reasonCode: "web_search_allowed",
        };
      }
      if (action.httpMethod === "CONNECT") {
        if (action.client === "script") {
          return {
            effect: "ask",
            source: "default",
            policyId: null,
            policyName: null,
            reason: formatSentinelReason("script_connect_requires_approval"),
            reasonCode: "script_connect_requires_approval",
          };
        }
        return {
          effect: "allow",
          source: "default",
          policyId: null,
          policyName: null,
          reason: formatSentinelReason("passthrough_connect_allowed"),
          reasonCode: "passthrough_connect_allowed",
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
            reason: formatSentinelReason("script_http_requires_approval"),
            reasonCode: "script_http_requires_approval",
          };
        }
        return {
          effect: "allow",
          source: "default",
          policyId: null,
          policyName: null,
          reason: formatSentinelReason("public_web_get_allowed"),
          reasonCode: "public_web_get_allowed",
        };
      }
      if (isBrowserBackgroundTelemetry(action)) {
        return {
          effect: "allow",
          source: "default",
          policyId: null,
          policyName: null,
          reason: formatSentinelReason("browser_telemetry_allowed"),
          reasonCode: "browser_telemetry_allowed",
        };
      }
      return {
        effect: "ask",
        source: "default",
        policyId: null,
        policyName: null,
        reason: formatSentinelReason("http_write_requires_approval"),
        reasonCode: "http_write_requires_approval",
      };
    }
    case "tool": {
      const target = action.target.toLowerCase();
      if (target === "sandbox") {
        return {
          effect: "allow",
          source: "default",
          policyId: null,
          policyName: null,
          reason: formatSentinelReason("sandbox_tools_allowed"),
          reasonCode: "sandbox_tools_allowed",
        };
      }
      if (target === "browser") {
        const permissionKey = browserPermissionKeyForTool(action.method);
        const permissionEffect = permissionKey
          ? options.browserPermission?.(permissionKey) ?? null
          : null;
        if (permissionEffect) {
          const reasonParams: SentinelReasonParams = {
            permission: permissionKey ?? "",
            effect: permissionEffect,
          };
          return {
            effect: permissionEffect,
            source: "default",
            policyId: null,
            policyName: null,
            reason: formatSentinelReason(
              "browser_permission_effect",
              reasonParams,
            ),
            reasonCode: "browser_permission_effect",
            reasonParams,
          };
        }
        return {
          effect: "allow",
          source: "default",
          policyId: null,
          policyName: null,
          reason: formatSentinelReason("browser_tools_allowed"),
          reasonCode: "browser_tools_allowed",
        };
      }
      if (target === "routine") {
        return {
          effect: "allow",
          source: "default",
          policyId: null,
          policyName: null,
          reason: formatSentinelReason("routine_tools_allowed"),
          reasonCode: "routine_tools_allowed",
        };
      }
      if (
        target === "thread" ||
        target === "memory" ||
        target === "goal" ||
        target === "feed" ||
        target === "idea" ||
        target === "artifact" ||
        target === "agent"
      ) {
        return {
          effect: "allow",
          source: "default",
          policyId: null,
          policyName: null,
          reason: formatSentinelReason("builtin_tools_allowed", { target }),
          reasonCode: "builtin_tools_allowed",
          reasonParams: { target },
        };
      }
      if (target === "system_file") {
        const method = action.method.toLowerCase();
        if (
          action.access === "read" ||
          method.startsWith("read") ||
          method.startsWith("list")
        ) {
          return {
            effect: "allow",
            source: "default",
            policyId: null,
            policyName: null,
            reason: formatSentinelReason("system_file_read_allowed"),
            reasonCode: "system_file_read_allowed",
          };
        }
        const file = systemFileNameFromParams(action.params);
        if (PROTECTED_SYSTEM_FILES.has(file)) {
          return {
            effect: "ask",
            source: "default",
            policyId: null,
            policyName: null,
            reason: formatSentinelReason(
              "protected_system_file_requires_approval",
              { file },
            ),
            reasonCode: "protected_system_file_requires_approval",
            reasonParams: { file },
          };
        }
        return {
          effect: "allow",
          source: "default",
          policyId: null,
          policyName: null,
          reason: formatSentinelReason("system_file_update_allowed", {
            file: file || "System File",
          }),
          reasonCode: "system_file_update_allowed",
          reasonParams: { file: file || "System File" },
        };
      }
      if (action.access === "read") {
        return {
          effect: "allow",
          source: "default",
          policyId: null,
          policyName: null,
          reason: formatSentinelReason("read_only_tool_allowed"),
          reasonCode: "read_only_tool_allowed",
        };
      }
      return {
        effect: "ask",
        source: "default",
        policyId: null,
        policyName: null,
        reason: formatSentinelReason("tool_requires_approval"),
        reasonCode: "tool_requires_approval",
      };
    }
  }
}

function isLoopbackIpv4Literal(host: string): boolean {
  const parts = host.split(".");
  if (parts.length !== 4 || parts[0] !== "127") return false;
  return parts.slice(1).every((part) => {
    if (!/^\d{1,3}$/.test(part)) return false;
    const value = Number(part);
    return value <= 255 && String(value) === part;
  });
}

function isTrustedLoopbackHost(host: string): boolean {
  const normalized = host.trim().toLowerCase().replace(/^\[|\]$/g, "");
  return (
    normalized === "localhost" ||
    normalized.endsWith(".localhost") ||
    normalized === "::1" ||
    normalized === "0:0:0:0:0:0:0:1" ||
    isLoopbackIpv4Literal(normalized)
  );
}

function taintedEgressHostFor(action: NormalizedAction): string | null {
  if (action.kind === "http") return action.host ?? action.target;
  if (
    action.kind === "tool" &&
    action.target.toLowerCase() === "browser" &&
    action.action === "browser_navigate"
  ) {
    const host = action.host;
    if (!host || isTrustedLoopbackHost(host)) return null;
    return host;
  }
  return null;
}

export interface EvaluatePolicyOptions {
  connectorDefaultEffect?: (
    connector: string,
    access: "read" | "write",
  ) => PolicyEffect | null;
  connectorPreset?: "partial" | "always";
  networkPreset?: "partial" | "always";
  browserPermission?: (key: BrowserPermissionKey) => PolicyEffect | null;
  runTainted?: boolean;
}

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
  if (
    risk.riskLevel === "sensitive_write" &&
    (risk.category === "credential_fill" ||
      risk.category === "protected_system_file")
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
    return {
      effect: "ask",
      source: "default",
      policyId: null,
      policyName: null,
      reason: formatSentinelReason(
        "tainted_egress_requires_approval",
        reasonParams,
      ),
      reasonCode: "tainted_egress_requires_approval",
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
