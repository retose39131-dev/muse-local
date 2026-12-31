import {
  PROTECTED_SYSTEM_FILE_NAMES,
  normalizeSystemFileName,
  type BrowserPermissionKey,
  type SensitiveWriteCategory,
} from "@muse/shared";
import {
  normalizeAction,
  type NormalizedAction,
  type SentinelAction,
} from "./policy-matching.js";

export { classifyConnectorAccess } from "./policy-matching.js";

export interface ActionRisk {
  riskLevel: "normal" | "sensitive_write";
  category: SensitiveWriteCategory | null;
}

export function systemFileNameFromParams(params: Record<string, unknown>): string {
  for (const key of ["path", "name", "file", "fileName"]) {
    const value = params[key];
    if (typeof value === "string" && value.trim().length > 0) {
      return normalizeSystemFileName(value) ?? value.trim();
    }
  }
  return "";
}

const PROTECTED_SYSTEM_FILES = new Set<string>(PROTECTED_SYSTEM_FILE_NAMES);

export function isProtectedSystemFileName(file: string): boolean {
  return PROTECTED_SYSTEM_FILES.has(file);
}

export function classifyNormalizedRisk(action: NormalizedAction): ActionRisk {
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
    if (isProtectedSystemFileName(file)) {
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
      /(^|_)(delete|remove|destroy|trash|purge)(_|$)/.test(method)) ||
    (action.kind === "tool" && target === "forget" && method === "forget_confirm")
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
    name === "browser_close_tab" ||
    name === "browser_browse" ||
    name === "browser_deep_research"
  ) {
    return "visit";
  }
  return null;
}
