import type {
  BrowserPermissionEffect,
  PermissionOverviewGroupId,
  PermissionOverviewItem,
} from "@muse/shared";
import type { SentinelPolicyPrefill } from "../../views/sentinel-view";

export type PermissionDetailId = Exclude<
  PermissionOverviewGroupId,
  "browser_permissions" | "permission_presets" | "tool_policies"
>;

export type PolicyEditorTarget = "connectors" | "websites";

export interface PolicyEditorState {
  target: PolicyEditorTarget;
  prefill: SentinelPolicyPrefill;
}

export interface PermissionNotice {
  kind: "ok" | "error";
  text: string;
}

export interface PermissionManagementRow {
  id: PermissionDetailId;
  label: string;
  count: number;
}

export interface PermissionManagementCounts {
  connectors: number;
  websites: number;
  spaces: number;
  routines: number;
  directNetwork: number;
}

export function overviewItemDetail(
  t: (text: string) => string,
  item: PermissionOverviewItem,
): string | null {
  if (!item.detail) return null;
  switch (item.detail) {
    case "Open pages and read their content inside the Sandbox browser.":
      return t("Open pages and read their content inside the Sandbox browser.");
    case "Submit forms, place orders or send messages on a page.":
      return t("Submit forms, place orders or send messages on a page.");
    case "Download remote files into the Sandbox workspace.":
      return t("Download remote files into the Sandbox workspace.");
    case "Upload workspace files to a website.":
      return t("Upload workspace files to a website.");
    case "Fill passwords or payment details. Takeover is always recommended.":
      return t(
        "Fill passwords or payment details. Takeover is always recommended.",
      );
    case "Ask before some actions":
      return t("Ask before some actions");
    case "Always ask":
      return t("Always ask");
    case "Custom override":
      return t("Custom override");
    case "Default permission":
      return t("Default permission");
    case "Preset: Always ask":
      return t("Preset: Always ask");
    default:
      return item.detail;
  }
}

export function overviewEffectTone(
  effect: BrowserPermissionEffect,
): "success" | "warning" | "danger" {
  switch (effect) {
    case "allow":
      return "success";
    case "ask":
      return "warning";
    case "deny":
      return "danger";
  }
}

export function effectLabel(
  t: (text: string) => string,
  effect: BrowserPermissionEffect,
): string {
  switch (effect) {
    case "allow":
      return t("Allow");
    case "ask":
      return t("Ask");
    case "deny":
      return t("Deny");
  }
}

export function buildManagementRows(
  t: (text: string) => string,
  counts: PermissionManagementCounts,
): PermissionManagementRow[] {
  return [
    {
      id: "connectors",
      label: t("Connectors"),
      count: counts.connectors,
    },
    {
      id: "websites",
      label: t("Websites"),
      count: counts.websites,
    },
    {
      id: "spaces",
      label: t("Spaces"),
      count: counts.spaces,
    },
    {
      id: "routines",
      label: t("Scheduled tasks"),
      count: counts.routines,
    },
    {
      id: "direct_network",
      label: t("Direct network protocol"),
      count: counts.directNetwork,
    },
  ];
}
