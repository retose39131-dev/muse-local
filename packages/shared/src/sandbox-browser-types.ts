export const SANDBOX_MAX_BROWSER_SELECTOR_LENGTH = 2_000;
export const SANDBOX_MAX_BROWSER_VALUE_LENGTH = 20_000;
export const SANDBOX_DEFAULT_BROWSER_TIMEOUT_MS = 15_000;
export const SANDBOX_DEFAULT_BROWSER_IDLE_TIMEOUT_MS = 5 * 60_000;
export const SANDBOX_MAX_BROWSER_TIMEOUT_MS = 60_000;

export const SANDBOX_BROWSER_REF_PATTERN = /^(?:\[?ref=)?e\d+\]?$/i;

export function normalizeBrowserRef(raw: string): string {
  const match = /^(?:\[?ref=)?(e\d+)\]?$/i.exec(raw.trim());
  if (!match) {
    throw new Error("Invalid browser element ref");
  }
  return match[1]!.toLowerCase();
}

export const SANDBOX_BROWSER_A11Y_STATE_KEYS = [
  "active",
  "checked",
  "disabled",
  "expanded",
  "invalid",
  "level",
  "pressed",
  "required",
  "selected",
] as const;
export type SandboxBrowserA11yStateKey =
  (typeof SANDBOX_BROWSER_A11Y_STATE_KEYS)[number];
export type SandboxBrowserA11yStateValue = boolean | number;

export interface SandboxBrowserA11yNode {
  role: string;
  name: string | null;
  value: string | null;
  ref: string | null;
  states: Partial<
    Record<SandboxBrowserA11yStateKey, SandboxBrowserA11yStateValue>
  >;
  children: SandboxBrowserA11yNode[];
}

export interface SandboxBrowserA11ySnapshot {
  nodes: SandboxBrowserA11yNode[];
  text: string;
}

export interface SandboxBrowserSnapshotResult {
  runId: string;
  url: string;
  title: string;
  text: string;
  status: number | null;
  accessibility?: SandboxBrowserA11ySnapshot;
}

export interface SandboxBrowserScreenshotResult {
  path: string;
  mimeType: "image/png";
  bytes: number;
  url: string;
  title: string;
}

export interface SandboxBrowserTabState {
  runId: string;
  url: string;
  title: string;
}

export interface SandboxBrowserStateResult {
  available: boolean;
  activeRunId: string | null;
  url: string;
  title: string;
  takeoverLocked: boolean;
  tabs: SandboxBrowserTabState[];
}

export interface SandboxBrowserTakeoverLockResult {
  locked: boolean;
  state: SandboxBrowserStateResult;
}

export interface SandboxBrowserTakeoverReleaseResult {
  locked: boolean;
  page: SandboxBrowserSnapshotResult | null;
  state: SandboxBrowserStateResult;
}

export interface SandboxBrowserCloseTabResult {
  runId: string;
  closed: boolean;
}

export interface SandboxBrowserTabsResult {
  action: "list" | "switch" | "close";
  activeRunId: string | null;
  tabs: SandboxBrowserTabState[];
  snapshot: SandboxBrowserSnapshotResult | null;
}

export interface SandboxBrowserThumbnailResult {
  runId: string;
  url: string;
  title: string;
  mimeType: "image/jpeg";
  base64: string;
}

export interface SandboxBrowserClearCookiesResult {
  cleared: true;
  closed: boolean;
}
