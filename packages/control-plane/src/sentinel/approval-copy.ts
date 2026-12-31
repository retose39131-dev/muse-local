import {
  normalizeSystemFileName,
  type ApprovalIconKind,
} from "@muse/shared";
import type { sentinelApprovals } from "../db/schema.js";

export type ApprovalRow = typeof sentinelApprovals.$inferSelect;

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

function slugToken(value: string): string {
  return value.trim().toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_+|_+$/g, "");
}

function parseMcpToolLabel(toolName: string, method: string): {
  server: string | null;
  tool: string;
} {
  const cleanTool = toolName.trim();
  const cleanMethod = method.trim();
  if (cleanTool.startsWith("mcp_") && cleanMethod) {
    const sluggedMethod = slugToken(cleanMethod);
    const suffix = `_${sluggedMethod}`;
    const lowerTool = cleanTool.toLowerCase();
    if (sluggedMethod && lowerTool.endsWith(suffix) && cleanTool.length > 4 + suffix.length) {
      return {
        server: cleanTool.slice(4, cleanTool.length - suffix.length),
        tool: cleanMethod,
      };
    }
  }
  return { server: null, tool: cleanMethod || cleanTool };
}

function summarizeMcpParams(params: Record<string, unknown>): string | null {
  const keys = [
    "action",
    "op",
    "operation",
    "title",
    "path",
    "hpath",
    "query",
    "stmt",
    "sql",
    "id",
    "notebook",
    "name",
  ];
  const parts: string[] = [];
  for (const key of keys) {
    const value = params[key];
    if (typeof value === "string" && value.trim()) {
      parts.push(`${key}: ${truncateText(value, 48)}`);
    } else if (typeof value === "number" && Number.isFinite(value)) {
      parts.push(`${key}: ${String(value)}`);
    }
    if (parts.length >= 3) break;
  }
  return parts.length > 0 ? parts.join(" · ") : null;
}

function pickActionVerb(params: Record<string, unknown>): string | null {
  for (const key of ["action", "op", "operation"]) {
    const value = params[key];
    if (typeof value === "string" && value.trim()) return value.trim();
  }
  return null;
}

function readStringParam(
  params: Record<string, unknown>,
  key: string,
): string | null {
  const value = params[key];
  return typeof value === "string" && value.trim().length > 0
    ? value.trim()
    : null;
}

function pickUploadPaths(
  row: ApprovalRow,
  params: Record<string, unknown>,
): string[] {
  if (Array.isArray(params.paths)) {
    const items = params.paths
      .filter((entry): entry is string => typeof entry === "string" && entry.trim().length > 0)
      .map((entry) => entry.trim());
    if (items.length > 0) return items;
  }
  const stored = row.path?.trim();
  if (stored) {
    return stored
      .split(",")
      .map((entry) => entry.trim())
      .filter(Boolean);
  }
  return [];
}

function browserTransferTitle(
  method: string,
  row: ApprovalRow,
  params: Record<string, unknown>,
): string | null {
  if (method === "browser_download") {
    const savePath = readStringParam(params, "savePath");
    const url = readStringParam(params, "url") ?? (row.path?.trim() || null);
    if (savePath) {
      return `浏览器下载文件：${truncateText(savePath, 64)} (Download)`;
    }
    if (url) {
      return `浏览器下载文件：${truncateText(url, 64)} (Download)`;
    }
    return "通过浏览器下载文件 (Browser Download)";
  }
  if (method === "browser_upload") {
    const paths = pickUploadPaths(row, params);
    if (paths.length === 1) {
      return `浏览器上传工作区文件：${truncateText(paths[0]!, 64)} (Upload)`;
    }
    if (paths.length > 1) {
      return `浏览器上传工作区文件：${truncateText(paths[0]!, 40)} 等 ${paths.length} 个文件 (Upload)`;
    }
    return "通过浏览器上传工作区文件 (Browser Upload)";
  }
  return null;
}

function browserTransferDescription(
  method: string,
  row: ApprovalRow,
  params: Record<string, unknown>,
): string | null {
  if (method === "browser_download") {
    const url = readStringParam(params, "url");
    const ref = readStringParam(params, "ref");
    const selector = readStringParam(params, "selector");
    const savePath = readStringParam(params, "savePath");
    const source = url
      ? `来源 ${truncateText(url, 140)}`
      : ref
        ? `触发元素 ${ref}`
        : selector
          ? `触发选择器 ${truncateText(selector, 80)}`
          : null;
    const destination = savePath
      ? `保存到沙箱工作区 ${truncateText(savePath, 120)}`
      : "保存到沙箱工作区 downloads/ 目录";
    return `Muse 想要通过浏览器下载文件（Download）${source ? `，${source}` : ""}，${destination}。`;
  }
  if (method === "browser_upload") {
    const paths = pickUploadPaths(row, params);
    const ref = readStringParam(params, "ref");
    const selector = readStringParam(params, "selector");
    const target = ref
      ? `到页面元素 ${ref}`
      : selector
        ? `到页面选择器 ${truncateText(selector, 80)}`
        : "到当前网页";
    const fileList = paths.map((item) => truncateText(item, 80)).join("、");
    return `Muse 想要将沙箱工作区文件（Upload）${fileList ? `「${fileList}」` : ""}上传${target}。请确认不包含敏感信息后再授权。`;
  }
  return null;
}

function isScheduledSource(row: ApprovalRow): boolean {
  return row.sourceKind === "routine" || row.sourceKind === "event_hook";
}

