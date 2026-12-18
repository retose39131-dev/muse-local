import { useCallback, useEffect, useRef, useState } from "react";
import {
  AlignJustify,
  CheckSquare,
  CircleHelp,
  Download,
  Keyboard,
  LayoutGrid,
  Lightbulb,
  MessageCircle,
  Monitor,
  Newspaper,
  PanelLeft,
  PanelLeftClose,
  Search,
  Settings,
  X,
} from "lucide-react";
import type {
  AssistantProfileDto,
  SessionResponse,
} from "@muse/shared";
import { useShellStatus } from "../hooks/use-shell-status";
import { ModalDialog } from "./ui/modal-dialog";
import { useI18n } from "../lib/i18n";
import { useThreads } from "../lib/use-threads";
import type { ViewId } from "../lib/navigation";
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
import { useApprovalAlerts } from "../lib/use-approval-alerts";
import { parseDeepLink } from "../lib/deep-link";
import { cn } from "../lib/utils";
import { AssistantAvatar } from "./assistant-avatar";
import { AppRail } from "./common/app-rail";
import { FloatingAssistantAvatar } from "./common/floating-assistant-avatar";
import { AssistantDrawer } from "./assistant-drawer";
import { CommandPalette } from "./command-palette";
import { ShortcutsModal } from "./shortcuts-modal";
import {
  SettingsModal,
  type SettingsTab,
} from "./settings/settings-modal";
import { Sidebar } from "./sidebar";
import { FeedView } from "./views/feed-view";
import { GoalsView } from "./views/goals-view";
import { IdeasView } from "./views/ideas-view";
import { LibraryView, type LibraryFilter } from "./views/library-view";
import { MainChatView } from "./views/main-chat-view";

interface ShellProps {
  session: SessionResponse;
  onSignOut: () => Promise<void>;
  onSessionExpired: () => void;
}

interface PendingSend {
  id: number;
  threadId: string;
  text: string;
}

const LEGACY_SETTINGS_TABS: Record<string, SettingsTab> = {
  settings: "general",
  usage: "general",
  connectors: "connectors",
  memory: "data",
  routines: "notifications",
  sentinel: "permissions",
  permissions: "permissions",
};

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

function useIsMobile(): boolean {
  const [mobile, setMobile] = useState(() =>
    typeof window !== "undefined" && window.matchMedia
      ? window.matchMedia("(max-width: 767px)").matches
      : false,
  );
  useEffect(() => {
    if (typeof window === "undefined" || !window.matchMedia) return;
    const query = window.matchMedia("(max-width: 767px)");
    const onChange = () => setMobile(query.matches);
    onChange();
    query.addEventListener("change", onChange);
    return () => query.removeEventListener("change", onChange);
  }, []);
  return mobile;
}

function parseInitialNavigation() {
  const target = parseDeepLink(
    typeof window !== "undefined" ? window.location.href : "/",
  );
  let view: ViewId = "main";
  let settingsTab: SettingsTab | null = null;
  if (target.view) {
    if (target.view === "library") view = "library";
    else if (target.view === "main") view = "main";
    else if (target.view === "feed" || target.view === "ideas" || target.view === "goals") {
      view = target.view;
    } else if (LEGACY_SETTINGS_TABS[target.view]) {
      settingsTab = LEGACY_SETTINGS_TABS[target.view] ?? "general";
    }
  }
  return {
    view,
    settingsTab,
    threadId: target.threadId ?? "main",
  };
}

