import { z } from "zod";

export const POLICY_EFFECTS = ["allow", "deny", "ask"] as const;
export type PolicyEffect = (typeof POLICY_EFFECTS)[number];

export const SENTINEL_ACTION_KINDS = ["connector", "http", "tool"] as const;
export type SentinelActionKind = (typeof SENTINEL_ACTION_KINDS)[number];

export const SENTINEL_SIMULATE_TAINT_MODES = [
  "none",
  "sensitive_data",
  "prompt_injection",
] as const;
export type SentinelSimulateTaintMode =
  (typeof SENTINEL_SIMULATE_TAINT_MODES)[number];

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
  "public_web_get_allowed",
  "browser_telemetry_allowed",
  "http_write_requires_approval",
  "sandbox_tools_allowed",
  "browser_permission_effect",
  "browser_tools_allowed",
  "routine_tools_allowed",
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

export const DEFAULT_APPROVAL_TIMEOUT_MS = 24 * 60 * 60 * 1000;

const nullableTrimmed = (max: number) =>
  z.string().trim().max(max).nullable().optional();

export const sentinelSimulateRequestSchema = z.object({
  actionKind: z.enum(SENTINEL_ACTION_KINDS),
  target: z.string().trim().min(1, "Target is required").max(255),
  method: z.string().trim().min(1, "Method is required").max(64),
  path: nullableTrimmed(500),
  params: z.record(z.string(), z.unknown()).optional(),
  taintMode: z.enum(SENTINEL_SIMULATE_TAINT_MODES).optional(),
  runId: nullableTrimmed(120),
});
export type SentinelSimulateRequest = z.infer<
  typeof sentinelSimulateRequestSchema
>;

export interface SentinelSimulateResponse {
  decision: {
    effect: PolicyEffect;
    source: AuditSource;
    policyId: string | null;
    policyName: string | null;
    reason: string;
    reasonCode: SentinelReasonCode | null;
    reasonParams: SentinelReasonParams | null;
  };
  normalizedAction: {
    kind: SentinelActionKind;
    target: string;
    method: string;
    path: string | null;
    host: string | null;
  };
  taintContext: {
    runTainted: boolean;
    taintMode: SentinelSimulateTaintMode;
    sources: string[];
  };
}

export const policyCreateRequestSchema = z
  .object({
    name: z.string().trim().min(1, "Policy name is required").max(120),
    effect: z.enum(POLICY_EFFECTS),
    target: nullableTrimmed(120),
    connector: nullableTrimmed(120),
    action: nullableTrimmed(120),
    host: nullableTrimmed(255),
    method: nullableTrimmed(32),
    path: nullableTrimmed(500),
    description: nullableTrimmed(500),
    enabled: z.boolean().optional(),
    priority: z.number().int().min(0).max(100_000).optional(),
  })
  .superRefine((value, ctx) => {
    const hasConstraint = Boolean(
      value.target ||
        value.connector ||
        value.action ||
        value.host ||
        value.method ||
        value.path,
    );
    if (!hasConstraint) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message:
          "A policy must constrain at least one of target, connector, action, host, method or path",
      });
    }
  });

export type PolicyCreateRequest = z.infer<typeof policyCreateRequestSchema>;

export const policyUpdateRequestSchema = z
  .object({
    name: z.string().trim().min(1).max(120).optional(),
    effect: z.enum(POLICY_EFFECTS).optional(),
    target: nullableTrimmed(120),
    connector: nullableTrimmed(120),
    action: nullableTrimmed(120),
    host: nullableTrimmed(255),
    method: nullableTrimmed(32),
    path: nullableTrimmed(500),
    description: nullableTrimmed(500),
    enabled: z.boolean().optional(),
    priority: z.number().int().min(0).max(100_000).optional(),
  })
  .refine((value) => Object.keys(value).length > 0, {
    message: "At least one field must be provided",
  });

export type PolicyUpdateRequest = z.infer<typeof policyUpdateRequestSchema>;

export const policyReorderRequestSchema = z.object({
  ids: z.array(z.string().trim().min(1)).min(1),
});

