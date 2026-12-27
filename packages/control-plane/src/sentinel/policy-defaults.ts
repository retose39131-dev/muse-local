import {
  formatSentinelReason,
  type AuditSource,
  type BrowserPermissionKey,
  type PolicyEffect,
  type SentinelReasonCode,
  type SentinelReasonParams,
} from "@muse/shared";
import type { NormalizedAction } from "./policy-matching.js";
import {
  browserPermissionKeyForTool,
  isProtectedSystemFileName,
  systemFileNameFromParams,
} from "./policy-risk.js";

export interface PolicyDecision {
  effect: PolicyEffect;
  source: AuditSource;
  policyId: string | null;
  policyName: string | null;
  reason: string;
  reasonCode: SentinelReasonCode;
  reasonParams?: SentinelReasonParams;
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
  runTaintSources?: readonly string[];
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

export function isBrowserBackgroundTelemetry(action: NormalizedAction): boolean {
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

export function defaultDecision(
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
        if (isProtectedSystemFileName(file)) {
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

export function isLoopbackIpv4Literal(host: string): boolean {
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

const SENSITIVE_RUN_TAINT_SOURCES = [
  "protected_system_file",
  "private_memory",
  "email_content",
] as const;

export function taintedEgressReasonCode(
  runTaintSources: readonly string[] | undefined,
): SentinelReasonCode {
  const sources = runTaintSources ?? [];
  const injectionOnly =
    sources.includes("prompt_injection_detected") &&
    !SENSITIVE_RUN_TAINT_SOURCES.some((source) => sources.includes(source));
  return injectionOnly
    ? "prompt_injection_egress_requires_approval"
    : "tainted_egress_requires_approval";
}

export function taintedEgressHostFor(action: NormalizedAction): string | null {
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
