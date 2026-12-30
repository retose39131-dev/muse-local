import type { ApprovalDto, SensitiveWriteCategory } from "@muse/shared";
import type { BadgeTone } from "../components/ui/badge";
import { getLocale, type Locale } from "./i18n";

export type Translate = (
  key: string,
  vars?: Record<string, string | number>,
) => string;

export type RiskRow = { key: string; label: string; value: string };

const CJK_RE = /[\u3400-\u9fff\uf900-\ufaff]/;

export function statusStyle(status: ApprovalDto["status"]): {
  label: string;
  tone: BadgeTone;
  className: string;
} {
  switch (status) {
    case "pending":
      return {
        label: "Pending approval",
        tone: "warning",
        className:
          "border-[color-mix(in_srgb,var(--text-warning)_25%,transparent)] bg-[color-mix(in_srgb,var(--text-warning)_10%,transparent)] text-text-warning",
      };
    case "approved":
      return {
        label: "Approved",
        tone: "success",
        className: "border-transparent bg-status-success-tint text-text-success",
      };
    case "edited":
      return {
        label: "Edited & approved",
        tone: "success",
        className: "border-transparent bg-status-success-tint text-text-success",
      };
    case "denied":
      return {
        label: "Denied",
        tone: "danger",
        className:
          "border-[color-mix(in_srgb,var(--text-destructive)_25%,transparent)] bg-[color-mix(in_srgb,var(--text-destructive)_10%,transparent)] text-text-destructive",
      };
    case "expired":
      return {
        label: "Expired",
        tone: "neutral",
        className: "border-fill-divider bg-fill-secondary text-text-secondary",
      };
    case "cancelled":
      return {
        label: "Cancelled",
        tone: "neutral",
        className: "border-fill-divider bg-fill-secondary text-text-secondary",
      };
  }
}

export const RISK_CATEGORY_LABELS: Record<SensitiveWriteCategory, string> = {
  credential_fill: "Credential fill",
  protected_system_file: "Protected System File change",
  email_send: "Email send",
  destructive_delete: "Destructive delete",
  payment_submit: "Checkout or payment submission",
};

export function riskDetailRows(
  approval: ApprovalDto,
  t: Translate,
): Array<{ key: string; label: string; value: string }> {
  const params = approval.editedParams ?? approval.params;
  const rows: Array<{ key: string; label: string; value: string }> = [];
  const add = (key: string, label: string, value: unknown) => {
    if (typeof value === "string" && value.trim()) {
      rows.push({ key, label, value: value.trim() });
    }
  };
  const site = approval.site ?? approval.target;
  if (site) rows.push({ key: "site-target", label: t("Site / Target"), value: site });
  add("site", t("Site"), params.url);
  add("recipient", t("Recipient"), params.to ?? params.recipient);
  add("subject", t("Subject"), params.subject);
  add("resource", t("Resource"), params.path ?? params.name ?? params.file ?? params.fileName);
  add("credential", t("Credential"), params.credentialName ?? params.credentialId);
  add("username", t("Username"), params.username);
  return rows;
}

function readParamString(
  params: Record<string, unknown>,
  key: string,
): string | null {
  const value = params[key];
  if (typeof value === "string" && value.trim()) return value.trim();
  if (typeof value === "number" && Number.isFinite(value)) return String(value);
  return null;
}

function localizedActionTitle(approval: ApprovalDto, t: Translate): string {
  const method = approval.method.toLowerCase();
  const params = approval.editedParams ?? approval.params;
  if (approval.toolName === "browser_fill_credential" || method === "browser_fill_credential") {
    return t("Fill login with saved credential");
  }
  if (method === "browser_download") return t("Download file via browser");
  if (method === "browser_upload") return t("Upload workspace files via browser");
  if (approval.target === "gmail" || approval.iconKind === "gmail") {
    if (method.includes("send")) return t("Send email with Muse");
    if (method.includes("draft")) return t("Save Gmail draft");
    if (method.includes("delete") || method.includes("trash")) {
      return t("Delete Gmail message");
    }
    return t("Read Gmail messages");
  }
  if (approval.iconKind === "calendar") {
    if (method.includes("create")) return t("Create calendar event");
    if (method.includes("update") || method.includes("edit")) {
      return t("Update calendar event");
    }
    if (method.includes("delete")) return t("Delete calendar event");
    return t("Read calendar");
  }
  if (
    approval.toolName === "update_system_file" ||
    (approval.actionKind === "tool" && approval.target === "system_file")
  ) {
    const filePath =
      readParamString(params, "path") ??
      readParamString(params, "name") ??
      approval.path ??
      approval.toolName;
    return t("Update core System File {path}", { path: filePath });
  }
  if (approval.iconKind === "shell") return t("Run command in Sandbox terminal");
  if (approval.iconKind === "mcp") {
    return t("Run MCP tool {tool}", { tool: approval.toolName || approval.method });
  }
  if (approval.actionKind === "connector") {
    return t("Allow Muse to use {target}", { target: approval.target });
  }
  if (approval.actionKind === "http") {
    return t("Allow access to {target}", { target: approval.target });
  }
  if (approval.actionKind === "tool" && approval.toolName) {
    return t("Run tool {tool}", { tool: approval.toolName });
  }
  return t("Allow Muse to run this action");
}

