import { useCallback, useEffect, useRef, useState } from "react";
import {
  AlignJustify,
  CheckSquare,
  CircleHelp,
  Download,
  FileText,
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
  AssistantStatusResponse,
  SessionResponse,
  SystemOverviewResponse,
} from "@muse/shared";
import { api } from "../lib/api";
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
  const [assistantStatus, setAssistantStatus] =
    useState<AssistantStatusResponse | null>(null);
  const [overview, setOverview] = useState<SystemOverviewResponse | null>(null);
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
    let cancelled = false;
    api
      .systemOverview()
      .then((result) => {
        if (!cancelled) setOverview(result);
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    let cancelled = false;
    api
      .assistantProfile()
      .then((result) => {
        if (cancelled) return;
        setAssistantStatus((current) =>
          current
            ? { ...current, profile: result.profile }
            : {
                status: "connected",
                profile: result.profile,
                activeRunCount: 0,
                pendingApprovalCount: 0,
                updatedAt: result.profile.updatedAt,
              },
        );
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [locale]);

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
    <div className="relative flex h-dvh min-h-0 overflow-hidden bg-white text-[#111827] dark:bg-[#121212] dark:text-zinc-50">
      <span data-testid="view-title" className="sr-only">
        {headingTitle}
      </span>
      {settingsOpen ? <span data-testid="settings-view-title" className="sr-only">{t("Settings")}</span> : null}

      {/* Leftmost 52px Icon Rail */}
      <nav
        data-testid="icon-rail"
        aria-label={t("Workspace")}
        className="hidden w-[52px] shrink-0 flex-col items-center border-r border-[#E5E7EB] bg-[#F9FAFB] px-1.5 py-3 md:flex dark:border-white/10 dark:bg-[#161617]"
      >
        <button
          type="button"
          data-testid="sidebar-toggle"
          aria-label={sidebarCollapsed ? t("Open navigation") : t("Collapse sidebar")}
          title={sidebarCollapsed ? t("Open navigation") : t("Collapse sidebar")}
          onClick={toggleSidebar}
          className="inline-flex h-8 w-8 items-center justify-center rounded-xl text-[#6B7280] transition hover:bg-[#EEF0F3] hover:text-[#111827] dark:hover:bg-white/10 dark:hover:text-white"
        >
          {sidebarCollapsed ? (
            <PanelLeft className="h-[17px] w-[17px]" />
          ) : (
            <PanelLeftClose className="h-[17px] w-[17px]" />
          )}
        </button>

        <button
          type="button"
          data-testid="rail-assistant-avatar"
          aria-label={t("Main chat")}
          title={profile?.name ?? "Phoenix"}
          onClick={() => selectView("main")}
          className="mt-2 inline-flex h-9 w-9 items-center justify-center rounded-full transition hover:scale-105"
        >
          <AssistantAvatar avatar={profile?.avatar} className="h-9 w-9" />
        </button>

        <div className="mt-4 flex flex-col items-center gap-1.5">
          {(
            [
              {
                id: "main" as ViewId,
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
                id: null,
                testId: "rail-search",
                label: t("Search"),
                icon: Search,
                active: false,
                onClick: () => setPaletteOpen(true),
              },
              {
                id: "feed" as ViewId,
                testId: "rail-feed",
                label: t("Feed"),
                icon: Newspaper,
                active: activeView === "feed",
              },
              {
                id: "ideas" as ViewId,
                testId: "rail-ideas",
                label: t("Ideas"),
                icon: Lightbulb,
                active: activeView === "ideas",
              },
              {
                id: "goals" as ViewId,
                testId: "rail-goals",
                label: t("Goals"),
                icon: CheckSquare,
                active: activeView === "goals",
              },
              {
                id: "library" as ViewId,
                testId: "rail-library",
                label: t("Library"),
                icon: LayoutGrid,
                active: activeView === "library",
              },
            ] as const
          ).map((item) => {
            const Icon = item.icon;
            return (
              <button
                key={item.testId}
                type="button"
                data-testid={item.testId}
                aria-label={item.label}
                title={item.label}
                aria-current={item.active ? "page" : undefined}
                onClick={() => {
                  if ("onClick" in item && item.onClick) item.onClick();
                  else if (item.id) selectView(item.id);
                }}
                className={cn(
                  "relative inline-flex h-9 w-9 items-center justify-center rounded-xl transition",
                  item.active
                    ? "bg-[#EEF0F3] text-[#111827] dark:bg-white/[0.1] dark:text-white"
                    : "text-[#4B5563] hover:bg-[#F3F4F6] hover:text-[#111827] dark:text-zinc-400 dark:hover:bg-white/[0.06] dark:hover:text-white",
                )}
              >
                <Icon className="h-[18px] w-[18px]" strokeWidth={1.8} />
                {"badge" in item && item.badge ? (
                  <span className="absolute right-1.5 top-1.5 h-1.5 w-1.5 rounded-full bg-[var(--accent)]" />
                ) : null}
              </button>
            );
          })}
        </div>

        <div className="relative mt-auto">
          {menuOpen ? (
            <>
              <button
                type="button"
                aria-label={t("Close")}
                onClick={() => setMenuOpen(false)}
                className="fixed inset-0 z-40 cursor-default"
              />
              <div
                data-testid="rail-menu-popover"
                className="fixed bottom-4 left-[56px] z-50 w-[224px] overflow-hidden rounded-2xl border border-[#E5E7EB] bg-white p-1.5 shadow-[0_18px_50px_-20px_rgba(17,24,39,0.35)] dark:border-white/10 dark:bg-[#1D1D20]"
              >
                <button
                  type="button"
                  data-testid="rail-menu-shortcuts"
                  onClick={() => {
                    setMenuOpen(false);
                    setShortcutsOpen(true);
                  }}
                  className="flex w-full items-center gap-2.5 rounded-xl px-3 py-2.5 text-left text-[13px] text-[#111827] transition hover:bg-[#F3F4F6] dark:text-zinc-100 dark:hover:bg-white/[0.06]"
                >
                  <Keyboard className="h-4 w-4 text-[#4B5563]" />
                  <span className="flex-1">{t("Keyboard shortcuts")}</span>
                  <span className="font-mono text-[11px] text-[#9CA3AF]">⌘/</span>
                </button>
                <button
                  type="button"
                  data-testid="rail-menu-install"
                  onClick={() => {
                    setMenuOpen(false);
                    setMenuNotice(t("Use your browser menu to install Muse Local as an app."));
                    window.setTimeout(() => setMenuNotice(null), 3200);
                  }}
                  className="flex w-full items-center gap-2.5 rounded-xl px-3 py-2.5 text-left text-[13px] text-[#111827] transition hover:bg-[#F3F4F6] dark:text-zinc-100 dark:hover:bg-white/[0.06]"
                >
                  <Download className="h-4 w-4 text-[#4B5563]" />
                  <span className="flex-1">{t("Download app")}</span>
                </button>
                <button
                  type="button"
                  data-testid="rail-menu-diagnostics"
                  onClick={() => {
                    setMenuOpen(false);
                    setDiagnosticsOpen(true);
                  }}
                  className="flex w-full items-center gap-2.5 rounded-xl px-3 py-2.5 text-left text-[13px] text-[#111827] transition hover:bg-[#F3F4F6] dark:text-zinc-100 dark:hover:bg-white/[0.06]"
                >
                  <CircleHelp className="h-4 w-4 text-[#4B5563]" />
                  <span className="flex-1">{t("Report an issue / diagnostics")}</span>
                </button>
                <div className="mx-2 my-1.5 border-t border-[#E5E7EB] dark:border-white/10" />
                <button
                  type="button"
                  data-testid="rail-menu-settings"
                  onClick={() => openSettings("general")}
                  className="flex w-full items-center gap-2.5 rounded-xl px-3 py-2.5 text-left text-[13px] text-[#111827] transition hover:bg-[#F3F4F6] dark:text-zinc-100 dark:hover:bg-white/[0.06]"
                >
                  <Settings className="h-4 w-4 text-[#4B5563]" />
                  <span className="flex-1">{t("Settings")}</span>
                  <span className="font-mono text-[11px] text-[#9CA3AF]">⌘,</span>
                </button>
              </div>
            </>
          ) : null}
          <button
            type="button"
            data-testid="rail-menu"
            aria-label={t("Menu")}
            title={t("Menu")}
            onClick={() => setMenuOpen((value) => !value)}
            className="inline-flex h-9 w-9 items-center justify-center rounded-xl text-[#111827] transition hover:bg-[#EEF0F3] dark:text-zinc-200 dark:hover:bg-white/10"
          >
            <AlignJustify className="h-[18px] w-[18px]" strokeWidth={1.8} />
          </button>
        </div>
      </nav>

      {menuNotice ? (
        <div className="fixed bottom-20 left-1/2 z-50 -translate-x-1/2 rounded-full bg-[#111827] px-4 py-2 text-[12px] text-white shadow-lg">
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
      <div className="flex min-h-0 min-w-0 flex-1 flex-col">
        {isMobile ? (
          <div className="pointer-events-none fixed inset-x-0 top-0 z-20 h-16 bg-gradient-to-b from-white via-white/90 to-transparent md:hidden dark:from-[#0b0b0c] dark:via-[#0b0b0c]/90" />
        ) : null}
        {isMobile ? (
          <div className="pointer-events-none fixed inset-x-0 top-0 z-30 flex items-center justify-between px-4 pt-3 md:hidden">
            <button
              type="button"
              data-testid="sidebar-toggle"
              aria-label={t("Open navigation")}
              onClick={() => setMobileSidebarOpen(true)}
              className="pointer-events-auto inline-flex h-9 w-9 items-center justify-center rounded-full border border-[#E5E7EB] bg-white/90 text-[#111827] shadow-sm backdrop-blur dark:border-white/10 dark:bg-zinc-900/90 dark:text-white"
            >
              <AlignJustify className="h-4 w-4" />
            </button>
            <button
              type="button"
              data-testid="mobile-more-button"
              aria-label={t("Menu")}
              onClick={() => setMenuOpen((value) => !value)}
              className="pointer-events-auto inline-flex h-9 w-9 items-center justify-center rounded-full border border-[#E5E7EB] bg-white/90 text-[#111827] shadow-sm backdrop-blur dark:border-white/10 dark:bg-zinc-900/90 dark:text-white"
            >
              <span className="text-[18px] leading-none">···</span>
            </button>
          </div>
        ) : null}

        {isMobile && menuOpen ? (
          <div
            data-testid="mobile-menu-popover"
            className="fixed right-4 top-14 z-50 w-[224px] overflow-hidden rounded-2xl border border-[#E5E7EB] bg-white p-1.5 shadow-[0_18px_50px_-20px_rgba(17,24,39,0.35)] dark:border-white/10 dark:bg-[#1D1D20]"
          >
            <button
              type="button"
              onClick={() => {
                setMenuOpen(false);
                setShortcutsOpen(true);
              }}
              className="flex w-full items-center gap-2.5 rounded-xl px-3 py-2.5 text-left text-[13px] text-[#111827] hover:bg-[#F3F4F6]"
            >
              <Keyboard className="h-4 w-4" />
              {t("Keyboard shortcuts")}
            </button>
            <button
              type="button"
              data-testid="mobile-settings-button"
              onClick={() => openSettings("general")}
              className="flex w-full items-center gap-2.5 rounded-xl px-3 py-2.5 text-left text-[13px] text-[#111827] hover:bg-[#F3F4F6]"
            >
              <Settings className="h-4 w-4" />
              {t("Settings")}
            </button>
          </div>
        ) : null}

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
              pendingSend={
                pendingSend && pendingSend.threadId === activeThreadId
                  ? pendingSend
                  : null
              }
              onPendingSendConsumed={handlePendingSendConsumed}
            />
          ) : activeView === "library" ? (
            <LibraryView filter={libraryFilter} />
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
            "fixed bottom-4 left-1/2 z-30 flex -translate-x-1/2 items-center gap-1 rounded-full border border-[#E5E7EB] bg-white/80 px-1.5 py-1.5 shadow-[0_16px_35px_-18px_rgba(17,24,39,0.35)] backdrop-blur-xl transition-all duration-200 md:hidden dark:border-white/10 dark:bg-[#1D1D20]/85",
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
                  ? "bg-[#EEF0F3] text-[#111827] dark:bg-white/[0.12] dark:text-white"
                  : "text-[#4B5563] dark:text-zinc-400",
              )}
            >
              <Icon className="h-[19px] w-[19px]" strokeWidth={1.8} />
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
          <span className="h-1.5 w-1.5 animate-pulse-soft rounded-full bg-amber-500" />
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
          <Monitor className="h-3.5 w-3.5 animate-pulse-soft" />
          {t("{count} active Run", { count: activeRuns.length })}
        </span>
      ) : null}

      {/* Floating avatar / collapsed Status Drawer trigger */}
      <div
        className={cn(
          "muse-floating-avatar fixed z-30 flex flex-col items-center gap-1.5 transition-all duration-300 md:right-5 md:top-5 max-md:left-1/2 max-md:top-3 max-md:-translate-x-1/2",
          assistantOpen
            ? "pointer-events-none scale-90 opacity-0"
            : "pointer-events-auto scale-100 opacity-100",
        )}
      >
        <button
          type="button"
          data-testid="floating-assistant-avatar"
          data-open="false"
          aria-label={t("Open assistant panel")}
          onClick={() => setAssistantOpen(true)}
          className="group pointer-events-auto flex flex-col items-center transition duration-300 hover:-translate-y-0.5"
        >
          <AssistantAvatar
            avatar={profile?.avatar}
            className="h-11 w-11 shadow-[0_12px_30px_-12px_rgba(17,24,39,0.35)] transition group-hover:shadow-[0_16px_36px_-12px_rgba(17,24,39,0.45)] sm:h-[56px] sm:w-[56px]"
          />
          <span className="mt-1.5 hidden max-w-[140px] items-center truncate rounded-full border border-[#ECEEF1] bg-white px-3.5 py-1 text-[12px] font-medium text-[#111827] shadow-[0_6px_18px_-8px_rgba(17,24,39,0.25)] dark:border-white/10 dark:bg-zinc-900 dark:text-zinc-100 sm:inline-flex">
            {profile?.name ?? "Phoenix"}
          </span>
        </button>
      </div>

      <AssistantDrawer
        open={assistantOpen}
        onClose={() => setAssistantOpen(false)}
        onOpenThread={(threadId) => {
          setActiveThreadId(threadId);
          setActiveView("main");
        }}
        onOpenSettings={(tab) => openSettings(tab ?? "general")}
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
        <div
          role="dialog"
          aria-modal="true"
          aria-label={t("Diagnostics")}
          data-testid="diagnostics-modal"
          className="fixed inset-0 z-[70] flex items-center justify-center bg-black/25 p-4 backdrop-blur-[2px]"
          onClick={(event) => {
            if (event.target === event.currentTarget) setDiagnosticsOpen(false);
          }}
        >
          <section className="muse-modal-card w-full max-w-md rounded-2xl border border-[#E5E7EB] bg-white p-5 shadow-2xl dark:border-white/10 dark:bg-[#18181B]">
            <div className="flex items-center gap-2">
              <CircleHelp className="h-4 w-4 text-[var(--accent)]" />
              <h2 className="text-[15px] font-semibold text-[#111827] dark:text-zinc-100">
                {t("Diagnostics")}
              </h2>
              <button
                type="button"
                aria-label={t("Close")}
                onClick={() => setDiagnosticsOpen(false)}
                className="ml-auto inline-flex h-8 w-8 items-center justify-center rounded-full bg-[#F3F4F6] text-[#6B7280]"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <dl className="mt-4 space-y-2 text-[12.5px]">
              <div className="flex justify-between gap-4">
                <dt className="text-[#6B7280]">{t("Control Plane version")}</dt>
                <dd className="font-mono text-[#111827] dark:text-zinc-100">
                  {overview?.version ?? "—"}
                </dd>
              </div>
              <div className="flex justify-between gap-4">
                <dt className="text-[#6B7280]">{t("Vault")}</dt>
                <dd className="text-emerald-600">{t("Unlocked")}</dd>
              </div>
              <div className="flex justify-between gap-4">
                <dt className="text-[#6B7280]">{t("Sandbox")}</dt>
                <dd className="text-[#111827] dark:text-zinc-100">
                  {overview?.sandbox.status ?? "—"}
                </dd>
              </div>
              <div className="flex justify-between gap-4">
                <dt className="text-[#6B7280]">{t("Owner")}</dt>
                <dd className="font-mono text-[#111827] dark:text-zinc-100">
                  #{session.owner.id}
                </dd>
              </div>
            </dl>
          </section>
        </div>
      ) : null}

      <span data-testid="session-owner" className="sr-only">
        Owner #{session.owner.id}
      </span>
    </div>
  );
}
