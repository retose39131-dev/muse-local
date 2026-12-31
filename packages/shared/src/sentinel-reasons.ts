export const SENTINEL_REASON_CODES = [
  "connector_preset_always_ask",
  "connector_permission_effect",
  "connector_read_allowed",
  "connector_write_requires_approval",
  "network_preset_always_ask",
  "web_search_allowed",
  "script_connect_requires_approval",
  "passthrough_connect_allowed",
  "script_http_requires_approval",
  "hook_http_requires_approval",
  "public_web_get_allowed",
  "browser_telemetry_allowed",
  "http_write_requires_approval",
  "sandbox_tools_allowed",
  "browser_permission_effect",
  "browser_tools_allowed",
  "routine_tools_allowed",
  "event_hook_tools_allowed",
  "builtin_tools_allowed",
  "system_file_read_allowed",
  "protected_system_file_requires_approval",
  "system_file_update_allowed",
  "read_only_tool_allowed",
  "tool_requires_approval",
  "rule_deny_matched",
  "rule_allow_matched",
  "rule_ask_matched",
  "sensitive_write_always_requires_approval",
  "sensitive_write_requires_approval",
  "tainted_egress_requires_approval",
  "prompt_injection_egress_requires_approval",
  "prompt_injection_detected",
  "email_sensitive_content_redacted",
  "task_scoped_approval",
  "owner_revoked_policy",
  "security_standin_token_unknown",
  "security_standin_token_cross_domain",
  "security_standin_token_unbound_method",
  "security_standin_secret_unavailable",
] as const;
export type SentinelReasonCode = (typeof SENTINEL_REASON_CODES)[number];
export type SentinelReasonParams = Record<string, string>;

export const SENTINEL_REASON_TEMPLATES: Record<SentinelReasonCode, string> = {
  connector_preset_always_ask:
    "Permission preset: Always ask before Connector actions",
  connector_permission_effect:
    "Connector permission: {connector} {access} is {effect}",
  connector_read_allowed: "Default: Connector read actions are allowed",
  connector_write_requires_approval:
    "Default: Connector write actions require approval",
  network_preset_always_ask:
    "Permission preset: Always ask before network access",
  web_search_allowed:
    "Default: Built-in web search is allowed; domain policies still apply",
  script_connect_requires_approval:
    "Default: Script outbound connections require approval",
  passthrough_connect_allowed:
    "Default: Passthrough domain-level connection is allowed",
  script_http_requires_approval:
    "Default: Script outbound HTTP requests require approval",
  hook_http_requires_approval:
    "Default: Event Hook outbound HTTP requests require Owner approval",
  public_web_get_allowed: "Default: Public web GET browsing is allowed",
  browser_telemetry_allowed:
    "Default: Browser background telemetry requests are low-risk and allowed",
  http_write_requires_approval:
    "Default: Non-whitelisted outbound HTTP write requests require approval",
  sandbox_tools_allowed: "Default: Sandbox workspace tools are allowed",
  browser_permission_effect: "Browser permission: {permission} is {effect}",
  browser_tools_allowed:
    "Default: Browser control tools are allowed; outbound requests are governed by the Sentinel proxy",
  routine_tools_allowed: "Default: Routine management tools are allowed",
  event_hook_tools_allowed: "Default: Event Hook management tools are allowed",
  builtin_tools_allowed: "Default: Built-in {target} tools are allowed",
  system_file_read_allowed: "Default: Reading System Files is allowed",
  protected_system_file_requires_approval:
    "Default: Modifying protected System File {file} requires Owner approval",
  system_file_update_allowed:
    "Default: Updating {file} is allowed and audited",
  read_only_tool_allowed: "Default: Read-only tool actions are allowed",
  tool_requires_approval: "Default: Tool actions require approval",
  rule_deny_matched: 'Deny rule "{policyName}" matched',
  rule_allow_matched: 'Allow rule "{policyName}" matched',
  rule_ask_matched: 'Ask rule "{policyName}" matched',
  sensitive_write_always_requires_approval:
    "Sensitive Write ({category}) always requires Owner approval and cannot use Always allow",
  sensitive_write_requires_approval:
    "Sensitive Write ({category}) requires Owner approval and cannot use Always allow",
  tainted_egress_requires_approval:
    "Run accessed sensitive data; outbound access to {host} requires Owner approval",
  prompt_injection_egress_requires_approval:
    "External input contained suspected indirect prompt injection; outbound access to {host} requires Owner approval",
  prompt_injection_detected:
    "Potential indirect prompt injection detected in {source} ({categories}); output fenced and Run egress escalated to require approval",
  email_sensitive_content_redacted:
    "Sensitive email content redacted: {categories}",
  task_scoped_approval: "Task-scoped approval for Run {runId}",
  owner_revoked_policy:
    "Owner revoked persistent allow Policy {policyId} created by Approval {approvalId}",
  security_standin_token_unknown:
    "High-risk security event: unrecognized Stand-in Token was sent to {host}",
  security_standin_token_cross_domain:
    'High-risk security event: Stand-in Token "{tokenLabel}" bound to {boundHosts} was sent to unbound domain {host}',
  security_standin_token_unbound_method:
    'High-risk security event: Stand-in Token "{tokenLabel}" is not bound to method {method} on {host}',
  security_standin_secret_unavailable:
    'Vault secret {vaultScope}/{vaultName} is unavailable for Stand-in Token "{tokenLabel}"',
};

export function formatSentinelReason(
  code: SentinelReasonCode,
  params: SentinelReasonParams = {},
): string {
  return SENTINEL_REASON_TEMPLATES[code].replace(/\{(\w+)\}/g, (match, key: string) =>
    Object.hasOwn(params, key) ? params[key]! : match,
  );
}
