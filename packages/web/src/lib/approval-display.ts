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
} {
  switch (status) {
    case "pending":
      return { label: "Pending approval", tone: "warning" };
    case "approved":
      return { label: "Approved", tone: "success" };
    case "edited":
      return { label: "Edited & approved", tone: "success" };
    case "denied":
      return { label: "Denied", tone: "danger" };
    case "expired":
      return { label: "Expired", tone: "neutral" };
    case "cancelled":
      return { label: "Cancelled", tone: "neutral" };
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
    if (
      approval.sourceKind === "routine" ||
      approval.sourceKind === "event_hook"
    ) {
      return t("Allow Muse to access the web for this scheduled task?");
    }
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

function appendLocalizedSource(
  approval: ApprovalDto,
  text: string,
  t: Translate,
): string {
  const isScheduled =
    approval.sourceKind === "routine" || approval.sourceKind === "event_hook";
  if (!isScheduled || !approval.sourceName) return text;
  if (text.includes(approval.sourceName)) return text;
  return `${text} ${t('This request comes from scheduled task "{name}".', {
    name: approval.sourceName,
  })}`;
}

export function resolveApprovalDescription(
  approval: ApprovalDto,
  t: Translate,
  locale: Locale = getLocale(),
): string {
  if (shouldKeepBackendCopy(approval.humanDescription, locale)) {
    return approval.humanDescription;
  }
  return appendLocalizedSource(
    approval,
    fallbackApprovalDescription(approval, t),
    t,
  );
}

function fallbackApprovalDescription(
  approval: ApprovalDto,
  t: Translate,
): string {
  const params = approval.editedParams ?? approval.params;
  const method = approval.method.toLowerCase();
  if (approval.actionKind === "http") {
    return t("Muse wants to send a {method} request to {target}{path}.", {
      method: approval.method,
      target: approval.target,
      path: approval.path ?? "",
    });
  }
  if (approval.iconKind === "gmail") {
    const to = readParamString(params, "to") ?? readParamString(params, "recipient");
    const subject = readParamString(params, "subject");
    if (to && subject) {
      return t("Muse wants to use Gmail ({method}) to {to}, subject \"{subject}\".", {
        method: approval.method,
        to,
        subject,
      });
    }
    if (to) {
      return t("Muse wants to use Gmail ({method}) to {to}.", {
        method: approval.method,
        to,
      });
    }
    if (subject) {
      return t("Muse wants to use Gmail ({method}), subject \"{subject}\".", {
        method: approval.method,
        subject,
      });
    }
    return t("Muse wants to use Gmail ({method}).", { method: approval.method });
  }
  if (approval.iconKind === "calendar") {
    const summary = readParamString(params, "summary") ?? readParamString(params, "title");
    return summary
      ? t("Muse wants to use Calendar ({method}) for \"{summary}\".", {
          method: approval.method,
          summary,
        })
      : t("Muse wants to use Calendar ({method}).", { method: approval.method });
  }
  if (approval.toolName === "browser_fill_credential" || method === "browser_fill_credential") {
    const host =
      readParamString(params, "credentialHost") ??
      approval.site ??
      approval.target;
    return t(
      "Muse wants to fill saved login credentials for {host}. Passwords stay outside the model context and Sandbox files.",
      { host },
    );
  }
  if (method === "browser_download") {
    const savePath = readParamString(params, "savePath");
    return savePath
      ? t("Muse wants to download a file via the browser to {savePath}.", { savePath })
      : t("Muse wants to download a file via the browser into Sandbox downloads/.");
  }
  if (method === "browser_upload") {
    return t("Muse wants to upload workspace files via the browser.");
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
    return t(
      "Muse wants to modify core System File {path}. Changes take effect immediately for future Runs.",
      { path: filePath },
    );
  }
  if (approval.iconKind === "shell") {
    const command = readParamString(params, "command");
    return command
      ? t("Muse wants to run a Sandbox terminal command: {command}.", { command })
      : t("Muse wants to run a command in the Sandbox terminal.");
  }
  if (approval.iconKind === "mcp") {
    return t("Muse wants to invoke MCP tool {tool}.", {
      tool: approval.toolName || approval.method,
    });
  }
  if (approval.actionKind === "connector") {
    return t("Muse wants to use connector {target} ({method}).", {
      target: approval.target,
      method: approval.method,
    });
  }
  return t("{title} ({target}).", {
    title: localizedActionTitle(approval, t),
    target: approval.target,
  });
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
