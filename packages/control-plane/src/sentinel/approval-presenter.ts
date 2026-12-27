import {
  normalizeSystemFileName,
  type ApprovalDecisionKind,
  type ApprovalDecisionScope,
  type ApprovalDto,
  type ApprovalIconKind,
  type ApprovalStatus,
  type SentinelActionKind,
} from "@muse/shared";
import type { sentinelApprovals } from "../db/schema.js";
import {
  classifyActionRisk,
  normalizeAction,
  type SentinelAction,
} from "./policy.js";

export type ApprovalRow = typeof sentinelApprovals.$inferSelect;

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

function truncateText(value: string, maxLength: number): string {
  const collapsed = value.replace(/\s+/g, " ").trim();
  if (collapsed.length <= maxLength) return collapsed;
  return `${collapsed.slice(0, maxLength - 1)}…`;
}

function systemFilePath(
  row: ApprovalRow,
  params: Record<string, unknown>,
): string {
  for (const key of ["path", "name", "file", "fileName"]) {
    const value = params[key];
    if (typeof value === "string" && value.trim().length > 0) {
      return normalizeSystemFileName(value) ?? value.trim();
    }
  }
  const stored = row.path?.trim();
  if (stored) return normalizeSystemFileName(stored) ?? stored;
  return row.toolName;
}

function isSystemFileApproval(row: ApprovalRow): boolean {
  return (
    row.toolName === "update_system_file" ||
    (row.actionKind === "tool" && row.target === "system_file")
  );
}

export function approvalHumanTitle(
  row: ApprovalRow,
  iconKind: ApprovalIconKind,
  params: Record<string, unknown>,
): string {
  const target = row.target;
  const lowerTarget = target.toLowerCase();
  const method = row.method.toLowerCase();
  if (row.actionKind === "http") {
    return `把信息分享给 ${target}`;
  }
  if (row.actionKind === "tool" && method === "browser_fill_credential") {
    return "使用安全凭证填写登录表单";
  }
  if (row.actionKind === "connector") {
    if (iconKind === "gmail") {
      if (method.includes("send")) return "用 Gmail 发送邮件";
      if (method.includes("draft")) return "在 Gmail 中保存草稿";
      if (method.includes("delete") || method.includes("trash")) {
        return "删除 Gmail 邮件";
      }
      return "读取 Gmail 邮件";
    }
    if (iconKind === "calendar") {
      if (method.includes("create")) return "在日历中创建日程";
      if (method.includes("update") || method.includes("edit")) {
        return "修改日历日程";
      }
      if (method.includes("delete")) return "删除日历日程";
      return "读取日历";
    }
    if (iconKind === "mcp") {
      return `调用 MCP 工具 ${row.toolName}`;
    }
    return `允许 Muse 使用 ${lowerTarget}`;
  }
  if (row.actionKind === "tool") {
    if (isSystemFileApproval(row)) {
      return `修改核心系统文件 ${systemFilePath(row, params)}`;
    }
    if (iconKind === "shell") return "在沙箱终端运行命令";
    if (iconKind === "mcp") return `调用 MCP 工具 ${row.toolName}`;
    return `运行工具 ${row.toolName}`;
  }
  return `允许 Muse 执行 ${row.method}`;
}

export function approvalHumanDescription(
  row: ApprovalRow,
  params: Record<string, unknown>,
  iconKind: ApprovalIconKind,
): string {
  const stringParam = (key: string): string | null =>
    typeof params[key] === "string" && params[key].trim().length > 0
      ? params[key].trim()
      : null;
  if (row.actionKind === "http") {
    return `Phoenix 想要向 ${row.target}${row.path ?? ""} 发送 ${row.method} 请求。`;
  }
  if (row.actionKind === "connector") {
    if (iconKind === "gmail") {
      const to = stringParam("to") ?? stringParam("recipient");
      const subject = stringParam("subject") ?? stringParam("query");
      const parts = [`Phoenix 想要使用 Gmail ${row.method}`];
      if (to) parts.push(`，收件人：${to}`);
      if (subject) parts.push(`，主题：${truncateText(subject, 120)}`);
      return `${parts.join("")}。`;
    }
    if (iconKind === "calendar") {
      const summary =
        stringParam("summary") ?? stringParam("title") ?? stringParam("query");
      return summary
        ? `Phoenix 想要使用日历 ${row.method}，主题：${truncateText(summary, 120)}。`
        : `Phoenix 想要使用日历 ${row.method}。`;
    }
    if (iconKind === "mcp") {
      return `Phoenix 想要调用 MCP 工具 ${row.toolName}。`;
    }
    return `Phoenix 想要使用连接器 ${row.target} 执行 ${row.method}。`;
  }
  if (row.actionKind === "tool") {
    if (row.method.toLowerCase() === "browser_fill_credential") {
      const credentialName = stringParam("credentialName");
      const credentialHost = stringParam("credentialHost");
      const username = stringParam("username");
      const target = [
        credentialName ? `「${credentialName}」` : "",
        credentialHost ? `（${credentialHost}）` : "",
        username ? ` 账号 ${username}` : "",
      ].join("");
      return `Phoenix 想要使用安全存储中的网站凭证${target}自动填写账号与密码。明文密码不会进入模型上下文或沙箱文件，Sentinel 会先校验当前页面域名与凭证网址一致。`;
    }
    if (isSystemFileApproval(row)) {
      const file = systemFilePath(row, params);
      const mode = stringParam("mode") ?? "replace";
      const content = stringParam("content");
      const preview = content ? truncateText(content, 160) : null;
      const suffix = preview ? ` 内容预览：${preview}` : "";
      return `Phoenix 想要以 ${mode} 方式修改核心系统文件 ${file}。该文件定义代理的人格、身份或行为边界，修改后将立即影响后续所有任务。${suffix}`;
    }
    if (iconKind === "shell") {
      const command = stringParam("command");
      return command
        ? `Phoenix 想要在沙箱终端执行命令：${truncateText(command, 160)}。`
        : "Phoenix 想要在沙箱终端执行命令。";
    }
    return `Phoenix 想要调用工具 ${row.toolName}。`;
  }
  return `Phoenix 想要执行 ${row.method}（目标 ${row.target}）。`;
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
    humanTitle: approvalHumanTitle(row, iconKind, effectiveParams),
    humanDescription: approvalHumanDescription(
      row,
      effectiveParams,
      iconKind,
    ),
    iconKind,
    createdAt: new Date(row.createdAt).toISOString(),
    expiresAt: new Date(row.expiresAt).toISOString(),
    decidedAt:
      row.decidedAt !== null ? new Date(row.decidedAt).toISOString() : null,
  };
}
