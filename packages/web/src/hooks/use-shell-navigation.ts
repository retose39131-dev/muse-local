import { useCallback, useEffect, useState } from "react";
import type { ArtifactDto } from "@muse/shared";
import { normalizeSystemFilePath, parseDeepLink } from "../lib/deep-link";
import type { ViewId } from "../lib/navigation";
import type { SettingsTab } from "../components/settings/settings-modal";
import type { LibraryFilter } from "./use-library";
import type { ThreadsController } from "./use-threads";

const LEGACY_SETTINGS_TABS: Record<string, SettingsTab> = {
  settings: "general",
  usage: "general",
  connectors: "connectors",
  memory: "data",
  routines: "notifications",
  sentinel: "permissions",
  permissions: "permissions",
};

function parseInitialNavigation() {
  const target = parseDeepLink(
    typeof window !== "undefined" ? window.location.href : "/",
  );
  let view: ViewId = "main";
  let settingsTab: SettingsTab | null = null;
  if (target.file) {
    view = "library";
  } else if (target.view) {
    if (target.view === "library") view = "library";
    else if (target.view === "main") view = "main";
    else if (
      target.view === "feed" ||
      target.view === "ideas" ||
      target.view === "goals"
    ) {
      view = target.view;
    } else if (LEGACY_SETTINGS_TABS[target.view]) {
      settingsTab = LEGACY_SETTINGS_TABS[target.view] ?? "general";
    }
  }
  return {
    view,
    settingsTab,
    threadId: target.threadId ?? "main",
    file: target.file,
  };
}

export interface UseShellNavigationOptions {
  threads: ThreadsController;
  onCloseAssistant: () => void;
  onCloseMobileSidebar: () => void;
}

