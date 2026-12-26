import { useEffect } from "react";
import type { ViewId } from "../lib/navigation";

export interface UseShellShortcutsOptions {
  toggleSidebar: () => void;
  focusComposer: () => void;
  paletteOpen: boolean;
  setPaletteOpen: (update: boolean | ((value: boolean) => boolean)) => void;
  settingsOpen: boolean;
  setSettingsOpen: (update: boolean | ((value: boolean) => boolean)) => void;
  shortcutsOpen: boolean;
  setShortcutsOpen: (update: boolean | ((value: boolean) => boolean)) => void;
  diagnosticsOpen: boolean;
  setDiagnosticsOpen: (update: boolean | ((value: boolean) => boolean)) => void;
  menuOpen: boolean;
  setMenuOpen: (value: boolean) => void;
  setActiveView: (view: ViewId) => void;
  setActiveThreadId: (threadId: string) => void;
}

export function useShellShortcuts({
  toggleSidebar,
  focusComposer,
  paletteOpen,
  setPaletteOpen,
  settingsOpen,
  setSettingsOpen,
  shortcutsOpen,
  setShortcutsOpen,
  diagnosticsOpen,
  setDiagnosticsOpen,
  menuOpen,
  setMenuOpen,
  setActiveView,
  setActiveThreadId,
}: UseShellShortcutsOptions) {
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      const mod = event.metaKey || event.ctrlKey;
      if (mod && event.key.toLowerCase() === "b") {
        event.preventDefault();
        toggleSidebar();
        return;
      }
      if (mod && event.key.toLowerCase() === "k") {
        event.preventDefault();
        setPaletteOpen((value) => !value);
        return;
      }
      if (mod && event.key === ",") {
        event.preventDefault();
        setSettingsOpen((value) => !value);
        return;
      }
      if (mod && event.key === "/") {
        event.preventDefault();
        setShortcutsOpen((value) => !value);
        return;
      }
      if (mod && event.key.toLowerCase() === "j") {
        event.preventDefault();
        setActiveView("main");
        setActiveThreadId("main");
        setSettingsOpen(false);
        setPaletteOpen(false);
        return;
      }
      if (event.key === "Escape" && event.defaultPrevented) return;
      if (event.shiftKey && event.key === "Escape") {
        event.preventDefault();
        focusComposer();
        return;
      }
      if (event.key === "Escape") {
        if (paletteOpen) {
          setPaletteOpen(false);
          return;
        }
        if (settingsOpen) {
          setSettingsOpen(false);
          return;
        }
        if (shortcutsOpen) {
          setShortcutsOpen(false);
          return;
        }
        if (diagnosticsOpen) {
          setDiagnosticsOpen(false);
          return;
        }
        if (menuOpen) {
          setMenuOpen(false);
          return;
        }
        window.dispatchEvent(new CustomEvent("muse-stop-streaming"));
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [
    diagnosticsOpen,
    focusComposer,
    menuOpen,
    paletteOpen,
    setActiveThreadId,
    setActiveView,
    setDiagnosticsOpen,
    setMenuOpen,
    setPaletteOpen,
    setSettingsOpen,
    setShortcutsOpen,
    settingsOpen,
    shortcutsOpen,
    toggleSidebar,
  ]);
}
