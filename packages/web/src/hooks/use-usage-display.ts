import { useCallback, useState } from "react";

export const USAGE_DISPLAY_STORAGE_KEY = "muse.usageDisplay";

function readUsageDisplay(): boolean {
  if (typeof window === "undefined") return false;
  try {
    const stored = window.localStorage.getItem(USAGE_DISPLAY_STORAGE_KEY);
    return stored === "on" || stored === "true";
  } catch {
    return false;
  }
}

export interface UsageDisplayPreference {
  enabled: boolean;
  setEnabled: (enabled: boolean) => void;
  toggle: () => void;
}

/**
 * Persists the Owner's per-device choice to show assistant token usage lines.
 * Defaults to off.
 */
export function useUsageDisplay(): UsageDisplayPreference {
  const [enabled, setEnabledState] = useState(readUsageDisplay);

  const setEnabled = useCallback((next: boolean) => {
    setEnabledState(next);
    if (typeof window === "undefined") return;
    try {
      window.localStorage.setItem(
        USAGE_DISPLAY_STORAGE_KEY,
        next ? "on" : "off",
      );
    } catch {
      // Storage can be unavailable in hardened browser contexts.
    }
  }, []);

  const toggle = useCallback(() => {
    setEnabled(!enabled);
  }, [enabled, setEnabled]);

  return { enabled, setEnabled, toggle };
}
