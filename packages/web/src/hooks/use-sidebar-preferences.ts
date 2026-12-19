import { useCallback, useState } from "react";

export const KEEP_PANEL_STORAGE_KEY = "muse.sidebar.keepPanelOpen";
export const SHOW_ARCHIVED_STORAGE_KEY = "muse.sidebar.showArchived";

function readBool(key: string, fallback = false): boolean {
  if (typeof window === "undefined") return fallback;
  try {
    const value = window.localStorage.getItem(key);
    if (value === "true") return true;
    if (value === "false") return false;
  } catch {
    // Storage can be unavailable in hardened browser contexts.
  }
  return fallback;
}

function writeBool(key: string, value: boolean): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(key, String(value));
  } catch {
    // Ignore storage failures.
  }
}

export interface SidebarPreferences {
  keepPanelOpen: boolean;
  setKeepPanelOpen: (value: boolean) => void;
  showArchived: boolean;
  setShowArchived: (value: boolean) => void;
}

/**
 * Persists the pinned Side Chat panel and archived-list preferences.
 */
export function useSidebarPreferences(): SidebarPreferences {
  const [keepPanelOpen, setKeepPanelOpenState] = useState(() =>
    readBool(KEEP_PANEL_STORAGE_KEY),
  );
  const [showArchived, setShowArchivedState] = useState(() =>
    readBool(SHOW_ARCHIVED_STORAGE_KEY),
  );

  const setKeepPanelOpen = useCallback((value: boolean) => {
    writeBool(KEEP_PANEL_STORAGE_KEY, value);
    setKeepPanelOpenState(value);
  }, []);

  const setShowArchived = useCallback((value: boolean) => {
    writeBool(SHOW_ARCHIVED_STORAGE_KEY, value);
    setShowArchivedState(value);
  }, []);

  return { keepPanelOpen, setKeepPanelOpen, showArchived, setShowArchived };
}
