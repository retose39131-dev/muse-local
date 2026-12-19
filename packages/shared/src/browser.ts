import { z } from "zod";
import type { RunDto } from "./chat.js";

export const BROWSER_VNC_PATH = "/api/browser/vnc";

export interface BrowserTabDto {
  runId: string;
  threadId: string | null;
  url: string;
  title: string;
}

export const BROWSER_AVAILABILITIES = [
  "ready",
  "sandbox_not_configured",
  "sandbox_unreachable",
  "browser_unsupported",
  "browser_error",
] as const;
export type BrowserAvailability = (typeof BROWSER_AVAILABILITIES)[number];

export interface BrowserStateDto {
  available: boolean;
  availability?: BrowserAvailability;
  activeRunId: string | null;
  activeThreadId: string | null;
  url: string;
  title: string;
  takeoverLocked: boolean;
  takeoverThreadId: string | null;
  takeoverRunId: string | null;
  tabs: BrowserTabDto[];
  vncPath: string;
  detail?: string;
}

export const browserTakeoverRequestSchema = z
  .object({
    threadId: z.string().trim().min(1).max(120).optional(),
    runId: z.string().trim().min(1).max(120).optional(),
  })
  .default({});

export type BrowserTakeoverRequest = z.infer<
  typeof browserTakeoverRequestSchema
>;

export const browserReleaseRequestSchema = z
  .object({
    threadId: z.string().trim().min(1).max(120).optional(),
    runId: z.string().trim().min(1).max(120).optional(),
  })
  .default({});

export type BrowserReleaseRequest = z.infer<typeof browserReleaseRequestSchema>;

export interface BrowserStateResponse {
  browser: BrowserStateDto;
}

export interface BrowserTakeoverResponse {
  browser: BrowserStateDto;
  run: RunDto | null;
}

export interface BrowserReleaseResponse {
  browser: BrowserStateDto;
  run: RunDto | null;
  page: {
    url: string;
    title: string;
    text: string;
  } | null;
}

export const BROWSER_PERMISSION_KEYS = [
  "visit",
  "form",
  "download",
  "upload",
  "credentials",
] as const;
export type BrowserPermissionKey = (typeof BROWSER_PERMISSION_KEYS)[number];

export type BrowserPermissionEffect = "allow" | "ask" | "deny";

export type BrowserPermissionMatrix = Record<
  BrowserPermissionKey,
  BrowserPermissionEffect
>;

export const BROWSER_PERMISSION_DEFAULTS: BrowserPermissionMatrix = {
  visit: "allow",
  form: "ask",
  download: "allow",
  upload: "ask",
  credentials: "ask",
};

export const browserPermissionsUpdateRequestSchema = z
  .object({
    visit: z.enum(["allow", "ask", "deny"]).optional(),
    form: z.enum(["allow", "ask", "deny"]).optional(),
    download: z.enum(["allow", "ask", "deny"]).optional(),
    upload: z.enum(["allow", "ask", "deny"]).optional(),
    credentials: z.enum(["allow", "ask", "deny"]).optional(),
  })
  .refine((value) => Object.keys(value).length > 0, {
    message: "At least one browser permission must be provided",
  });

export type BrowserPermissionsUpdateRequest = z.infer<
  typeof browserPermissionsUpdateRequestSchema
>;

export interface BrowserPermissionsResponse {
  permissions: BrowserPermissionMatrix;
}

export const PERMISSION_PRESET_VALUES = ["partial", "always"] as const;
export type PermissionPresetValue = (typeof PERMISSION_PRESET_VALUES)[number];

export interface PermissionPresetsDto {
  connectorDefault: PermissionPresetValue;
  networkDefault: PermissionPresetValue;
}

export interface PermissionPresetsResponse {
  presets: PermissionPresetsDto;
}

export const permissionPresetsUpdateRequestSchema = z
  .object({
    connectorDefault: z.enum(PERMISSION_PRESET_VALUES).optional(),
    networkDefault: z.enum(PERMISSION_PRESET_VALUES).optional(),
  })
  .refine((value) => Object.keys(value).length > 0, {
    message: "At least one permission preset must be provided",
  });

export type PermissionPresetsUpdateRequest = z.infer<
  typeof permissionPresetsUpdateRequestSchema
>;

export const PERMISSION_OVERVIEW_GROUP_IDS = [
  "browser_permissions",
  "permission_presets",
  "connectors",
  "tool_policies",
  "websites",
  "spaces",
  "routines",
  "direct_network",
] as const;
export type PermissionOverviewGroupId =
  (typeof PERMISSION_OVERVIEW_GROUP_IDS)[number];

export const PERMISSION_OVERVIEW_ITEM_KINDS = [
  "browser",
  "preset",
  "connector",
  "mcp",
  "tool_policy",
  "website_policy",
  "space",
  "routine",
  "direct_network",
] as const;
export type PermissionOverviewItemKind =
  (typeof PERMISSION_OVERVIEW_ITEM_KINDS)[number];

export const PERMISSION_OVERVIEW_NAVIGATE_TABS = [
  "browser",
  "permissions",
  "connectors",
  "notifications",
  "library",
] as const;
export type PermissionOverviewNavigateTab =
  (typeof PERMISSION_OVERVIEW_NAVIGATE_TABS)[number];

export interface PermissionOverviewItem {
  id: string;
  name: string;
  detail: string | null;
  effect: BrowserPermissionEffect | null;
  kind?: PermissionOverviewItemKind;
  referenceId?: string;
  navigateTab?: PermissionOverviewNavigateTab;
  presetValue?: PermissionPresetValue;
  editable?: boolean;
}

export interface PermissionOverviewGroup {
  id: PermissionOverviewGroupId;
  count: number;
  items: PermissionOverviewItem[];
  description?: string;
}

export interface PermissionsOverviewResponse {
  groups: PermissionOverviewGroup[];
}

export interface BrowserClearCookiesResponse {
  cleared: true;
}

export interface PermissionsResetResponse {
  permissions: BrowserPermissionMatrix;
  presets: PermissionPresetsDto;
  policiesRemoved: number;
}