export function Shell({ session, onSignOut, onSessionExpired }: ShellProps) {
  const { t, locale } = useI18n();
  const isMobile = useIsMobile();
  const [theme, setThemeState] = useState<Theme>(getInitialTheme);
  const [accent, setAccentState] = useState<AccentColor>(getInitialAccent);
  const initial = parseInitialNavigation();
  const [activeView, setActiveView] = useState<ViewId>(initial.view);
  const [activeThreadId, setActiveThreadId] = useState(initial.threadId);
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const [mobileSidebarOpen, setMobileSidebarOpen] = useState(false);
  const [assistantOpen, setAssistantOpen] = useState(false);
  const { assistantStatus, setAssistantStatus, overview } =
    useShellStatus(locale);
  const [settingsOpen, setSettingsOpen] = useState(initial.settingsTab !== null);
  const [settingsTab, setSettingsTab] = useState<SettingsTab>(
    initial.settingsTab ?? "general",
  );
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [shortcutsOpen, setShortcutsOpen] = useState(false);
  const [diagnosticsOpen, setDiagnosticsOpen] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const [menuNotice, setMenuNotice] = useState<string | null>(null);
  const [libraryFilter, setLibraryFilter] = useState<LibraryFilter>("all");
  const [pendingSend, setPendingSend] = useState<PendingSend | null>(null);
  const [browserOpenNonce, setBrowserOpenNonce] = useState(0);
  const mainScrollRef = useRef<HTMLElement | null>(null);
  const [composerFocused, setComposerFocused] = useState(false);
  const threads = useThreads();
  const { pendingCount, activeRuns } = useApprovalAlerts();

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

  useEffect(() => {
    mainScrollRef.current?.scrollTo({ top: 0 });
  }, [activeView, activeThreadId]);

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

  useEffect(() => {
    document.title = `Muse 本地 · ${localizedHeading(activeView, t)}`;
  }, [activeView, t]);

  const applyDeepLink = useCallback((raw: string) => {
    const target = parseDeepLink(raw);
    if (target.threadId) {
      setActiveThreadId(target.threadId);
      setActiveView("main");
    }
    if (target.view) {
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
    setMobileSidebarOpen(false);
  }, []);

  useEffect(() => {
    const onMessage = (event: MessageEvent) => {
      const data = event.data as { type?: string; deepLink?: string } | null;
      if (data?.type === "muse.navigate" && typeof data.deepLink === "string") {
        applyDeepLink(data.deepLink);
      }
    };
    const onPopState = () => applyDeepLink(window.location.href);
    const onOpenBrowser = () => {
      setActiveView("main");
      setSettingsOpen(false);
      setMobileSidebarOpen(false);
      setBrowserOpenNonce((value) => value + 1);
    };
    const onComposerFocus = (event: Event) => {
      const detail = (event as CustomEvent<{ focused?: boolean }>).detail;
      setComposerFocused(Boolean(detail?.focused));
    };
    window.addEventListener("message", onMessage);
    window.addEventListener("popstate", onPopState);
    window.addEventListener("muse-open-browser", onOpenBrowser);
    window.addEventListener("muse-composer-focus", onComposerFocus);
    return () => {
      window.removeEventListener("message", onMessage);
      window.removeEventListener("popstate", onPopState);
      window.removeEventListener("muse-open-browser", onOpenBrowser);
      window.removeEventListener("muse-composer-focus", onComposerFocus);
    };
  }, [applyDeepLink]);

  useEffect(() => {
    if (activeThreadId === "main") return;
    if (threads.loading) return;
    if (!threads.threads.some((thread) => thread.id === activeThreadId)) {
      setActiveThreadId("main");
    }
  }, [activeThreadId, threads.loading, threads.threads]);

  const openSettings = useCallback((tab: SettingsTab = "general") => {
    setSettingsTab(tab);
    setSettingsOpen(true);
    setMenuOpen(false);
  }, []);

  const selectView = useCallback((view: ViewId) => {
    setActiveView(view);
    setMobileSidebarOpen(false);
    setMenuOpen(false);
  }, []);

  const handleSelectThread = useCallback((threadId: string) => {
    setActiveThreadId(threadId);
    setActiveView("main");
    setMobileSidebarOpen(false);
  }, []);

  const handleCreateSideThread = useCallback(() => {
    void threads.createSideThread().then((thread) => {
      if (!thread) return;
      setActiveThreadId(thread.id);
      setActiveView("main");
      setMobileSidebarOpen(false);
    });
  }, [threads]);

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
    [threads, activeThreadId],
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
    [threads, activeThreadId],
  );

  const sendPrompt = useCallback((text: string, threadId?: string) => {
    const targetThread = threadId ?? "main";
    setActiveThreadId(targetThread);
    setActiveView("main");
    setSettingsOpen(false);
    setMobileSidebarOpen(false);
    setAssistantOpen(false);
    setPendingSend({ id: Date.now() + Math.random(), threadId: targetThread, text });
  }, []);

  const handlePendingSendConsumed = useCallback(() => {
    setPendingSend(null);
  }, []);

  const focusComposer = useCallback(() => {
    setActiveView("main");
    window.setTimeout(() => {
      const element = document.querySelector<HTMLTextAreaElement>(
        '[data-testid="chat-composer"]',
      );
      element?.focus();
    }, 30);
  }, []);

  const handleSignOutFlow = useCallback(() => {
    setSettingsOpen(false);
    void onSignOut();
  }, [onSignOut]);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      const mod = event.metaKey || event.ctrlKey;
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
    settingsOpen,
    shortcutsOpen,
  ]);

  const sideThread = threads.threads.find((thread) => thread.id === activeThreadId);
  const sideChatTitle =
    sideThread?.title?.trim() === "New side chat" || !sideThread?.title?.trim()
      ? t("New side chat")
      : sideThread?.title?.trim();
  const headingTitle =
    activeView === "main" && activeThreadId !== "main"
      ? (sideChatTitle ?? t("Side Chat"))
      : localizedHeading(activeView, t);

  const profile: AssistantProfileDto | null = assistantStatus?.profile ?? null;
  const showContextSidebar =
    isMobile
      ? mobileSidebarOpen
      : !sidebarCollapsed && (activeView === "main" || activeView === "library");
  const sidebarCollapsedForAttr = !showContextSidebar;

  const toggleSidebar = () => {
    if (isMobile) setMobileSidebarOpen((value) => !value);
    else setSidebarCollapsed((value) => !value);
  };
  const closeSidebar = () => {
    if (isMobile) setMobileSidebarOpen(false);
    else setSidebarCollapsed(true);
  };

  return (
    <div className="relative flex h-dvh min-h-0 overflow-hidden bg-bg-primary text-text-primary">
      <span data-testid="view-title" className="sr-only">
        {headingTitle}
      </span>
      {settingsOpen ? <span data-testid="settings-view-title" className="sr-only">{t("Settings")}</span> : null}

      {/* Leftmost 72px Icon Rail */}
      <AppRail
        ariaLabel={t("Workspace")}
        profileName={profile?.name ?? "Phoenix"}
        avatarSlot={
          <AssistantAvatar avatar={profile?.avatar} className="size-11" />
        }
        headerSlot={
          <button
            type="button"
            data-testid="sidebar-toggle"
            aria-label={
              sidebarCollapsed ? t("Open navigation") : t("Collapse sidebar")
            }
            title={
              sidebarCollapsed ? t("Open navigation") : t("Collapse sidebar")
            }
            onClick={toggleSidebar}
            className="inline-flex size-7 items-center justify-center rounded-full text-text-secondary transition-colors duration-150 hover:bg-fill-secondary hover:text-text-primary"
          >
            {sidebarCollapsed ? (
              <PanelLeft className="size-4" />
            ) : (
              <PanelLeftClose className="size-4" />
            )}
          </button>
        }
        items={[
          {
            id: "main",
            testId: "rail-chat",
            label: t("Main chat"),
            icon: MessageCircle,
            active: activeView === "main",
            badge: activeRuns.length > 0,
            onClick: () => {
              selectView("main");
              setActiveThreadId("main");
            },
          },
          {
            id: "search",
            testId: "rail-search",
            label: t("Search"),
            icon: Search,
            active: false,
            onClick: () => setPaletteOpen(true),
          },
          {
            id: "feed",
            testId: "rail-feed",
            label: t("Feed"),
            icon: Newspaper,
            active: activeView === "feed",
            onClick: () => selectView("feed"),
          },
          {
            id: "ideas",
            testId: "rail-ideas",
            label: t("Ideas"),
            icon: Lightbulb,
            active: activeView === "ideas",
            onClick: () => selectView("ideas"),
          },
          {
            id: "goals",
            testId: "rail-goals",
            label: t("Goals"),
            icon: CheckSquare,
            active: activeView === "goals",
            onClick: () => selectView("goals"),
          },
          {
            id: "library",
            testId: "rail-library",
            label: t("Library"),
            icon: LayoutGrid,
            active: activeView === "library",
            onClick: () => selectView("library"),
          },
        ]}
        onCreate={() => {
          setActiveView("library");
          setLibraryFilter("web");
          setMobileSidebarOpen(false);
          setMenuOpen(false);
        }}
        createLabel={t("Create space")}
        createTestId="rail-create-space"
        footerSlot={
          <button
            type="button"
            data-testid="rail-download"
            aria-label={t("Download app")}
            title={t("Download app")}
            onClick={() => {
              setMenuNotice(
                t("Use your browser menu to install Muse Local as an app."),
              );
              window.setTimeout(() => setMenuNotice(null), 3200);
            }}
            className="inline-flex h-14 w-[72px] items-center justify-center"
          >
            <span className="inline-flex size-11 items-center justify-center rounded-full text-text-primary transition-colors duration-200 hover:bg-fill-secondary">
              <Download className="size-5" strokeWidth={1.8} />
            </span>
          </button>
        }
        menuLabel={t("Menu")}
        menuOpen={!isMobile && menuOpen}
        onMenuOpenChange={(value) => setMenuOpen(isMobile ? false : value)}
        menuItems={[
          {
            id: "shortcuts",
            label: t("Keyboard shortcuts"),
            icon: Keyboard,
            shortcut: "⌘/",
            testId: "rail-menu-shortcuts",
          },
          {
            id: "install",
            label: t("Download app"),
            icon: Download,
            testId: "rail-menu-install",
          },
          {
            id: "diagnostics",
            label: t("Report an issue / diagnostics"),
            icon: CircleHelp,
            testId: "rail-menu-diagnostics",
          },
        ]}
        onMenuSelect={(id) => {
          setMenuOpen(false);
          if (id === "shortcuts") setShortcutsOpen(true);
          else if (id === "install") {
            setMenuNotice(
              t("Use your browser menu to install Muse Local as an app."),
            );
            window.setTimeout(() => setMenuNotice(null), 3200);
          } else if (id === "diagnostics") setDiagnosticsOpen(true);
        }}
        onPreferencesClick={() => {
          setMenuOpen(false);
          openSettings("general");
        }}
        preferencesLabel={t("Settings")}
        preferencesShortcut="⌘,"
      />

      {menuNotice ? (
        <div className="fixed bottom-20 left-1/2 z-50 -translate-x-1/2 rounded-full bg-fill-inverted px-4 py-2 text-caption-1 text-fill-primary shadow-elevation-2">
          {menuNotice}
        </div>
      ) : null}

      {/* Context secondary sidebar */}
      <Sidebar
        collapsed={sidebarCollapsedForAttr}
        activeView={activeView === "library" ? "library" : "main"}
        activeThreadId={activeThreadId}
        threads={threads.threads}
        threadsError={threads.error}
        activeRuns={activeRuns}
        libraryFilter={libraryFilter}
        onLibraryFilterChange={(filter) => {
          setLibraryFilter(filter);
          setActiveView("library");
        }}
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
          aria-label={t("Close navigation")}
          onClick={() => setMobileSidebarOpen(false)}
          className="fixed inset-0 z-40 bg-black/20 backdrop-blur-[1px] md:hidden"
        />
      ) : null}

      {/* Main Stage */}
      <div className="relative flex min-h-0 min-w-0 flex-1 flex-col bg-bg-primary">
        {isMobile ? (
          <div className="pointer-events-none fixed inset-x-0 top-0 z-20 h-16 bg-gradient-to-b from-white via-white/90 to-transparent md:hidden dark:from-[var(--bg-primary)] dark:via-[var(--bg-primary)]/90" />
        ) : null}
        {isMobile ? (
          <div className="pointer-events-none fixed inset-x-0 top-0 z-30 flex items-center justify-between px-4 pt-3 md:hidden">
            <button
              type="button"
              data-testid="sidebar-toggle"
              aria-label={t("Open navigation")}
              onClick={() => setMobileSidebarOpen(true)}
              className="pointer-events-auto inline-flex size-9 items-center justify-center rounded-full border border-[var(--fill-divider)] bg-white/90 text-[var(--text-primary)] shadow-sm backdrop-blur dark:border-white/10 dark:bg-zinc-900/90 dark:text-white"
            >
              <AlignJustify className="size-4" />
            </button>
            <button
              type="button"
              data-testid="mobile-more-button"
              aria-label={t("Menu")}
              onClick={() => setMenuOpen((value) => !value)}
              className="pointer-events-auto inline-flex size-9 items-center justify-center rounded-full border border-[var(--fill-divider)] bg-white/90 text-[var(--text-primary)] shadow-sm backdrop-blur dark:border-white/10 dark:bg-zinc-900/90 dark:text-white"
            >
              <span className="text-[18px] leading-none">···</span>
            </button>
          </div>
        ) : null}

        {isMobile && menuOpen ? (
          <div
            data-testid="mobile-menu-popover"
            className="fixed right-4 top-14 z-50 w-[224px] overflow-hidden rounded-2xl border border-[var(--fill-divider)] bg-white p-1.5 shadow-[0_18px_50px_-20px_rgba(17,24,39,0.35)] dark:border-white/10 dark:bg-[#1D1D20]"
          >
            <button
              type="button"
              onClick={() => {
                setMenuOpen(false);
                setShortcutsOpen(true);
              }}
              className="flex w-full items-center gap-2.5 rounded-xl px-3 py-2.5 text-left text-[13px] text-[var(--text-primary)] hover:bg-[var(--fill-secondary)]"
            >
              <Keyboard className="size-4" />
              {t("Keyboard shortcuts")}
            </button>
            <button
              type="button"
              data-testid="mobile-settings-button"
              onClick={() => openSettings("general")}
              className="flex w-full items-center gap-2.5 rounded-xl px-3 py-2.5 text-left text-[13px] text-[var(--text-primary)] hover:bg-[var(--fill-secondary)]"
            >
              <Settings className="size-4" />
              {t("Settings")}
            </button>
          </div>
        ) : null}

        {activeView === "main" ? (
          <div
            data-testid="chat-top-fade"
            className="pointer-events-none absolute inset-x-0 top-0 z-20 h-24 bg-gradient-to-b from-bg-primary via-bg-primary/80 to-transparent"
          />
        ) : null}
        <div
          data-testid="floating-avatar-layer"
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
              assistantStatus?.status === "connected"
                ? t("Connected")
                : assistantStatus?.status === "warming"
                  ? t("Warming up")
                  : t("Working")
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
          className={cn(
            "muse-scrollbar min-h-0 flex-1 overflow-y-auto",
            activeView !== "main" && "pt-12 md:pt-0",
          )}
        >
          {activeView === "main" ? (
            <MainChatView
              key={activeThreadId}
              threadId={activeThreadId}
              assistantOpen={assistantOpen}
              browserOpenNonce={browserOpenNonce}
              pendingSend={
                pendingSend && pendingSend.threadId === activeThreadId
                  ? pendingSend
                  : null
              }
              onPendingSendConsumed={handlePendingSendConsumed}
            />
          ) : activeView === "library" ? (
            <LibraryView filter={libraryFilter} onSendPrompt={(prompt) => sendPrompt(prompt)} />
          ) : activeView === "feed" ? (
            <FeedView onSendPrompt={(prompt) => sendPrompt(prompt)} />
          ) : activeView === "ideas" ? (
            <IdeasView onSendPrompt={(prompt) => sendPrompt(prompt)} />
          ) : activeView === "goals" ? (
            <GoalsView onSendPrompt={(prompt) => sendPrompt(prompt)} />
          ) : (
            <MainChatView
              key={activeThreadId}
              threadId={activeThreadId}
              assistantOpen={assistantOpen}
              browserOpenNonce={browserOpenNonce}
              pendingSend={null}
              onPendingSendConsumed={() => undefined}
            />
          )}
        </main>

        {/* Mobile frosted 5-icon bottom capsule nav */}
        <nav
          data-testid="mobile-bottom-nav"
          aria-label={t("Workspace")}
          className={cn(
            "fixed bottom-4 left-1/2 z-30 flex -translate-x-1/2 items-center gap-1 rounded-full border border-[var(--fill-divider)] bg-white/80 px-1.5 py-1.5 shadow-[0_16px_35px_-18px_rgba(17,24,39,0.35)] backdrop-blur-xl transition-all duration-200 md:hidden dark:border-white/10 dark:bg-[#1D1D20]/85",
            composerFocused && activeView === "main"
              ? "pointer-events-none translate-y-24 opacity-0"
              : "opacity-100",
          )}
        >
          {(
            [
              ["main", "mobile-nav-chat", MessageCircle, t("Chat")],
              ["feed", "mobile-nav-feed", Newspaper, t("Feed")],
              ["ideas", "mobile-nav-ideas", Lightbulb, t("Ideas")],
              ["goals", "mobile-nav-goals", CheckSquare, t("Goals")],
              ["library", "mobile-nav-library", LayoutGrid, t("Library")],
            ] as const
          ).map(([id, testId, Icon, label]) => (
            <button
              key={id}
              type="button"
              data-testid={testId}
              aria-label={label}
              aria-current={activeView === id ? "page" : undefined}
              onClick={() => selectView(id)}
              className={cn(
                "inline-flex h-10 w-12 items-center justify-center rounded-full transition",
                activeView === id
                  ? "bg-[var(--fill-secondary)] text-[var(--text-primary)] dark:bg-white/[0.12] dark:text-white"
                  : "text-[var(--text-secondary)] dark:text-zinc-400",
              )}
            >
              <Icon className="size-[19px]" strokeWidth={1.8} />
            </button>
          ))}
        </nav>
      </div>

      {!assistantOpen && pendingCount > 0 ? (
        <button
          type="button"
          data-testid="topbar-pending-approvals"
          onClick={() => openSettings("permissions")}
          title={t("Open pending approvals in Sentinel")}
          className="animate-badge-pop fixed right-[104px] top-5 z-30 inline-flex items-center gap-1.5 rounded-full border border-amber-200/80 bg-amber-50 px-2.5 py-1 text-[11px] font-semibold text-amber-700 shadow-sm transition hover:bg-amber-100 max-md:right-4 max-md:top-14"
        >
          <span className="size-1.5 animate-pulse-soft rounded-full bg-amber-500" />
          <span data-testid="pending-approvals-badge" className="sr-only">
            {pendingCount}
          </span>
          {t("{count} pending approval", { count: pendingCount })}
        </button>
      ) : null}
      {!assistantOpen && activeRuns.length > 0 ? (
        <span
          data-testid="topbar-active-runs"
          title={t("{count} active Run", { count: activeRuns.length })}
          className="pointer-events-auto fixed right-[104px] top-5 z-30 inline-flex items-center gap-1.5 rounded-full border border-sky-200/80 bg-sky-50/90 px-2.5 py-1 text-[11px] font-semibold text-sky-700 shadow-sm max-md:right-4 max-md:top-[84px]"
        >
          <Monitor className="size-3.5 animate-pulse-soft" />
          {t("{count} active Run", { count: activeRuns.length })}
        </span>
      ) : null}

      <AssistantDrawer
        open={assistantOpen}
        onClose={() => setAssistantOpen(false)}
        onOpenThread={(threadId) => {
          setActiveThreadId(threadId);
          setActiveView("main");
        }}
        onOpenSettings={(tab) => openSettings(tab ?? "general")}
        onOpenBrowser={() => {
          setActiveView("main");
          setSettingsOpen(false);
          setMobileSidebarOpen(false);
          setBrowserOpenNonce((value) => value + 1);
        }}
        onStatusChange={setAssistantStatus}
      />

      {settingsOpen ? (
        <SettingsModal
          onClose={() => setSettingsOpen(false)}
          theme={theme}
          onSetTheme={setTheme}
          accent={accent}
          onSetAccent={setAccent}
          initialTab={settingsTab}
          onSignOut={handleSignOutFlow}
        />
      ) : null}

      <CommandPalette
        open={paletteOpen}
        onClose={() => setPaletteOpen(false)}
        threads={threads.threads}
        activeThreadId={activeThreadId}
        onNavigate={selectView}
        onSelectThread={handleSelectThread}
        onSendPrompt={(prompt, threadId) => sendPrompt(prompt, threadId)}
        onOpenSettings={() => openSettings("general")}
        onOpenShortcuts={() => setShortcutsOpen(true)}
      />

      {shortcutsOpen ? (
        <ShortcutsModal onClose={() => setShortcutsOpen(false)} />
      ) : null}

      {diagnosticsOpen ? (
        <ModalDialog
          title={t("Diagnostics")}
          onClose={() => setDiagnosticsOpen(false)}
          testId="diagnostics-modal"
          overlayClassName="z-[70] bg-black/25 p-4 backdrop-blur-[2px] sm:p-4"
          panelClassName="max-w-md rounded-2xl border-[var(--fill-divider)] p-5 shadow-2xl"
        >
            <div className="flex items-center gap-2">
              <CircleHelp className="size-4 text-[var(--accent)]" />
              <h2 className="text-[15px] font-semibold text-[var(--text-primary)] dark:text-zinc-100">
                {t("Diagnostics")}
              </h2>
              <button
                type="button"
                aria-label={t("Close")}
                onClick={() => setDiagnosticsOpen(false)}
                className="ml-auto inline-flex size-8 items-center justify-center rounded-full bg-[var(--fill-secondary)] text-[var(--text-secondary)]"
              >
                <X className="size-4" />
              </button>
            </div>
            <dl className="mt-4 flex flex-col gap-2 text-[12.5px]">
              <div className="flex justify-between gap-4">
                <dt className="text-[var(--text-secondary)]">{t("Control Plane version")}</dt>
                <dd className="font-mono text-[var(--text-primary)] dark:text-zinc-100">
                  {overview?.version ?? "—"}
                </dd>
              </div>
              <div className="flex justify-between gap-4">
                <dt className="text-[var(--text-secondary)]">{t("Vault")}</dt>
                <dd className="text-emerald-600">{t("Unlocked")}</dd>
              </div>
              <div className="flex justify-between gap-4">
                <dt className="text-[var(--text-secondary)]">{t("Sandbox")}</dt>
                <dd className="text-[var(--text-primary)] dark:text-zinc-100">
                  {overview?.sandbox.status ?? "—"}
                </dd>
              </div>
              <div className="flex justify-between gap-4">
                <dt className="text-[var(--text-secondary)]">{t("Owner")}</dt>
                <dd className="font-mono text-[var(--text-primary)] dark:text-zinc-100">
                  #{session.owner.id}
                </dd>
              </div>
            </dl>
        </ModalDialog>
      ) : null}

      <span data-testid="session-owner" className="sr-only">
        Owner #{session.owner.id}
      </span>
    </div>
  );
}