function appendScheduledAttribution(row: ApprovalRow, text: string): string {
  const sourceName = row.sourceName?.trim();
  if (!isScheduledSource(row) || !sourceName) return text;
  if (text.includes(sourceName)) return text;
  return `${text} 该请求来自预定任务“${sourceName}”。`;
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
    if (isScheduledSource(row)) {
      return "允许 Muse 访问网页来完成这项定时任务？";
    }
    return `把信息分享给 ${target}`;
  }
  if (row.actionKind === "tool" && method === "browser_fill_credential") {
    return "使用安全凭证填写登录表单";
  }
  if (row.actionKind === "tool") {
    const transferTitle = browserTransferTitle(method, row, params);
    if (transferTitle) return transferTitle;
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
      const { server, tool } = parseMcpToolLabel(row.toolName, row.method);
      const actionParam = pickActionVerb(params);
      if (!server && !actionParam) return `调用 MCP 工具 ${row.toolName}`;
      const base = server ? `${server} · ${tool}` : row.toolName;
      return actionParam ? `使用 ${base}（${actionParam}）` : `使用 ${base}`;
    }
    return `允许 Muse 使用 ${lowerTarget}`;
  }
  if (row.actionKind === "tool") {
    if (lowerTarget === "forget" && method === "forget_confirm") {
      const planId =
        readStringParam(params, "planId") ??
        readStringParam(params, "id") ??
        (row.path?.trim() || null);
      return planId
        ? `确认永久遗忘清理计划（${truncateText(planId, 48)}）`
        : "确认执行永久遗忘清理计划";
    }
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
  return appendScheduledAttribution(
    row,
    baseApprovalHumanDescription(row, params, iconKind),
  );
}

function baseApprovalHumanDescription(
  row: ApprovalRow,
  params: Record<string, unknown>,
  iconKind: ApprovalIconKind,
): string {
  const stringParam = (key: string): string | null => readStringParam(params, key);
  if (row.actionKind === "http") {
    return `Muse 想要向 ${row.target}${row.path ?? ""} 发送 ${row.method} 请求。`;
  }
  if (row.actionKind === "connector") {
    if (iconKind === "gmail") {
      const to = stringParam("to") ?? stringParam("recipient");
      const subject = stringParam("subject") ?? stringParam("query");
      const parts = [`Muse 想要使用 Gmail ${row.method}`];
      if (to) parts.push(`，收件人：${to}`);
      if (subject) parts.push(`，主题：${truncateText(subject, 120)}`);
      return `${parts.join("")}。`;
    }
    if (iconKind === "calendar") {
      const summary =
        stringParam("summary") ?? stringParam("title") ?? stringParam("query");
      return summary
        ? `Muse 想要使用日历 ${row.method}，主题：${truncateText(summary, 120)}。`
        : `Muse 想要使用日历 ${row.method}。`;
    }
    if (iconKind === "mcp") {
      const { server, tool } = parseMcpToolLabel(row.toolName, row.method);
      const detail = summarizeMcpParams(params);
      if (!server && !detail) return `Muse 想要调用 MCP 工具 ${row.toolName}。`;
      const label = server ? `${server} 的 ${tool}` : row.toolName;
      return detail
        ? `Muse 想要调用 ${label}（${detail}）。`
        : `Muse 想要调用 ${label}。`;
    }
    return `Muse 想要使用连接器 ${row.target} 执行 ${row.method}。`;
  }
  if (row.actionKind === "tool") {
    const transferDesc = browserTransferDescription(
      row.method.toLowerCase(),
      row,
      params,
    );
    if (transferDesc) return transferDesc;
    if (row.method.toLowerCase() === "browser_fill_credential") {
      const credentialName = stringParam("credentialName");
      const credentialHost = stringParam("credentialHost");
      const username = stringParam("username");
      const target = [
        credentialName ? `「${credentialName}」` : "",
        credentialHost ? `（${credentialHost}）` : "",
        username ? ` 账号 ${username}` : "",
      ].join("");
      return `Muse 想要使用安全存储中的网站凭证${target}自动填写账号与密码。明文密码不会进入模型上下文或沙箱文件，Sentinel 会先校验当前页面域名与凭证网址一致。`;
    }
    if (
      row.target.toLowerCase() === "forget" &&
      row.method.toLowerCase() === "forget_confirm"
    ) {
      const planId =
        stringParam("planId") ??
        stringParam("id") ??
        (row.path?.trim() || null);
      const count =
        typeof params.expectedTotalCount === "number" &&
        Number.isInteger(params.expectedTotalCount)
          ? params.expectedTotalCount
          : null;
      const planPart = planId ? `「${truncateText(planId, 64)}」` : "";
      const countPart = count !== null ? `（共 ${count} 条已锁定目标）` : "";
      return `Muse 想要执行遗忘清理计划${planPart}${countPart}，永久删除该计划中已锁定的跨领域记录。此操作不可撤销，请确认计划范围后再批准。`;
    }
    if (isSystemFileApproval(row)) {
      const file = systemFilePath(row, params);
      const mode = stringParam("mode") ?? "replace";
      const content = stringParam("content");
      const preview = content ? truncateText(content, 160) : null;
      const suffix = preview ? ` 内容预览：${preview}` : "";
      return `Muse 想要以 ${mode} 方式修改核心系统文件 ${file}。该文件定义代理的人格、身份或行为边界，修改后将立即影响后续所有任务。${suffix}`;
    }
    if (iconKind === "shell") {
      const command = stringParam("command");
      return command
        ? `Muse 想要在沙箱终端执行命令：${truncateText(command, 160)}。`
        : "Muse 想要在沙箱终端执行命令。";
    }
    return `Muse 想要调用工具 ${row.toolName}。`;
  }
  return `Muse 想要执行 ${row.method}（目标 ${row.target}）。`;
}
