import type {
  BrowserPermissionEffect,
  ConnectorServiceId,
  McpServerDto,
  PermissionOverviewGroupId,
  PermissionOverviewItem,
} from "@muse/shared";
import type { Translate } from "../../../lib/i18n";
import type { SentinelPolicyPrefill } from "../../views/sentinel-view";

export type PermissionDetailId = Exclude<
  PermissionOverviewGroupId,
  "browser_permissions" | "permission_presets" | "tool_policies"
>;

export type PolicyEditorTarget = "connectors" | "websites";

export type ConnectorPermissionTarget =
  | { kind: "mcp"; serverId: string; name: string }
  | { kind: "google"; service: ConnectorServiceId; name: string };

export function parsePermissionEffect(
  value: string,
): BrowserPermissionEffect | null {
  if (value === "allow" || value === "ask" || value === "deny") return value;
  return null;
}

export function connectorTargetFromItem(
  item: PermissionOverviewItem,
): ConnectorPermissionTarget | null {
  if (item.editable) return null;
  if (item.kind === "mcp" && item.referenceId) {
    return { kind: "mcp", serverId: item.referenceId, name: item.name };
  }
  if (
    item.kind === "connector" &&
    (item.referenceId === "gmail" || item.referenceId === "calendar")
  ) {
    return { kind: "google", service: item.referenceId, name: item.name };
  }
  return null;
}

export function connectorTargetTitle(
  t: Translate,
  target: ConnectorPermissionTarget,
): string {
  if (target.kind === "google" && target.service === "calendar") {
    return t("Google Calendar");
  }
  return target.name;
}

export function overviewItemName(
  t: Translate,
  item: PermissionOverviewItem,
): string {
  if (item.kind === "connector" && item.referenceId === "calendar") {
    return t("Google Calendar");
  }
  return item.name;
}

export function formatToolCount(t: Translate, count: number): string {
  return count === 1
    ? t("{count} tool", { count })
    : t("{count} tools", { count });
}

export function mcpServerStatusLabel(
  t: Translate,
  server: Pick<McpServerDto, "status" | "enabled">,
): string {
  if (!server.enabled) return t("Disabled");
  switch (server.status) {
    case "connected":
      return t("Connected");
    case "error":
      return t("Connection error");
    case "starting":
      return t("Connecting");
    default:
      return t("Disconnected");
  }
}

export function mcpServerStatusTone(
  server: Pick<McpServerDto, "status" | "enabled">,
): "success" | "warning" | "danger" | "neutral" {
  if (!server.enabled) return "neutral";
  switch (server.status) {
    case "connected":
      return "success";
    case "error":
      return "danger";
    case "starting":
      return "warning";
    default:
      return "neutral";
  }
}

function translateMcpSegment(t: Translate, segment: string): string {
  switch (segment) {
    case "Connected":
      return t("Connected");
    case "Disconnected":
      return t("Disconnected");
    case "Disabled":
      return t("Disabled");
    case "Connecting":
      return t("Connecting");
    case "Connection error":
      return t("Connection error");
    case "All allow":
      return t("All allow");
    case "All ask":
      return t("All ask");
    case "All deny":
      return t("All deny");
  }
  const toolMatch = /^(\d+)\s+tools?$/.exec(segment);
  if (toolMatch) {
    return formatToolCount(t, Number(toolMatch[1]));
  }
  const allowMatch = /^(\d+)\s+allow$/.exec(segment);
  if (allowMatch) {
    return t("{count} allow", { count: Number(allowMatch[1]) });
  }
  const askMatch = /^(\d+)\s+ask$/.exec(segment);
  if (askMatch) {
    return t("{count} ask", { count: Number(askMatch[1]) });
  }
  const denyMatch = /^(\d+)\s+deny$/.exec(segment);
  if (denyMatch) {
    return t("{count} deny", { count: Number(denyMatch[1]) });
  }
  return segment;
}

export type PolicyEditorState =
  | { target: PolicyEditorTarget; prefill: SentinelPolicyPrefill }
  | { target: "sentinel"; prefill: null };

export function policyEditorPageProps(
  t: Translate,
  editor: PolicyEditorState,
): {
  title: string;
  prefill: SentinelPolicyPrefill | null;
  testId: string;
  backTestId: string;
} {
  if (editor.target === "sentinel") {
    return {
      title: t("Audit log & policy simulator"),
      prefill: null,
      testId: "permissions-sentinel-page",
      backTestId: "permissions-sentinel-back",
    };
  }
  const title =
    editor.prefill.mode === "edit"
      ? t("Edit policy")
      : editor.target === "websites"
        ? t("New website policy")
        : t("New tool policy");
  return {
    title,
    prefill: editor.prefill,
    testId: "permissions-policy-editor",
    backTestId: "permissions-editor-back",
  };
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
  t: Translate,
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
    case "Preset: Always ask":
      return t("Preset: Always ask");
  }
  const readWriteMatch =
    /^Read:\s*(Allow|Ask|Deny)\s*·\s*Write:\s*(Allow|Ask|Deny)$/.exec(
      item.detail,
    );
  if (readWriteMatch) {
    const readEffect = parsePermissionEffect(readWriteMatch[1]!.toLowerCase());
    const writeEffect = parsePermissionEffect(
      readWriteMatch[2]!.toLowerCase(),
    );
    if (readEffect && writeEffect) {
      return t("Read: {read} · Write: {write}", {
        read: effectLabel(t, readEffect),
        write: effectLabel(t, writeEffect),
      });
    }
  }
  if (item.kind === "mcp") {
    return item.detail
      .split(" · ")
      .map((segment) => translateMcpSegment(t, segment))
      .join(" · ");
  }
  return item.detail;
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
  t: Translate,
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
  t: Translate,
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