function shouldKeepBackendCopy(text: string | null | undefined, locale: Locale): boolean {
  if (!text || !text.trim()) return false;
  return locale !== "en" || !CJK_RE.test(text);
}

export function resolveApprovalTitle(
  approval: ApprovalDto,
  isCompact: boolean,
  t: Translate,
  locale: Locale = getLocale(),
): string {
  const actionTitle = localizedActionTitle(approval, t);
  if (!isCompact) return actionTitle;
  return shouldKeepBackendCopy(approval.humanTitle, locale)
    ? approval.humanTitle
    : actionTitle;
}

export function resolveApprovalDescription(
  approval: ApprovalDto,
  t: Translate,
  locale: Locale = getLocale(),
): string {
  if (shouldKeepBackendCopy(approval.humanDescription, locale)) {
    return approval.humanDescription;
  }
  const params = approval.editedParams ?? approval.params;
  const method = approval.method.toLowerCase();
  if (approval.actionKind === "http") {
    return `Muse wants to send a ${approval.method} request to ${approval.target}${approval.path ?? ""}.`;
  }
  if (approval.iconKind === "gmail") {
    const to = readParamString(params, "to") ?? readParamString(params, "recipient");
    const subject = readParamString(params, "subject");
    const details = [to ? `to ${to}` : null, subject ? `subject "${subject}"` : null]
      .filter(Boolean)
      .join(", ");
    return details
      ? `Muse wants to use Gmail (${approval.method}) ${details}.`
      : `Muse wants to use Gmail (${approval.method}).`;
  }
  if (approval.iconKind === "calendar") {
    const summary = readParamString(params, "summary") ?? readParamString(params, "title");
    return summary
      ? `Muse wants to use Calendar (${approval.method}) for "${summary}".`
      : `Muse wants to use Calendar (${approval.method}).`;
  }
  if (approval.toolName === "browser_fill_credential" || method === "browser_fill_credential") {
    const host =
      readParamString(params, "credentialHost") ??
      approval.site ??
      approval.target;
    return `Muse wants to fill saved login credentials for ${host}. Passwords stay outside the model context and Sandbox files.`;
  }
  if (method === "browser_download") {
    const savePath = readParamString(params, "savePath");
    return savePath
      ? `Muse wants to download a file via the browser to ${savePath}.`
      : "Muse wants to download a file via the browser into Sandbox downloads/.";
  }
  if (method === "browser_upload") {
    return "Muse wants to upload workspace files via the browser.";
  }
  if (
    approval.toolName === "update_system_file" ||
    (approval.actionKind === "tool" && approval.target === "system_file")
  ) {
    const filePath =
      readParamString(params, "path") ??
      readParamString(params, "name") ??
      approval.path ??
      approval.toolName;
    return `Muse wants to modify core System File ${filePath}. Changes take effect immediately for future Runs.`;
  }
  if (approval.iconKind === "shell") {
    const command = readParamString(params, "command");
    return command
      ? `Muse wants to run a Sandbox terminal command: ${command}.`
      : "Muse wants to run a command in the Sandbox terminal.";
  }
  if (approval.iconKind === "mcp") {
    return `Muse wants to invoke MCP tool ${approval.toolName || approval.method}.`;
  }
  if (approval.actionKind === "connector") {
    return `Muse wants to use connector ${approval.target} (${approval.method}).`;
  }
  return `${localizedActionTitle(approval, t)} (${approval.target}).`;
}

export function compactApprovalSummary(
  approval: ApprovalDto,
  t: Translate = (key) => key,
  locale: Locale = getLocale(),
): string {
  const params = approval.editedParams ?? approval.params;
  const read = (key: string): string | null => readParamString(params, key);
  const recipient = read("to") ?? read("recipient");
  const subject = read("subject");
  const parts = [recipient, subject].filter((part): part is string => Boolean(part));
  if (parts.length > 0) return parts.join(" · ");
  if (approval.iconKind === "mcp") {
    const mcpParts: string[] = [];
    for (const key of ["action", "op", "operation", "title", "path", "hpath", "query", "stmt", "sql", "id", "notebook", "name"]) {
      const val = read(key);
      if (val) {
        mcpParts.push(`${key}: ${val.length > 48 ? `${val.slice(0, 47)}…` : val}`);
        if (mcpParts.length >= 3) break;
      }
    }
    if (mcpParts.length > 0) return mcpParts.join(" · ");
  }
  const resource =
    read("path") ?? read("name") ?? read("file") ?? read("fileName") ?? read("command");
  const site = approval.site ?? approval.target;
  if (resource) return site && !site.startsWith("mcp:") ? `${site} · ${resource}` : resource;
  const description = resolveApprovalDescription(approval, t, locale);
  if (description) return description;
  return site ?? resolveApprovalTitle(approval, true, t, locale);
}