export type PolicyReorderRequest = z.infer<typeof policyReorderRequestSchema>;

export interface PolicyDto {
  id: string;
  name: string;
  effect: PolicyEffect;
  target: string | null;
  connector: string | null;
  action: string | null;
  host: string | null;
  method: string | null;
  path: string | null;
  description: string | null;
  enabled: boolean;
  priority: number;
  createdAt: string;
  updatedAt: string;
}

export interface PolicyListResponse {
  policies: PolicyDto[];
}

export interface PolicyResponse {
  policy: PolicyDto;
}

export const APPROVAL_STATUSES = [
  "pending",
  "approved",
  "edited",
  "denied",
  "expired",
  "cancelled",
] as const;
export type ApprovalStatus = (typeof APPROVAL_STATUSES)[number];

export const APPROVAL_HISTORY_FILTERS = [
  "all",
  "pending",
  "resolved",
  "approved_once",
  "approved_task",
  "approved_site",
  "approved_always",
  "denied",
  "expired",
  "cancelled",
] as const;
export type ApprovalHistoryFilter =
  (typeof APPROVAL_HISTORY_FILTERS)[number];

export const APPROVAL_DECISION_KINDS = [
  "pending",
  "approved_once",
  "approved_task",
  "approved_site",
  "approved_always",
  "denied",
  "expired",
  "cancelled",
] as const;
export type ApprovalDecisionKind = (typeof APPROVAL_DECISION_KINDS)[number];

export const APPROVAL_ICON_KINDS = [
  "web",
  "gmail",
  "calendar",
  "mcp",
  "shell",
  "connector",
  "tool",
] as const;
export type ApprovalIconKind = (typeof APPROVAL_ICON_KINDS)[number];

export const APPROVAL_DECISIONS = ["approve", "edit_approve", "deny"] as const;
export type ApprovalDecisionAction = (typeof APPROVAL_DECISIONS)[number];

export const APPROVAL_DECISION_SCOPES = [
  "once",
  "task",
  "site",
  "always",
] as const;
export type ApprovalDecisionScope = (typeof APPROVAL_DECISION_SCOPES)[number];

export const APPROVAL_RISK_LEVELS = ["normal", "sensitive_write"] as const;
export type ApprovalRiskLevel = (typeof APPROVAL_RISK_LEVELS)[number];

export const SENSITIVE_WRITE_CATEGORIES = [
  "credential_fill",
  "protected_system_file",
  "email_send",
  "destructive_delete",
  "payment_submit",
] as const;
export type SensitiveWriteCategory =
  (typeof SENSITIVE_WRITE_CATEGORIES)[number];

export const approvalDecisionRequestSchema = z.discriminatedUnion("action", [
  z.object({
    action: z.literal("approve"),
    scope: z.enum(APPROVAL_DECISION_SCOPES).optional(),
    remember: z.boolean().optional(),
  }),
  z.object({
    action: z.literal("edit_approve"),
    params: z.record(z.string(), z.unknown()),
    scope: z.enum(APPROVAL_DECISION_SCOPES).optional(),
    remember: z.boolean().optional(),
  }),
  z.object({
    action: z.literal("deny"),
    feedback: z.string().trim().min(1, "Feedback is required when denying").max(2_000),
  }),
]);

export type ApprovalDecisionRequest = z.infer<
  typeof approvalDecisionRequestSchema
>;

export interface ApprovalDto {
  id: string;
  runId: string | null;
  threadId: string | null;
  toolCallId: string | null;
  toolName: string;
  actionKind: SentinelActionKind;
  target: string;
  method: string;
  path: string | null;
  params: Record<string, unknown>;
  editedParams: Record<string, unknown> | null;
  status: ApprovalStatus;
  decisionKind: ApprovalDecisionKind;
  decision: ApprovalDecisionKind;
  decisionScope: ApprovalDecisionScope;
  riskLevel: ApprovalRiskLevel;
  riskCategory: SensitiveWriteCategory | null;
  canAlwaysAllow: boolean;
  site: string | null;
  feedback: string | null;
  remember: boolean;
  policyId: string | null;
  policyRevoked: boolean;
  humanTitle: string;
  humanDescription: string;
  iconKind: ApprovalIconKind;
  createdAt: string;
  expiresAt: string;
  decidedAt: string | null;
}