export function useShellNavigation({
  threads,
  onCloseAssistant,
  onCloseMobileSidebar,
}: UseShellNavigationOptions) {
  const initial = parseInitialNavigation();
  const [activeView, setActiveView] = useState<ViewId>(initial.view);
  const [activeThreadId, setActiveThreadId] = useState(initial.threadId);
  const [settingsOpen, setSettingsOpen] = useState(initial.settingsTab !== null);
  const [settingsTab, setSettingsTab] = useState<SettingsTab>(
    initial.settingsTab ?? "general",
  );
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [shortcutsOpen, setShortcutsOpen] = useState(false);
  const [diagnosticsOpen, setDiagnosticsOpen] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const [libraryFilter, setLibraryFilter] = useState<LibraryFilter>(
    initial.file ? "system" : "web",
  );
  const [librarySearch, setLibrarySearch] = useState("");
  const [pendingSystemFile, setPendingSystemFile] = useState<string | null>(
    initial.file,
  );
  const [systemFileOpen, setSystemFileOpen] = useState(Boolean(initial.file));
  const [pendingSend, setPendingSend] = useState<{
    id: number;
    threadId: string;
    text: string;
  } | null>(null);
  const [pendingArtifact, setPendingArtifact] = useState<ArtifactDto | null>(
    null,
  );
  const [pendingGoal, setPendingGoal] = useState<string | null>(null);
  const [pendingMemoryOpen, setPendingMemoryOpen] = useState(false);

  const syncFileQuery = useCallback((path: string | null) => {
    if (typeof window === "undefined") return;
    const url = new URL(window.location.href);
    if (path) url.searchParams.set("file", path);
    else url.searchParams.delete("file");
    window.history.replaceState(
      {},
      "",
      `${url.pathname}${url.search}${url.hash}`,
    );
  }, []);

  const clearSystemFile = useCallback(() => {
    setSystemFileOpen(false);
    setPendingSystemFile(null);
    if (
      typeof window !== "undefined" &&
      new URL(window.location.href).searchParams.has("file")
    ) {
      syncFileQuery(null);
    }
  }, [syncFileQuery]);

  const navigateToSystemFile = useCallback(
    (rawPath: string) => {
      const normalized = normalizeSystemFilePath(rawPath);
      if (!normalized) return false;
      setActiveView("library");
      setLibraryFilter("system");
      setPendingSystemFile(normalized);
      setSystemFileOpen(true);
      setSettingsOpen(false);
      onCloseAssistant();
      onCloseMobileSidebar();
      setMenuOpen(false);
      syncFileQuery(normalized);
      return true;
    },
    [onCloseAssistant, onCloseMobileSidebar, syncFileQuery],
  );

  const handleSystemDocumentChange = useCallback(
    (path: string | null) => {
      setSystemFileOpen(Boolean(path));
      syncFileQuery(path);
    },
    [syncFileQuery],
  );

  const handleOpenFileHandled = useCallback(() => {
    setPendingSystemFile(null);
  }, []);

  const openArtifactFromPalette = useCallback(
    (artifact: ArtifactDto) => {
      setPendingArtifact(artifact);
      setActiveView("library");
      setLibraryFilter("all");
      clearSystemFile();
      setSettingsOpen(false);
      onCloseAssistant();
      onCloseMobileSidebar();
      setMenuOpen(false);
    },
    [clearSystemFile, onCloseAssistant, onCloseMobileSidebar],
  );

  const handleOpenArtifactHandled = useCallback(() => {
    setPendingArtifact(null);
  }, []);

  const handleFocusGoalHandled = useCallback(() => {
    setPendingGoal(null);
  }, []);

  const handleOpenMemoryManagerHandled = useCallback(() => {
    setPendingMemoryOpen(false);
  }, []);

  const applyDeepLink = useCallback(
    (raw: string) => {
      const target = parseDeepLink(raw);
      if (target.threadId) {
        setActiveThreadId(target.threadId);
        setActiveView("main");
      }
      if (target.file) {
        navigateToSystemFile(target.file);
      } else if (target.view) {
        if (target.view === "library") {
          setActiveView("library");
        } else if (target.view === "main") {
          setActiveView("main");
        } else if (
          target.view === "feed" ||
          target.view === "ideas" ||
          target.view === "goals"
        ) {
          setActiveView(target.view);
        } else if (LEGACY_SETTINGS_TABS[target.view]) {
          setSettingsTab(LEGACY_SETTINGS_TABS[target.view] ?? "general");
          setSettingsOpen(true);
        }
      }
      if (!target.file) clearSystemFile();
      onCloseMobileSidebar();
    },
    [clearSystemFile, navigateToSystemFile, onCloseMobileSidebar],
  );

  useEffect(() => {
    const onMessage = (event: MessageEvent) => {
      const data = event.data as { type?: string; deepLink?: string } | null;
      if (data?.type === "muse.navigate" && typeof data.deepLink === "string") {
        applyDeepLink(data.deepLink);
      }
    };
    const onPopState = () => applyDeepLink(window.location.href);
    window.addEventListener("message", onMessage);
    window.addEventListener("popstate", onPopState);
    return () => {
      window.removeEventListener("message", onMessage);
      window.removeEventListener("popstate", onPopState);
    };
  }, [applyDeepLink]);

  useEffect(() => {
    if (activeThreadId === "main") return;
    if (threads.loading) return;
    if (!threads.threads.some((thread) => thread.id === activeThreadId)) {
      setActiveThreadId("main");
    }
  }, [activeThreadId, threads.loading, threads.threads]);

  useEffect(() => {
    if (activeView === "library") return;
    clearSystemFile();
  }, [activeView, clearSystemFile]);

  const openSettings = useCallback((tab: SettingsTab = "general") => {
    setSettingsTab(tab);
    setSettingsOpen(true);
    setMenuOpen(false);
  }, []);

  const closeSettings = useCallback(() => {
    setSettingsOpen(false);
    window.dispatchEvent(new CustomEvent("muse-settings-closed"));
  }, []);

  const selectView = useCallback(
    (view: ViewId) => {
      setActiveView(view);
      if (view === "library") setLibraryFilter("web");
      if (view !== "library") clearSystemFile();
      onCloseMobileSidebar();
      setMenuOpen(false);
    },
    [clearSystemFile, onCloseMobileSidebar],
  );

  const handleSelectThread = useCallback(
    (threadId: string) => {
      setActiveThreadId(threadId);
      setActiveView("main");
      onCloseMobileSidebar();
    },
    [onCloseMobileSidebar],
  );

  const sendPrompt = useCallback(
    (text: string, threadId?: string) => {
      const targetThread = threadId ?? "main";
      setActiveThreadId(targetThread);
      setActiveView("main");
      setSettingsOpen(false);
      onCloseMobileSidebar();
      onCloseAssistant();
      setPendingSend({
        id: Date.now() + Math.random(),
        threadId: targetThread,
        text,
      });
    },
    [onCloseAssistant, onCloseMobileSidebar],
  );

  const handlePendingSendConsumed = useCallback(() => {
    setPendingSend(null);
  }, []);

  return {
    activeView,
    setActiveView,
    activeThreadId,
    setActiveThreadId,
    settingsOpen,
    setSettingsOpen,
    settingsTab,
    setSettingsTab,
    paletteOpen,
    setPaletteOpen,
    shortcutsOpen,
    setShortcutsOpen,
    diagnosticsOpen,
    setDiagnosticsOpen,
    menuOpen,
    setMenuOpen,
    libraryFilter,
    setLibraryFilter,
    librarySearch,
    setLibrarySearch,
    pendingSystemFile,
    systemFileOpen,
    pendingSend,
    pendingArtifact,
    pendingGoal,
    setPendingGoal,
    pendingMemoryOpen,
    setPendingMemoryOpen,
    clearSystemFile,
    navigateToSystemFile,
    handleSystemDocumentChange,
    handleOpenFileHandled,
    openArtifactFromPalette,
    handleOpenArtifactHandled,
    handleFocusGoalHandled,
    handleOpenMemoryManagerHandled,
    applyDeepLink,
    openSettings,
    closeSettings,
    selectView,
    handleSelectThread,
    sendPrompt,
    handlePendingSendConsumed,
  };
}
