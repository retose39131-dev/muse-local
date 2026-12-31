import type { NormalizedAction } from "./policy-matching.js";
import {
  browserPermissionKeyForTool,
  isProtectedSystemFileName,
  systemFileNameFromParams,
} from "./policy-risk.js";
import {
  createDefaultDecision,
  isBrowserBackgroundTelemetry,
  type EvaluatePolicyOptions,
  type PolicyDecision,
} from "./policy-default-helpers.js";

export type { EvaluatePolicyOptions, PolicyDecision } from "./policy-default-helpers.js";
export {
  isBrowserBackgroundTelemetry,
  isLoopbackIpv4Literal,
  isTrustedLoopbackHost,
  taintedEgressHostFor,
  taintedEgressReasonCode,
} from "./policy-default-helpers.js";

const BUILTIN_ALLOWED_TOOL_TARGETS = new Set([
  "thread", "memory", "goal", "feed", "idea", "artifact", "agent",
]);

function defaultConnectorDecision(
  action: NormalizedAction,
  options: EvaluatePolicyOptions,
): PolicyDecision {
  if (options.connectorPreset === "always") {
    return createDefaultDecision("ask", "connector_preset_always_ask");
  }
  const connectorEffect =
    action.connector !== null
      ? options.connectorDefaultEffect?.(action.connector, action.access) ?? null
      : null;
  if (connectorEffect) {
    return createDefaultDecision(connectorEffect, "connector_permission_effect", {
      connector: action.connector ?? "",
      access: action.access,
      effect: connectorEffect,
    });
  }
  if (action.access === "read") {
    return createDefaultDecision("allow", "connector_read_allowed");
  }
  return createDefaultDecision("ask", "connector_write_requires_approval");
}

function defaultHttpDecision(
  action: NormalizedAction,
  options: EvaluatePolicyOptions,
): PolicyDecision {
  if (options.networkPreset === "always") {
    return createDefaultDecision("ask", "network_preset_always_ask");
  }
  if (action.params.operation === "web_search") {
    return createDefaultDecision("allow", "web_search_allowed");
  }
  if (action.client === "hook") {
    return createDefaultDecision("ask", "hook_http_requires_approval");
  }
  if (action.httpMethod === "CONNECT") {
    return action.client === "script"
      ? createDefaultDecision("ask", "script_connect_requires_approval")
      : createDefaultDecision("allow", "passthrough_connect_allowed");
  }
  if (action.httpMethod === "GET" || action.httpMethod === "HEAD" || action.httpMethod === "OPTIONS") {
    return action.client === "script"
      ? createDefaultDecision("ask", "script_http_requires_approval")
      : createDefaultDecision("allow", "public_web_get_allowed");
  }
  if (isBrowserBackgroundTelemetry(action)) {
    return createDefaultDecision("allow", "browser_telemetry_allowed");
  }
  return createDefaultDecision("ask", "http_write_requires_approval");
}

function defaultToolDecision(
  action: NormalizedAction,
  options: EvaluatePolicyOptions,
): PolicyDecision {
  const target = action.target.toLowerCase();
  const method = action.method.toLowerCase();
  if (target === "sandbox") {
    return createDefaultDecision("allow", "sandbox_tools_allowed");
  }
  if (target === "browser") {
    const permissionKey = browserPermissionKeyForTool(action.method);
    const permissionEffect = permissionKey
      ? (options.browserPermission?.(permissionKey) ?? null) : null;
    if (permissionEffect) {
      return createDefaultDecision(permissionEffect, "browser_permission_effect", {
        permission: permissionKey ?? "",
        effect: permissionEffect,
      });
    }
    return createDefaultDecision("allow", "browser_tools_allowed");
  }
  if (target === "routine") return createDefaultDecision("allow", "routine_tools_allowed");
  if (target === "event_hook_script") return createDefaultDecision("ask", "hook_http_requires_approval");
  if (target === "event_hook") return createDefaultDecision("allow", "event_hook_tools_allowed");
  if (
    BUILTIN_ALLOWED_TOOL_TARGETS.has(target) ||
    (target === "credentials" && method === "credentials_request_api_access") ||
    (target === "forget" && method === "forget_cancel")
  ) {
    return createDefaultDecision("allow", "builtin_tools_allowed", { target });
  }
  if (target === "system_file") {
    if (
      action.access === "read" ||
      method.startsWith("read") ||
      method.startsWith("list")
    ) {
      return createDefaultDecision("allow", "system_file_read_allowed");
    }
    const file = systemFileNameFromParams(action.params);
    if (isProtectedSystemFileName(file)) {
      return createDefaultDecision(
        "ask",
        "protected_system_file_requires_approval",
        { file },
      );
    }
    return createDefaultDecision("allow", "system_file_update_allowed", {
      file: file || "System File",
    });
  }
  if (action.access === "read") {
    return createDefaultDecision("allow", "read_only_tool_allowed");
  }
  return createDefaultDecision("ask", "tool_requires_approval");
}

export function defaultDecision(
  action: NormalizedAction,
  options: EvaluatePolicyOptions,
): PolicyDecision {
  switch (action.kind) {
    case "connector":
      return defaultConnectorDecision(action, options);
    case "http":
      return defaultHttpDecision(action, options);
    case "tool":
      return defaultToolDecision(action, options);
  }
}
