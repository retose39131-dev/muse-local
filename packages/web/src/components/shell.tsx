import { useCallback, useEffect, useRef, useState } from "react";
import { Monitor } from "lucide-react";
import type { SessionResponse } from "@muse/shared";
import { useActiveThreadRead } from "../hooks/use-active-thread-read";
import { useApprovalAlerts } from "../hooks/use-approval-alerts";
import { useMediaQuery } from "../hooks/use-media-query";
import { useShellNavigation } from "../hooks/use-shell-navigation";
import { useShellShortcuts } from "../hooks/use-shell-shortcuts";
import { useShellStatus } from "../hooks/use-shell-status";
import { useShellTheme } from "../hooks/use-shell-theme";
import { useSidebarPreferences } from "../hooks/use-sidebar-preferences";
import { useThreads } from "../hooks/use-threads";
import { useI18n } from "../lib/i18n";
import type { ViewId } from "../lib/navigation";
import { cn } from "../lib/utils";
import { queueRoutineEditDraft } from "../lib/routine-edit-draft";
import { AssistantAvatar } from "./assistant-avatar";
import { AssistantDrawer } from "./assistant-drawer";
import { CommandPalette } from "./command-palette";
import { FloatingAssistantAvatar } from "./common/floating-assistant-avatar";
import { ShellDiagnosticsModal } from "./shell/shell-diagnostics-modal";
import { ShellMobileBottomNav, ShellMobileHeader } from "./shell/shell-mobile-chrome";
import { ShellRail } from "./shell/shell-rail";
import { ShellViewRouter } from "./shell/shell-view-router";
import { ShortcutsModal } from "./shortcuts-modal";
import { SettingsModal } from "./settings/settings-modal";
import { Sidebar } from "./sidebar";
import { TooltipProvider } from "./ui/tooltip";

interface ShellProps {
  session: SessionResponse;
  onSignOut: () => Promise<void>;
}

function localizedHeading(view: ViewId, t: (s: string) => string): string {
  switch (view) {
    case "main":
      return t("Main Chat");
    case "feed":
      return t("Feed");
    case "ideas":
      return t("Ideas");
    case "goals":
      return t("Goals");
    case "library":
      return t("Library");
    default:
      return t("Main Chat");
  }
}

