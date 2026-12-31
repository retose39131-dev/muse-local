import type {
  ApprovalDecisionKind,
  ApprovalDecisionScope,
  ApprovalDto,
  ApprovalIconKind,
  ApprovalStatus,
  SentinelActionKind,
} from "@muse/shared";
import { approvalHumanDescription, approvalHumanTitle, type ApprovalRow } from "./approval-copy.js";
import { projectApprovalProvenance } from "./approval-provenance.js";
import { classifyActionRisk, normalizeAction, type SentinelAction } from "./policy.js";

export {
  approvalHumanDescription,
  approvalHumanTitle,
  type ApprovalRow,
} from "./approval-copy.js";

export function parseApprovalParams(
  raw: string | null,
): Record<string, unknown> | null {
  if (raw === null) return null;
  try {
    const parsed: unknown = JSON.parse(raw);
    if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
      return parsed as Record<string, unknown>;
    }
  } catch {
    // Ignore malformed payloads.
  }
  return {};
}

export function approvalIconKind(row: ApprovalRow): ApprovalIconKind {
  const target = row.target.toLowerCase();
  const toolName = row.toolName.toLowerCase();
  const method = row.method.toLowerCase();
  if (row.actionKind === "http") return "web";
  if (target.includes("gmail") || toolName.includes("gmail")) return "gmail";
  if (target.includes("calendar") || toolName.includes("calendar")) {
    return "calendar";
  }
  if (
    target.includes("mcp") ||
    toolName.startsWith("mcp_") ||
    toolName.startsWith("mcporter_")
  ) {
    return "mcp";
  }
  if (
    toolName.includes("sandbox_run_command") ||
    toolName.includes("shell") ||
    method.includes("shell") ||
    method.includes("exec")
  ) {
    return "shell";
  }
  if (row.actionKind === "tool") return "tool";
  return "connector";
}

export function resolveDecisionScope(row: ApprovalRow): ApprovalDecisionScope {
  const raw = row.decisionScope;
  if (raw === "once" || raw === "task" || raw === "site" || raw === "always") {
    return raw;
  }
  if (row.status === "approved" || row.status === "edited") {
    if (row.remember && row.policyId) return "always";
    if (row.remember) return "task";
  }
  return "once";
}

export function actionFromRow(
  row: ApprovalRow,
  params: Record<string, unknown>,
): SentinelAction {
  const kind = row.actionKind as SentinelActionKind;
  const method = row.method.toLowerCase();
  const target = row.target.toLowerCase();
  const access: "read" | "write" | undefined =
    kind === "tool" && target === "system_file"
      ? method.startsWith("read") || method.startsWith("list")
        ? "read"
        : "write"
      : undefined;
  return {
    kind,
    target: row.target,
    method: row.method,
    path: row.path,
    params,
    ...(access ? { access } : {}),
  };
}

export function approvalSite(
  row: ApprovalRow,
  params: Record<string, unknown>,
): string | null {
  const normalized = normalizeAction(actionFromRow(row, params));
  if (normalized.host) return normalized.host;
  const candidate = params.url;
  if (typeof candidate === "string") {
    try {
      return new URL(candidate).hostname.toLowerCase();
    } catch {
      return null;
    }
  }
  if (row.actionKind === "http" && row.target.trim()) {
    return row.target.trim().toLowerCase();
  }
  return null;
}

export function approvalDecisionKind(row: ApprovalRow): ApprovalDecisionKind {
  if (row.status === "pending") return "pending";
  if (row.status === "denied") return "denied";
  if (row.status === "expired") return "expired";
  if (row.status === "cancelled") return "cancelled";
  if (row.status === "approved" || row.status === "edited") {
    const scope = resolveDecisionScope(row);
    if (scope === "always") return "approved_always";
    if (scope === "site") return "approved_site";
    if (scope === "task") return "approved_task";
    return "approved_once";
  }
  return "pending";
}

export interface ApprovalDtoProjectionOptions {
  policyRevoked?: boolean;
}

export function projectApprovalDto(
  row: ApprovalRow,
  options: ApprovalDtoProjectionOptions = {},
): ApprovalDto {
  const params = parseApprovalParams(row.params) ?? {};
  const editedParams = parseApprovalParams(row.editedParams);
  const effectiveParams = editedParams ?? params;
  const iconKind = approvalIconKind(row);
  const decisionScope = resolveDecisionScope(row);
  const risk = classifyActionRisk(actionFromRow(row, effectiveParams));
  const decisionKind = approvalDecisionKind(row);
  return {
    id: row.id,
    runId: row.runId,
    threadId: row.threadId,
    toolCallId: row.toolCallId,
    toolName: row.toolName,
    actionKind: row.actionKind as SentinelActionKind,
    target: row.target,
    method: row.method,
    path: row.path,
    params,
    editedParams,
    status: row.status as ApprovalStatus,
    decisionKind,
    decision: decisionKind,
    decisionScope,
    riskLevel: risk.riskLevel,
    riskCategory: risk.category,
    canAlwaysAllow: risk.riskLevel !== "sensitive_write",
    site: approvalSite(row, effectiveParams),
    feedback: row.feedback,
    remember: row.remember,
    policyId: row.policyId,
    policyRevoked: options.policyRevoked ?? false,
    ...projectApprovalProvenance(row, effectiveParams),
    humanTitle: approvalHumanTitle(row, iconKind, effectiveParams),
    humanDescription: approvalHumanDescription(row, effectiveParams, iconKind),
    iconKind,
    createdAt: new Date(row.createdAt).toISOString(),
    expiresAt: new Date(row.expiresAt).toISOString(),
    decidedAt:
      row.decidedAt !== null ? new Date(row.decidedAt).toISOString() : null,
  };
}
