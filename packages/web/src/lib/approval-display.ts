import type { ApprovalDto, SensitiveWriteCategory } from "@muse/shared";

export type Translate = (
  key: string,
  vars?: Record<string, string | number>,
) => string;

export type RiskRow = { key: string; label: string; value: string };

export function statusStyle(status: ApprovalDto["status"]): {
  label: string;
  className: string;
} {
  switch (status) {
    case "pending":
      return {
        label: "Pending approval",
        className:
          "border-[color-mix(in_srgb,var(--text-warning)_25%,transparent)] bg-[color-mix(in_srgb,var(--text-warning)_10%,transparent)] text-text-warning",
      };
    case "approved":
      return {
        label: "Approved",
        className: "border-transparent bg-status-success-tint text-text-success",
      };
    case "edited":
      return {
        label: "Edited & approved",
        className: "border-transparent bg-status-success-tint text-text-success",
      };
    case "denied":
      return {
        label: "Denied",
        className:
          "border-[color-mix(in_srgb,var(--text-destructive)_25%,transparent)] bg-[color-mix(in_srgb,var(--text-destructive)_10%,transparent)] text-text-destructive",
      };
    case "expired":
      return {
        label: "Expired",
        className: "border-fill-divider bg-fill-secondary text-text-secondary",
      };
    case "cancelled":
      return {
        label: "Cancelled",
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

export function compactApprovalSummary(approval: ApprovalDto): string {
  const params = approval.editedParams ?? approval.params;
  const read = (key: string): string | null => {
    const value = params[key];
    return typeof value === "string" && value.trim() ? value.trim() : null;
  };
  const recipient = read("to") ?? read("recipient");
  const subject = read("subject");
  const parts = [recipient, subject].filter((part): part is string => Boolean(part));
  if (parts.length > 0) return parts.join(" · ");
  const resource =
    read("path") ?? read("name") ?? read("file") ?? read("fileName");
  const site = approval.site ?? approval.target;
  if (resource) return site ? `${site} · ${resource}` : resource;
  if (approval.humanDescription) return approval.humanDescription;
  return site ?? approval.humanTitle;
}
