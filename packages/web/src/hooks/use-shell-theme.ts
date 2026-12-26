import { useCallback, useEffect, useState } from "react";
import {
  applyAccent,
  applyTheme,
  getInitialAccent,
  getInitialTheme,
  persistAccent,
  persistTheme,
  type AccentColor,
  type Theme,
} from "../lib/theme";

export function useShellTheme() {
  const [theme, setThemeState] = useState<Theme>(getInitialTheme);
  const [accent, setAccentState] = useState<AccentColor>(getInitialAccent);

  useEffect(() => {
    applyTheme(theme);
    if (theme !== "system" || typeof window === "undefined" || !window.matchMedia) {
      return;
    }
    const query = window.matchMedia("(prefers-color-scheme: dark)");
    const onChange = () => applyTheme("system");
    query.addEventListener("change", onChange);
    return () => query.removeEventListener("change", onChange);
  }, [theme]);

  useEffect(() => {
    applyAccent(accent);
  }, [accent]);

  const setTheme = useCallback((next: Theme) => {
    persistTheme(next);
    applyTheme(next);
    setThemeState(next);
  }, []);

  const setAccent = useCallback((next: AccentColor) => {
    persistAccent(next);
    applyAccent(next);
    setAccentState(next);
  }, []);

  return { theme, setTheme, accent, setAccent };
}
