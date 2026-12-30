import { useCallback, useEffect, useState } from "react";
import type { ArtifactDto } from "@muse/shared";
import { normalizeSystemFilePath } from "../lib/deep-link";
import type { ViewId } from "../lib/navigation";
import {
  extractNavigateMessageDeepLink,
  hasFileQueryParam,
  parseInitialShellNavigation,
  resolveShellDeepLink,
  syncWindowFileQuery,
} from "../lib/shell-routes";
import type { SettingsTab } from "../components/settings/settings-modal";
import type { LibraryFilter } from "./use-library";
import type { ThreadsController } from "./use-threads";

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
  const [initial] = useState(parseInitialShellNavigation);
  const [activeView, setActiveView] = useState<ViewId>(initial.view);
  const [activeThreadId, setActiveThreadId] = useState(initial.threadId);
  const [settingsOpen, setSettingsOpen] = useState(initial.settingsTab !== null);
  const [settingsTab, setSettingsTab] = useState<SettingsTab>(initial.settingsTab ?? "general");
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
  const [pendingSend, setPendingSend] = useState<{ id: number; threadId: string; text: string } | null>(null);
  const [pendingArtifact, setPendingArtifact] = useState<ArtifactDto | null>(null);
  const [pendingGoal, setPendingGoal] = useState<string | null>(null);
  const [pendingMemoryOpen, setPendingMemoryOpen] = useState(false);

  const clearSystemFile = useCallback(() => {
    setSystemFileOpen(false);
    setPendingSystemFile(null);
    if (typeof window !== "undefined" && hasFileQueryParam(window.location.href)) {
      syncWindowFileQuery(null);
    }
  }, []);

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
      syncWindowFileQuery(normalized);
      return true;
    },
    [onCloseAssistant, onCloseMobileSidebar],
  );

  const handleSystemDocumentChange = useCallback((path: string | null) => {
    setSystemFileOpen(Boolean(path));
    syncWindowFileQuery(path);
  }, []);

  const handleOpenFileHandled = useCallback(() => {
    setPendingSystemFile(null);
  }, []);

  const openArtifactFromPalette = useCallback(
    (artifact: ArtifactDto) => {
      const targetFilter: LibraryFilter =
        artifact.kind === "image" ? "images" : artifact.kind === "video" ? "videos"
        : artifact.kind === "audio" ? "podcasts" : "documents";
      setPendingArtifact(artifact);
      setActiveView("library");
      setLibraryFilter(targetFilter);
      clearSystemFile();
      setSettingsOpen(false);
      onCloseAssistant();
      onCloseMobileSidebar();
      setMenuOpen(false);
    },
    [clearSystemFile, onCloseAssistant, onCloseMobileSidebar],
  );
  const handleOpenArtifactHandled = useCallback(() => setPendingArtifact(null), []);
  const handleFocusGoalHandled = useCallback(() => setPendingGoal(null), []);
  const handleOpenMemoryManagerHandled = useCallback(() => setPendingMemoryOpen(false), []);

  const applyDeepLink = useCallback(
    (raw: string) => {
      const resolved = resolveShellDeepLink(raw);
      if (resolved.threadId) {
        setActiveThreadId(resolved.threadId);
      }
      if (resolved.file) {
        navigateToSystemFile(resolved.file);
      } else {
        if (resolved.view) setActiveView(resolved.view);
        if (resolved.settingsTab) {
          setSettingsTab(resolved.settingsTab);
          setSettingsOpen(true);
        }
        clearSystemFile();
      }
      onCloseMobileSidebar();
    },
    [clearSystemFile, navigateToSystemFile, onCloseMobileSidebar],
  );

  useEffect(() => {
    const onMessage = (event: MessageEvent) => {
      if (event.origin !== window.location.origin) return;
      const deepLink = extractNavigateMessageDeepLink(event.data);
      if (deepLink) applyDeepLink(deepLink);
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
    if (activeThreadId === "main" || threads.loading) return;
    if (!threads.threads.some((thread) => thread.id === activeThreadId)) {
      setActiveThreadId("main");
    }
  }, [activeThreadId, threads.loading, threads.threads]);

  useEffect(() => {
    if (activeView !== "library") clearSystemFile();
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
      else clearSystemFile();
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
