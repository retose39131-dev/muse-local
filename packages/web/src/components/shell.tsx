import { useCallback, useEffect, useRef, useState } from "react";
import { Monitor } from "lucide-react";
import type { SessionResponse } from "@muse/shared";
import { useActiveThreadRead } from "../hooks/use-active-thread-read";
import { formatAssistantStatusLabel } from "../hooks/drawer-status-model";
import { useApprovalAlerts } from "../hooks/use-approval-alerts";
import { useMediaQuery } from "../hooks/use-media-query";
import { useShellNavigation } from "../hooks/use-shell-navigation";
import { useShellShortcuts } from "../hooks/use-shell-shortcuts";
import { useShellSpaceStage } from "../hooks/use-shell-space-stage";
import { useShellStatus } from "../hooks/use-shell-status";
import { useShellTheme } from "../hooks/use-shell-theme";
import { useShellThreadActions } from "../hooks/use-shell-thread-actions";
import { useSidebarPreferences } from "../hooks/use-sidebar-preferences";
import { useThreads } from "../hooks/use-threads";
import { useI18n } from "../lib/i18n";
import type { ViewId } from "../lib/navigation";
import { cn } from "../lib/utils";
import { AssistantAvatar } from "./assistant-avatar";
import { FloatingAssistantAvatar } from "./common/floating-assistant-avatar";
import { FloatingChatPill } from "./common/floating-chat-pill";
import { ShellMobileBottomNav, ShellMobileHeader } from "./shell/shell-mobile-chrome";
import { ShellOverlays } from "./shell/shell-overlays";
import { ShellRail } from "./shell/shell-rail";
import { ShellSideChat } from "./shell/shell-side-chat";
import { ShellSpaceStage } from "./shell/shell-space-stage";
import { ShellViewRouter } from "./shell/shell-view-router";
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
  const [drawerActiveTab, setDrawerActiveTab] = useState<0 | 1 | 2 | 3>(0);
  const { assistantStatus, setAssistantStatus, overview, liveStatusPhrase } =
    useShellStatus(locale);
  const [browserOpenNonce, setBrowserOpenNonce] = useState(0);
  const [browserDockVisible, setBrowserDockVisible] = useState(false);
  const [composerFocused, setComposerFocused] = useState(false);
  const [artifactDocOpen, setArtifactDocOpen] = useState(false);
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
    activeView, setActiveView, activeThreadId, setActiveThreadId,
    settingsOpen, setSettingsOpen, settingsTab, paletteOpen, setPaletteOpen,
    shortcutsOpen, setShortcutsOpen, diagnosticsOpen, setDiagnosticsOpen,
    menuOpen, setMenuOpen, libraryFilter, setLibraryFilter,
    librarySearch, setLibrarySearch, pendingSystemFile, systemFileOpen,
    pendingSend, pendingArtifact, pendingGoal, setPendingGoal,
    pendingMemoryOpen, setPendingMemoryOpen, navigateToSystemFile,
    handleSystemDocumentChange, handleOpenFileHandled, openArtifactFromPalette,
    handleOpenArtifactHandled, handleFocusGoalHandled, handleOpenMemoryManagerHandled,
    openSettings, closeSettings, selectView, handleSelectThread,
    sendPrompt, handlePendingSendConsumed,
  } = navigation;

  const closeMenu = useCallback(() => setMenuOpen(false), [setMenuOpen]);
  const spaceStage = useShellSpaceStage({
    activeView,
    setActiveView,
    setLibraryFilter,
    onCloseMobileSidebar: closeMobileSidebar,
    onCloseMenu: closeMenu,
  });

  const { pendingCount, activeRuns, refresh: refreshApprovalAlerts } = useApprovalAlerts();
  const activeThread = threads.threads.find((thread) => thread.id === activeThreadId);
  useActiveThreadRead({
    active: activeView === "main" && !spaceStage.activeSpace,
    thread: activeThread,
    markRead: threads.markRead,
  });

  useEffect(() => {
    mainScrollRef.current?.scrollTo({ top: 0 });
  }, [activeView, activeThreadId, spaceStage.activeSpace?.id]);

  useEffect(() => {
    const title = spaceStage.activeSpace?.title ?? localizedHeading(activeView, t);
    document.title = `${t("Muse Local")} · ${title}`;
  }, [activeView, spaceStage.activeSpace?.title, t]);

  const openDrawerTab = useCallback(
    (tab: 0 | 1 | 2 | 3) => {
      setAssistantOpen(true);
      setSettingsOpen(false);
      setMobileSidebarOpen(false);
      setDrawerTabRequest((current) => ({
        tab,
        nonce: (current?.nonce ?? 0) + 1,
      }));
    },
    [setSettingsOpen],
  );
  const openActivityDrawer = useCallback(() => openDrawerTab(0), [openDrawerTab]);
  const openApprovalsDrawer = useCallback(() => openDrawerTab(1), [openDrawerTab]);

  const {
    navigateView,
    navigateThread,
    handleCreateSideThread,
    handleRenameThread,
    handleTogglePinThread,
    handleArchiveThread,
    handleDeleteThread,
  } = useShellThreadActions({
    threads,
    activeThreadId,
    setActiveThreadId,
    setActiveView,
    setSettingsOpen,
    setPaletteOpen,
    setMobileSidebarOpen,
    setBrowserOpenNonce,
    setComposerFocused,
    openActivityDrawer,
    selectView,
    handleSelectThread,
    closeSpace: spaceStage.closeSpace,
    setSideChatOpen: spaceStage.setSideChatOpen,
    handleOpenArtifactHandled,
    handleFocusGoalHandled,
    handleOpenMemoryManagerHandled,
  });

  const handleBrowserDockChange = useCallback((visible: boolean) => setBrowserDockVisible(visible), []);
  const handleBrowserOpenNonceConsumed = useCallback(() => setBrowserOpenNonce(0), []);

  const focusComposer = useCallback(() => {
    spaceStage.closeSpace();
    setActiveView("main");
    window.setTimeout(() => {
      document.querySelector<HTMLTextAreaElement>('[data-testid="chat-composer"]')?.focus();
    }, 30);
  }, [setActiveView, spaceStage.closeSpace]);

  const handleSignOutFlow = useCallback(() => {
    setSettingsOpen(false);
    void onSignOut();
  }, [onSignOut, setSettingsOpen]);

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
    setActiveView: navigateView,
    setActiveThreadId,
  });

  const sideThread = threads.threads.find((thread) => thread.id === activeThreadId);
  const sideChatTitle =
    sideThread?.title?.trim() === "New side chat" || !sideThread?.title?.trim()
      ? t("New side chat")
      : sideThread?.title?.trim();
  const headingTitle = spaceStage.activeSpace
    ? spaceStage.activeSpace.title
    : activeView === "main" && activeThreadId !== "main"
      ? (sideChatTitle ?? t("Side Chat"))
      : localizedHeading(activeView, t);

  const profile = assistantStatus?.profile ?? null;
  const profileName = profile?.name ?? "Phoenix";
  const statusLabel = formatAssistantStatusLabel(t, assistantStatus, liveStatusPhrase);
  const fullDocOpen = !spaceStage.activeSpace && (systemFileOpen || (activeView === "library" && artifactDocOpen));
  const showSideChat =
    !fullDocOpen && spaceStage.sideChatOpen && (activeView !== "main" || Boolean(spaceStage.activeSpace));
  const showContextSidebar = spaceStage.activeSpace
    ? false
    : showSideChat && activeView !== "library"
      ? false
      : isMobile
        ? mobileSidebarOpen && !fullDocOpen
        : !fullDocOpen &&
          (sidebarPrefs.keepPanelOpen || (!sidebarCollapsed && (activeView === "main" || activeView === "library")));
  const sidebarCollapsedForAttr = !showContextSidebar;

  // Mutually-exclusive avatar state machine: avatar appears in at most ONE place.
  const mainFloatingAvatarVisible =
    !assistantOpen && !spaceStage.activeSpace && !showSideChat && activeView === "main";
  const sideChatFloatingAvatarVisible = !assistantOpen && showSideChat;
  const railShowAvatar =
    !assistantOpen && !mainFloatingAvatarVisible && !sideChatFloatingAvatarVisible;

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
          profileName={profileName}
          avatarSlot={<AssistantAvatar avatar={profile?.avatar} className="size-12" />}
          showAvatar={railShowAvatar}
          onAvatarClick={() => setAssistantOpen(true)}
          activeView={activeView}
          activeSpaceId={spaceStage.activeSpace?.id ?? null}
          pinnedSpaces={spaceStage.pinnedSpaces}
          hasUnreadActivity={
            activeRuns.length > 0 || threads.threads.some((thread) => thread.unreadCount > 0)
          }
          isMobile={isMobile}
          menuOpen={menuOpen}
          onMenuOpenChange={setMenuOpen}
          onSelectMain={() => { navigateView("main"); setActiveThreadId("main"); }}
          onSelectView={navigateView}
          onSelectSpace={spaceStage.openSpace}
          onCreateSpace={spaceStage.startCreateSpaceFlow}
          onIterateSpace={spaceStage.iterateSpace}
          onRenameSpace={spaceStage.renameSpace}
          onChangeSpaceIcon={spaceStage.changeSpaceIcon}
          onTogglePinSpace={spaceStage.togglePinSpace}
          onDeleteSpace={spaceStage.deleteSpace}
          onOpenSearch={() => setPaletteOpen(true)}
          onOpenShortcuts={() => setShortcutsOpen(true)}
          onOpenDiagnostics={() => setDiagnosticsOpen(true)}
          onOpenSettings={() => openSettings("general")}
        />

        {showSideChat ? (
          <ShellSideChat
            profileName={profileName} statusLabel={statusLabel}
            avatarSlot={<AssistantAvatar avatar={profile?.avatar} className="size-full" />}
            assistantOpen={assistantOpen} reviewActive={assistantOpen && drawerActiveTab === 1}
            globalPendingApprovalCount={pendingCount}
            prefillDraft={spaceStage.prefillDraft}
            onPrefillDraftConsumed={spaceStage.consumePrefillDraft}
            onOpenAssistant={() => setAssistantOpen(true)}
            onOpenApprovals={openApprovalsDrawer}
            onOpenActivity={openActivityDrawer}
            onOpenFullChat={() => {
              spaceStage.closeSpace();
              spaceStage.setSideChatOpen(false);
              setActiveView("main");
              setActiveThreadId("main");
              setSidebarCollapsed(false);
            }}
            onClose={() => spaceStage.setSideChatOpen(false)}
            onOpenSpace={spaceStage.openSpace}
          />
        ) : null}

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
            spaceStage.closeSpace();
            setLibraryFilter(filter);
            setActiveView("library");
          }}
          onLibrarySearchChange={setLibrarySearch}
          onClose={closeSidebar}
          onSelect={navigateView}
          onSelectThread={navigateThread}
          onCreateSideThread={handleCreateSideThread}
          onRenameThread={handleRenameThread}
          onTogglePinThread={handleTogglePinThread}
          onArchiveThread={handleArchiveThread}
          onDeleteThread={handleDeleteThread}
        />

        {isMobile && showContextSidebar ? (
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

          {activeView === "main" && !spaceStage.activeSpace ? (
            <>
              <div
                data-testid="chat-top-fade"
                data-print-hidden
                className="pointer-events-none absolute inset-x-0 top-0 z-20 h-24 bg-gradient-to-b from-bg-primary via-bg-primary/80 to-transparent"
              />
              {sidebarCollapsedForAttr ? (
                <FloatingChatPill
                  label={t("Chat")}
                  ariaLabel={t("Open navigation")}
                  testId="sidebar-toggle"
                  onClick={toggleSidebar}
                  className="absolute left-4 top-4 z-30 hidden md:inline-flex"
                />
              ) : null}
            </>
          ) : null}

          {mainFloatingAvatarVisible ? (
            <div
              data-testid="floating-avatar-layer"
              data-print-hidden
              className="pointer-events-none absolute inset-x-0 top-3 z-30 flex flex-col items-center"
            >
              <FloatingAssistantAvatar
                name={profileName}
                statusLabel={statusLabel}
                avatarSlot={<AssistantAvatar avatar={profile?.avatar} className="size-full" />}
                onOpen={() => setAssistantOpen(true)}
                open={assistantOpen}
                openLabel={t("Open assistant panel")}
              />
            </div>
          ) : null}

          {spaceStage.activeSpace ? (
            <ShellSpaceStage
              key={spaceStage.activeSpace.id}
              artifact={spaceStage.activeSpace}
              sideChatOpen={spaceStage.sideChatOpen}
              onToggleSideChat={spaceStage.toggleSideChat}
              onClose={spaceStage.closeSpace}
              onIterateSpace={spaceStage.iterateSpace}
              onRenameSpace={spaceStage.renameSpace}
              onChangeSpaceIcon={spaceStage.changeSpaceIcon}
              onTogglePinSpace={spaceStage.togglePinSpace}
              onDeleteSpace={spaceStage.deleteSpace}
            />
          ) : (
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
                activeView={activeView} activeThreadId={activeThreadId}
                assistantOpen={assistantOpen} reviewActive={assistantOpen && drawerActiveTab === 1}
                globalPendingApprovalCount={pendingCount}
                sideChatOpen={spaceStage.sideChatOpen}
                onToggleSideChat={spaceStage.toggleSideChat}
                browserOpenNonce={browserOpenNonce}
                onBrowserOpenNonceConsumed={handleBrowserOpenNonceConsumed}
                pendingSend={pendingSend}
                onPendingSendConsumed={handlePendingSendConsumed}
                onBrowserDockChange={handleBrowserDockChange}
                onOpenActivity={openActivityDrawer}
                onOpenApprovals={openApprovalsDrawer}
                onOpenSpace={spaceStage.openSpace}
                onStartCreateSpace={spaceStage.startCreateSpaceFlow}
                onIterateSpace={spaceStage.iterateSpace}
                onRenameSpace={spaceStage.renameSpace}
                onChangeSpaceIcon={spaceStage.changeSpaceIcon}
                onTogglePinSpace={spaceStage.togglePinSpace}
                libraryFilter={libraryFilter}
                librarySearch={librarySearch}
                pendingArtifact={pendingArtifact}
                onOpenArtifactHandled={handleOpenArtifactHandled}
                onSendPrompt={(prompt, threadId) => {
                  spaceStage.closeSpace();
                  sendPrompt(prompt, threadId);
                }}
                pendingSystemFile={pendingSystemFile}
                onOpenFileHandled={handleOpenFileHandled}
                onSystemDocumentChange={handleSystemDocumentChange}
                onArtifactDocumentOpenChange={setArtifactDocOpen}
                pendingGoal={pendingGoal}
                onFocusGoalHandled={handleFocusGoalHandled}
              />
            </main>
          )}

          <ShellMobileBottomNav
            activeView={activeView}
            composerFocused={composerFocused}
            onSelectView={navigateView}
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

        <ShellOverlays
          ownerId={session.owner.id}
          assistantOpen={assistantOpen}
          browserDockVisible={browserDockVisible}
          drawerTabRequest={drawerTabRequest}
          onDrawerActiveTabChange={setDrawerActiveTab}
          onCloseAssistant={closeAssistant}
          onStatusChange={setAssistantStatus} onApprovalsChanged={() => void refreshApprovalAlerts()}
          onOpenThread={navigateThread}
          onOpenSettings={(tab) => openSettings(tab ?? "general")}
          onOpenSystemFile={(path) => {
            spaceStage.closeSpace();
            navigateToSystemFile(path);
          }}
          onSendPrompt={(prompt) => {
            spaceStage.closeSpace();
            sendPrompt(prompt);
          }}
          settingsOpen={settingsOpen}
          settingsTab={settingsTab}
          theme={theme}
          onSetTheme={setTheme}
          accent={accent}
          onSetAccent={setAccent}
          pendingMemoryOpen={pendingMemoryOpen}
          onOpenMemoryManagerHandled={handleOpenMemoryManagerHandled}
          onCloseSettings={closeSettings}
          onOpenLibrary={() => { closeSettings(); navigateView("library"); }}
          onOpenSpaceById={(spaceId) => {
            closeSettings();
            if (!spaceStage.openSpaceById(spaceId)) navigateView("library");
          }}
          onSignOut={handleSignOutFlow}
          paletteOpen={paletteOpen}
          onClosePalette={() => setPaletteOpen(false)}
          threads={threads.threads}
          onOpenSpace={spaceStage.openSpace}
          onOpenArtifactFromPalette={(artifact) => { spaceStage.closeSpace(); openArtifactFromPalette(artifact); }}
          onOpenGoal={(goalId) => {
            setPendingGoal(goalId);
            navigateView("goals");
          }}
          onOpenFeed={() => { spaceStage.closeSpace(); navigateView("feed"); }}
          onOpenIdeas={() => { spaceStage.closeSpace(); navigateView("ideas"); }}
          onOpenMemory={() => {
            setPendingMemoryOpen(true);
            openSettings("data");
          }}
          shortcutsOpen={shortcutsOpen}
          onCloseShortcuts={() => setShortcutsOpen(false)}
          diagnosticsOpen={diagnosticsOpen}
          onCloseDiagnostics={() => setDiagnosticsOpen(false)}
          overview={overview}
        />

        <span data-testid="session-owner" className="sr-only">
          Owner #{session.owner.id}
        </span>
      </div>
    </TooltipProvider>
  );
}
