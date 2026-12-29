import { parseDeepLink } from "./deep-link";
import type { ViewId } from "./navigation";
import type { SettingsTab } from "../components/settings/settings-modal";

export const LEGACY_SETTINGS_TABS: Readonly<Record<string, SettingsTab>> = {
  settings: "general",
  usage: "general",
  connectors: "connectors",
  memory: "data",
  routines: "notifications",
  sentinel: "permissions",
  permissions: "permissions",
};

const DIRECT_SHELL_VIEWS: ReadonlySet<ViewId> = new Set([
  "main",
  "library",
  "feed",
  "ideas",
  "goals",
]);

export interface ResolvedShellDeepLink {
  view: ViewId | null;
  settingsTab: SettingsTab | null;
  threadId: string | null;
  file: string | null;
}

export interface InitialShellNavigation {
  view: ViewId;
  settingsTab: SettingsTab | null;
  threadId: string;
  file: string | null;
}

/** Resolves a deep link URL into shell view, settings tab, thread, and file targets. */
export function resolveShellDeepLink(
  raw: string,
  base?: string,
): ResolvedShellDeepLink {
  const target = parseDeepLink(raw, base);
  let view: ViewId | null = target.threadId ? "main" : null;
  let settingsTab: SettingsTab | null = null;

  if (target.view) {
    if (DIRECT_SHELL_VIEWS.has(target.view)) {
      view = target.view;
    } else if (LEGACY_SETTINGS_TABS[target.view]) {
      settingsTab = LEGACY_SETTINGS_TABS[target.view] ?? "general";
    }
  }

  return {
    view,
    settingsTab,
    threadId: target.threadId,
    file: target.file,
  };
}

/** Derives initial shell navigation state from a browser URL. */
export function parseInitialShellNavigation(
  href = typeof window !== "undefined" ? window.location.href : "/",
  base?: string,
): InitialShellNavigation {
  const resolved = resolveShellDeepLink(href, base);
  return {
    view: resolved.file ? "library" : (resolved.view ?? "main"),
    settingsTab: resolved.file ? null : resolved.settingsTab,
    threadId: resolved.threadId ?? "main",
    file: resolved.file,
  };
}

/** Builds a relative URL with the `file` query parameter set or removed. */
export function buildFileQueryRelativeUrl(
  currentHref: string,
  path: string | null,
): string {
  const url = new URL(currentHref);
  if (path) url.searchParams.set("file", path);
  else url.searchParams.delete("file");
  return `${url.pathname}${url.search}${url.hash}`;
}

/** Checks whether the given URL currently carries a `file` query parameter. */
export function hasFileQueryParam(currentHref: string): boolean {
  try {
    return new URL(currentHref).searchParams.has("file");
  } catch {
    return false;
  }
}

/** Synchronizes the browser history `file` query parameter without adding an entry. */
export function syncWindowFileQuery(path: string | null): void {
  if (typeof window === "undefined") return;
  window.history.replaceState(
    {},
    "",
    buildFileQueryRelativeUrl(window.location.href, path),
  );
}

/** Extracts a deep link string from a `muse.navigate` postMessage payload. */
export function extractNavigateMessageDeepLink(data: unknown): string | null {
  if (!data || typeof data !== "object") return null;
  const payload = data as { type?: unknown; deepLink?: unknown };
  if (payload.type === "muse.navigate" && typeof payload.deepLink === "string") {
    return payload.deepLink;
  }
  return null;
}