export interface ApprovalListResponse {
  approvals: ApprovalDto[];
}

export interface ApprovalResponse {
  approval: ApprovalDto;
}

export interface ApprovalRevokeResponse {
  approval: ApprovalDto;
  policyId: string;
  revoked: boolean;
}

export const AUDIT_SOURCES = ["rule", "default", "security"] as const;
export type AuditSource = (typeof AUDIT_SOURCES)[number];

export interface AuditLogEntryDto {
  id: number;
  createdAt: string;
  threadId: string | null;
  runId: string | null;
  toolCallId: string | null;
  toolName: string | null;
  actionKind: SentinelActionKind;
  target: string;
  method: string;
  path: string | null;
  params: Record<string, unknown>;
  decision: PolicyEffect;
  source: AuditSource;
  policyId: string | null;
  policyName: string | null;
  reason: string;
  reasonCode: SentinelReasonCode | null;
  reasonParams: SentinelReasonParams | null;
  approvalId: string | null;
  approvalStatus: ApprovalStatus | null;
  approvalFeedback: string | null;
}

export interface AuditLogSummaryDto {
  total: number;
  allow: number;
  ask: number;
  deny: number;
  security: number;
  promptInjection: number;
}

export interface AuditLogListResponse {
  entries: AuditLogEntryDto[];
  total: number;
  summary?: AuditLogSummaryDto;
}

export interface PassthroughDomainDto {
  id: string;
  domain: string;
  description: string | null;
  enabled: boolean;
  createdAt: string;
  updatedAt: string;
}

export const passthroughDomainCreateRequestSchema = z.object({
  domain: z.string().trim().min(1, "Domain is required").max(255),
  description: nullableTrimmed(500),
  enabled: z.boolean().optional(),
});
export type PassthroughDomainCreateRequest = z.infer<
  typeof passthroughDomainCreateRequestSchema
>;

export const passthroughDomainUpdateRequestSchema = z
  .object({
    domain: z.string().trim().min(1).max(255).optional(),
    description: nullableTrimmed(500),
    enabled: z.boolean().optional(),
  })
  .refine((value) => Object.keys(value).length > 0, {
    message: "At least one field must be provided",
  });
export type PassthroughDomainUpdateRequest = z.infer<
  typeof passthroughDomainUpdateRequestSchema
>;

export interface PassthroughDomainListResponse {
  passthroughDomains: PassthroughDomainDto[];
}

export interface PassthroughDomainResponse {
  passthroughDomain: PassthroughDomainDto;
}

export const standInTokenCreateRequestSchema = z.object({
  label: z.string().trim().min(1, "Label is required").max(120),
  allowedHosts: z
    .array(z.string().trim().min(1).max(255))
    .min(1, "At least one allowed host is required"),
  allowedMethods: z
    .array(z.string().trim().min(1).max(16))
    .optional(),
  vaultScope: z.string().trim().min(1, "Vault scope is required").max(120),
  vaultName: z.string().trim().min(1, "Vault secret name is required").max(120),
});
export type StandInTokenCreateRequest = z.infer<
  typeof standInTokenCreateRequestSchema
>;

export interface StandInTokenDto {
  id: string;
  label: string;
  tokenPrefix: string;
  allowedHosts: string[];
  allowedMethods: string[] | null;
  vaultScope: string;
  vaultName: string;
  createdAt: string;
}

export interface StandInTokenCreatedDto extends StandInTokenDto {
  token: string;
}

export interface StandInTokenListResponse {
  standInTokens: StandInTokenDto[];
}

export interface StandInTokenResponse {
  standInToken: StandInTokenCreatedDto;
}

export const SENTINEL_PROXY_TOOL_NAME = "sentinel_proxy";