export function Shell({ session, onSignOut }: ShellProps) {
  const { t, locale } = useI18n();
  const isMobile = useMediaQuery("(max-width: 767px)");
  const { theme, setTheme, accent, setAccent } = useShellTheme();
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const sidebarPrefs = useSidebarPreferences();
  const [mobileSidebarOpen, setMobileSidebarOpen] = useState(false);
  const [assistantOpen, setAssistantOpen] = useState(false);
  const [drawerTabRequest, setDrawerTabRequest] = useState<{
    tab: 0 | 1 | 2 | 3;
    nonce: number;
  } | null>(null);
  const { assistantStatus, setAssistantStatus, overview, liveStatusPhrase } =
    useShellStatus(locale);
  const [browserOpenNonce, setBrowserOpenNonce] = useState(0);
  const [browserDockVisible, setBrowserDockVisible] = useState(false);
  const [composerFocused, setComposerFocused] = useState(false);
  const mainScrollRef = useRef<HTMLElement | null>(null);
  const threads = useThreads();
  const closeAssistant = useCallback(() => setAssistantOpen(false), []);
  const closeMobileSidebar = useCallback(() => setMobileSidebarOpen(false), []);
  const navigation = useShellNavigation({
    threads,
    onCloseAssistant: closeAssistant,
    onCloseMobileSidebar: closeMobileSidebar,
  });
  const {
    activeView,
    setActiveView,
    activeThreadId,
    setActiveThreadId,
    settingsOpen,
    setSettingsOpen,
    settingsTab,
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
    navigateToSystemFile,
    handleSystemDocumentChange,
    handleOpenFileHandled,
    openArtifactFromPalette,
    handleOpenArtifactHandled,
    handleFocusGoalHandled,
    handleOpenMemoryManagerHandled,
    openSettings,
    closeSettings,
    selectView,
    handleSelectThread,
    sendPrompt,
    handlePendingSendConsumed,
  } = navigation;

  const { activeRuns } = useApprovalAlerts();
  const activeThread = threads.threads.find(
    (thread) => thread.id === activeThreadId,
  );
  useActiveThreadRead({
    active: activeView === "main",
    thread: activeThread,
    markRead: threads.markRead,
  });

  useEffect(() => {
    mainScrollRef.current?.scrollTo({ top: 0 });
  }, [activeView, activeThreadId]);

  useEffect(() => {
    document.title = `${t("Muse Local")} · ${localizedHeading(activeView, t)}`;
  }, [activeView, t]);

  const openActivityDrawer = useCallback(() => {
    setAssistantOpen(true);
    setSettingsOpen(false);
    setMobileSidebarOpen(false);
    setDrawerTabRequest((current) => ({
      tab: 0,
      nonce: (current?.nonce ?? 0) + 1,
    }));
  }, [setSettingsOpen]);

  useEffect(() => {
    const onOpenBrowser = () => {
      setActiveView("main");
      setSettingsOpen(false);
      setMobileSidebarOpen(false);
      setBrowserOpenNonce((value) => value + 1);
    };
    const onOpenActivity = () => openActivityDrawer();
    const onComposerFocus = (event: Event) => {
      const detail = (event as CustomEvent<{ focused?: boolean }>).detail;
      setComposerFocused(Boolean(detail?.focused));
    };
    window.addEventListener("muse-open-browser", onOpenBrowser);
    window.addEventListener("muse-open-activity", onOpenActivity);
    window.addEventListener("muse-composer-focus", onComposerFocus);
    return () => {
      window.removeEventListener("muse-open-browser", onOpenBrowser);
      window.removeEventListener("muse-open-activity", onOpenActivity);
      window.removeEventListener("muse-composer-focus", onComposerFocus);
    };
  }, [openActivityDrawer, setActiveView, setSettingsOpen]);

  const handleCreateSideThread = useCallback(() => {
    void threads.createSideThread().then((thread) => {
      if (!thread) return;
      setActiveThreadId(thread.id);
      setActiveView("main");
      setMobileSidebarOpen(false);
    });
  }, [setActiveThreadId, setActiveView, threads]);

  const handleRenameThread = useCallback(
    (threadId: string, title: string) => {
      void threads.updateThread(threadId, { title });
    },
    [threads],
  );

  const handleTogglePinThread = useCallback(
    (threadId: string, pinned: boolean) => {
      void threads.updateThread(threadId, { pinned });
    },
    [threads],
  );

  const handleArchiveThread = useCallback(
    (threadId: string, archived: boolean) => {
      void threads.updateThread(threadId, { archived }).then((thread) => {
        if (archived && activeThreadId === threadId) {
          setActiveThreadId("main");
          setActiveView("main");
        }
        return thread;
      });
    },
    [activeThreadId, setActiveThreadId, setActiveView, threads],
  );

  const handleDeleteThread = useCallback(
    (threadId: string) => {
      void threads.deleteThread(threadId).then((deleted) => {
        if (deleted && activeThreadId === threadId) {
          setActiveThreadId("main");
          setActiveView("main");
        }
        return deleted;
      });
    },
    [activeThreadId, setActiveThreadId, setActiveView, threads],
  );

  const handleBrowserDockChange = useCallback((visible: boolean) => {
    setBrowserDockVisible(visible);
  }, []);

  const handleBrowserOpenNonceConsumed = useCallback(() => {
    setBrowserOpenNonce(0);
  }, []);

  const focusComposer = useCallback(() => {
    setActiveView("main");
    window.setTimeout(() => {
      const element = document.querySelector<HTMLTextAreaElement>(
        '[data-testid="chat-composer"]',
      );
      element?.focus();
    }, 30);
  }, [setActiveView]);

  const handleSignOutFlow = useCallback(() => {
    setSettingsOpen(false);
    void onSignOut();
  }, [onSignOut, setSettingsOpen]);

  useEffect(() => {
    const onReset = () => {
      void threads.refresh();
      setActiveThreadId("main");
      setActiveView("main");
      setSettingsOpen(false);
      setPaletteOpen(false);
      handleOpenArtifactHandled();
      handleFocusGoalHandled();
      handleOpenMemoryManagerHandled();
    };
    window.addEventListener("muse-data-reset", onReset);
    return () => window.removeEventListener("muse-data-reset", onReset);
  }, [
    handleFocusGoalHandled,
    handleOpenArtifactHandled,
    handleOpenMemoryManagerHandled,
    setActiveThreadId,
    setActiveView,
    setPaletteOpen,
    setSettingsOpen,
    threads.refresh,
  ]);

  const toggleSidebar = useCallback(() => {
    if (isMobile) setMobileSidebarOpen((value) => !value);
    else if (sidebarPrefs.keepPanelOpen) {
      sidebarPrefs.setKeepPanelOpen(false);
      setSidebarCollapsed(true);
    } else setSidebarCollapsed((value) => !value);
  }, [isMobile, sidebarPrefs.keepPanelOpen, sidebarPrefs.setKeepPanelOpen]);

  useShellShortcuts({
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
  });

  const sideThread = threads.threads.find(
    (thread) => thread.id === activeThreadId,
  );
  const sideChatTitle =
    sideThread?.title?.trim() === "New side chat" || !sideThread?.title?.trim()
      ? t("New side chat")
      : sideThread?.title?.trim();
  const headingTitle =
    activeView === "main" && activeThreadId !== "main"
      ? (sideChatTitle ?? t("Side Chat"))
      : localizedHeading(activeView, t);

  const profile = assistantStatus?.profile ?? null;
  const showContextSidebar = isMobile
    ? mobileSidebarOpen && !systemFileOpen
    : !systemFileOpen &&
      (sidebarPrefs.keepPanelOpen ||
        (!sidebarCollapsed &&
          (activeView === "main" || activeView === "library")));
  const sidebarCollapsedForAttr = !showContextSidebar;

  const closeSidebar = () => {
    if (isMobile) setMobileSidebarOpen(false);
    else {
      if (sidebarPrefs.keepPanelOpen) sidebarPrefs.setKeepPanelOpen(false);
      setSidebarCollapsed(true);
    }
  };

  return (
    <TooltipProvider>
      <div
        data-print-surface
        className="relative isolate flex h-dvh min-h-0 overflow-hidden bg-bg-primary text-text-primary"
      >
      <span data-testid="view-title" className="sr-only">
        {headingTitle}
      </span>
      {settingsOpen ? (
        <span data-testid="settings-view-title" className="sr-only">
          {t("Settings")}
        </span>
      ) : null}

      <ShellRail
        profileName={profile?.name ?? "Phoenix"}
        avatarSlot={
          <AssistantAvatar avatar={profile?.avatar} className="size-11" />
        }
        sidebarCollapsed={sidebarCollapsed}
        onToggleSidebar={toggleSidebar}
        activeView={activeView}
        hasUnreadActivity={
          activeRuns.length > 0 ||
          threads.threads.some((thread) => thread.unreadCount > 0)
        }
        isMobile={isMobile}
        menuOpen={menuOpen}
        onMenuOpenChange={setMenuOpen}
        onSelectMain={() => {
          selectView("main");
          setActiveThreadId("main");
        }}
        onSelectView={selectView}
        onOpenSearch={() => setPaletteOpen(true)}
        onOpenShortcuts={() => setShortcutsOpen(true)}
        onOpenDiagnostics={() => setDiagnosticsOpen(true)}
        onOpenSettings={() => openSettings("general")}
      />

      <Sidebar
        collapsed={sidebarCollapsedForAttr}
        activeView={activeView === "library" ? "library" : "main"}
        activeThreadId={activeThreadId}
        threads={threads.threads}
        threadsError={threads.error}
        activeRuns={activeRuns}
        keepPanelOpen={sidebarPrefs.keepPanelOpen}
        showArchived={sidebarPrefs.showArchived}
        onKeepPanelOpenChange={(value) => {
          sidebarPrefs.setKeepPanelOpen(value);
          if (value) setSidebarCollapsed(false);
        }}
        onShowArchivedChange={sidebarPrefs.setShowArchived}
        libraryFilter={libraryFilter}
        librarySearch={librarySearch}
        onLibraryFilterChange={(filter) => {
          setLibraryFilter(filter);
          setActiveView("library");
        }}
        onLibrarySearchChange={setLibrarySearch}
        onClose={closeSidebar}
        onSelect={selectView}
        onSelectThread={handleSelectThread}
        onCreateSideThread={handleCreateSideThread}
        onRenameThread={handleRenameThread}
        onTogglePinThread={handleTogglePinThread}
        onArchiveThread={handleArchiveThread}
        onDeleteThread={handleDeleteThread}
      />

      {isMobile && mobileSidebarOpen ? (
        <button
          type="button"
          data-print-hidden
          aria-label={t("Close navigation")}
          onClick={() => setMobileSidebarOpen(false)}
          className="fixed inset-0 z-40 bg-bg-scrim backdrop-blur-[1px] md:hidden"
        />
      ) : null}

      {/* Main Stage */}
      <div
        data-print-surface
        className="relative flex min-h-0 min-w-0 flex-1 flex-col bg-bg-primary"
      >
        <ShellMobileHeader
          isMobile={isMobile}
          menuOpen={menuOpen}
          onOpenSidebar={() => setMobileSidebarOpen(true)}
          onToggleMenu={() => setMenuOpen((value) => !value)}
          onCloseMenu={() => setMenuOpen(false)}
          onOpenShortcuts={() => {
            setMenuOpen(false);
            setShortcutsOpen(true);
          }}
          onOpenSettings={() => openSettings("general")}
        />

        {activeView === "main" ? (
          <div
            data-testid="chat-top-fade"
            data-print-hidden
            className="pointer-events-none absolute inset-x-0 top-0 z-20 h-24 bg-gradient-to-b from-bg-primary via-bg-primary/80 to-transparent"
          />
        ) : null}
        <div
          data-testid="floating-avatar-layer"
          data-print-hidden
          className={cn(
            "pointer-events-none absolute inset-x-0 top-3 z-30 flex flex-col items-center transition-all duration-300",
            assistantOpen || activeView !== "main"
              ? "-translate-y-2 opacity-0 pointer-events-none"
              : "translate-y-0 opacity-100",
          )}
        >
          <FloatingAssistantAvatar
            name={profile?.name ?? "Phoenix"}
            statusLabel={
              liveStatusPhrase ??
              (assistantStatus?.status === "connected"
                ? t("Connected")
                : assistantStatus?.status === "warming"
                  ? t("Warming up")
                  : t("Working"))
            }
            avatarSlot={
              <AssistantAvatar avatar={profile?.avatar} className="size-full" />
            }
            onOpen={() => setAssistantOpen(true)}
            open={assistantOpen}
            openLabel={t("Open assistant panel")}
          />
        </div>

        <main
          ref={mainScrollRef}
          data-testid="main-scroll"
          data-print-surface
          className={cn(
            "muse-scrollbar min-h-0 flex-1 overflow-y-auto",
            activeView !== "main" && "pt-12 md:pt-0",
          )}
        >
          <ShellViewRouter
            activeView={activeView}
            activeThreadId={activeThreadId}
            assistantOpen={assistantOpen}
            browserOpenNonce={browserOpenNonce}
            onBrowserOpenNonceConsumed={handleBrowserOpenNonceConsumed}
            pendingSend={pendingSend}
            onPendingSendConsumed={handlePendingSendConsumed}
            onBrowserDockChange={handleBrowserDockChange}
            onOpenActivity={openActivityDrawer}
            libraryFilter={libraryFilter}
            librarySearch={librarySearch}
            pendingArtifact={pendingArtifact}
            onOpenArtifactHandled={handleOpenArtifactHandled}
            onSendPrompt={sendPrompt}
            pendingSystemFile={pendingSystemFile}
            onOpenFileHandled={handleOpenFileHandled}
            onSystemDocumentChange={handleSystemDocumentChange}
            pendingGoal={pendingGoal}
            onFocusGoalHandled={handleFocusGoalHandled}
          />
        </main>

        <ShellMobileBottomNav
          activeView={activeView}
          composerFocused={composerFocused}
          onSelectView={selectView}
        />
      </div>

      {!assistantOpen && activeRuns.length > 0 ? (
        <span
          data-testid="topbar-active-runs"
          data-print-hidden
          title={t("{count} active Run", { count: activeRuns.length })}
          className="pointer-events-auto fixed right-[104px] top-5 z-30 inline-flex items-center gap-1.5 rounded-full border border-accent bg-accent-soft px-2.5 py-1 text-[11px] font-semibold text-accent shadow-sm max-md:right-4 max-md:top-[84px]"
        >
          <Monitor className="size-3.5 animate-pulse-soft" />
          {t("{count} active Run", { count: activeRuns.length })}
        </span>
      ) : null}

      <AssistantDrawer
        open={assistantOpen}
        overlay={browserDockVisible}
        tabRequest={drawerTabRequest}
        onClose={() => setAssistantOpen(false)}
        onOpenThread={(threadId) => {
          setActiveThreadId(threadId);
          setActiveView("main");
        }}
        onOpenSettings={(tab) => openSettings(tab ?? "general")}
        onStatusChange={setAssistantStatus}
        onOpenSystemFile={navigateToSystemFile}
        onSendPrompt={(prompt) => sendPrompt(prompt)}
      />

      {settingsOpen ? (
        <SettingsModal
          onClose={closeSettings}
          theme={theme}
          onSetTheme={setTheme}
          accent={accent}
          onSetAccent={setAccent}
          initialTab={settingsTab}
          openMemoryManager={pendingMemoryOpen}
          onOpenMemoryManagerHandled={handleOpenMemoryManagerHandled}
          onOpenLibrary={() => {
            closeSettings();
            selectView("library");
          }}
          onSignOut={handleSignOutFlow}
        />
      ) : null}

      <CommandPalette
        open={paletteOpen}
        onClose={() => setPaletteOpen(false)}
        threads={threads.threads}
        onSelectThread={handleSelectThread}
        onOpenSystemFile={(path) => {
          navigateToSystemFile(path);
        }}
        onOpenArtifact={openArtifactFromPalette}
        onOpenGoal={(goalId) => {
          setPendingGoal(goalId);
          selectView("goals");
        }}
        onOpenRoutine={(routineId) => {
          queueRoutineEditDraft(routineId);
          openSettings("notifications");
        }}
        onOpenMemory={() => {
          setPendingMemoryOpen(true);
          openSettings("data");
        }}
      />

      {shortcutsOpen ? <ShortcutsModal onClose={() => setShortcutsOpen(false)} /> : null}

      <ShellDiagnosticsModal
        open={diagnosticsOpen}
        onClose={() => setDiagnosticsOpen(false)}
        version={overview?.version ?? null}
        sandboxStatus={overview?.sandbox.status ?? null}
        ownerId={session.owner.id}
      />

      <span data-testid="session-owner" className="sr-only">
        Owner #{session.owner.id}
      </span>
      </div>
    </TooltipProvider>
  );
}
