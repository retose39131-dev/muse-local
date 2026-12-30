import { useEffect, useRef, useState, type ReactNode } from "react";
import {
  CheckSquare,
  CircleHelp,
  Download,
  Keyboard,
  LayoutGrid,
  Lightbulb,
  MessageCircle,
  Newspaper,
  PanelLeft,
  PanelLeftClose,
  Search,
} from "lucide-react";
import { useI18n } from "../../lib/i18n";
import type { ViewId } from "../../lib/navigation";
import { AppRail } from "../common/app-rail";
import { CreateSpaceDialog } from "../library/create-space-dialog";
import { Toast } from "../ui/toast";

export interface ShellRailProps {
  profileName: string;
  avatarSlot: ReactNode;
  sidebarCollapsed: boolean;
  onToggleSidebar: () => void;
  activeView: ViewId;
  hasUnreadActivity: boolean;
  isMobile: boolean;
  menuOpen: boolean;
  onMenuOpenChange: (open: boolean) => void;
  onSelectMain: () => void;
  onSelectView: (view: ViewId) => void;
  onCreateSpace?: (prompt: string) => void;
  onOpenSearch: () => void;
  onOpenShortcuts: () => void;
  onOpenDiagnostics: () => void;
  onOpenSettings: () => void;
}

export function ShellRail({
  profileName,
  avatarSlot,
  sidebarCollapsed,
  onToggleSidebar,
  activeView,
  hasUnreadActivity,
  isMobile,
  menuOpen,
  onMenuOpenChange,
  onSelectMain,
  onSelectView,
  onCreateSpace,
  onOpenSearch,
  onOpenShortcuts,
  onOpenDiagnostics,
  onOpenSettings,
}: ShellRailProps) {
  const { t } = useI18n();
  const [menuNotice, setMenuNotice] = useState<string | null>(null);
  const [createSpaceOpen, setCreateSpaceOpen] = useState(false);
  const noticeTimerRef = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      if (noticeTimerRef.current !== null) {
        window.clearTimeout(noticeTimerRef.current);
      }
    };
  }, []);

  const showInstallNotice = () => {
    setMenuNotice(t("Use your browser menu to install Muse Local as an app."));
    if (noticeTimerRef.current !== null) {
      window.clearTimeout(noticeTimerRef.current);
    }
    noticeTimerRef.current = window.setTimeout(() => {
      setMenuNotice(null);
      noticeTimerRef.current = null;
    }, 3200);
  };

  return (
    <>
      <AppRail
        ariaLabel={t("Workspace")}
        profileName={profileName}
        avatarSlot={avatarSlot}
        headerSlot={
          <button
            type="button"
            data-testid="sidebar-toggle"
            aria-label={sidebarCollapsed ? t("Open navigation") : t("Collapse sidebar")}
            title={sidebarCollapsed ? t("Open navigation") : t("Collapse sidebar")}
            onClick={onToggleSidebar}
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
            badge: hasUnreadActivity,
            onClick: onSelectMain,
          },
          {
            id: "search",
            testId: "rail-search",
            label: t("Search"),
            icon: Search,
            active: false,
            onClick: onOpenSearch,
          },
          {
            id: "feed",
            testId: "rail-feed",
            label: t("Feed"),
            icon: Newspaper,
            active: activeView === "feed",
            onClick: () => onSelectView("feed"),
          },
          {
            id: "ideas",
            testId: "rail-ideas",
            label: t("Ideas"),
            icon: Lightbulb,
            active: activeView === "ideas",
            onClick: () => onSelectView("ideas"),
          },
          {
            id: "goals",
            testId: "rail-goals",
            label: t("Goals"),
            icon: CheckSquare,
            active: activeView === "goals",
            onClick: () => onSelectView("goals"),
          },
          {
            id: "library",
            testId: "rail-library",
            label: t("Library"),
            icon: LayoutGrid,
            active: activeView === "library",
            onClick: () => onSelectView("library"),
          },
        ]}
        onCreate={() => {
          if (onCreateSpace) setCreateSpaceOpen(true);
          else onSelectView("library");
        }}
        createLabel={t("Create space")}
        createTestId="rail-create-space"
        footerSlot={
          <button
            type="button"
            data-testid="rail-download"
            aria-label={t("Download app")}
            title={t("Download app")}
            onClick={showInstallNotice}
            className="inline-flex h-14 w-[72px] items-center justify-center"
          >
            <span className="inline-flex size-11 items-center justify-center rounded-full text-text-primary transition-colors duration-200 hover:bg-fill-secondary">
              <Download className="size-5" strokeWidth={1.8} />
            </span>
          </button>
        }
        menuLabel={t("Menu")}
        menuOpen={!isMobile && menuOpen}
        onMenuOpenChange={(value) => onMenuOpenChange(isMobile ? false : value)}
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
          onMenuOpenChange(false);
          if (id === "shortcuts") onOpenShortcuts();
          else if (id === "install") showInstallNotice();
          else if (id === "diagnostics") onOpenDiagnostics();
        }}
        onPreferencesClick={() => {
          onMenuOpenChange(false);
          onOpenSettings();
        }}
        preferencesLabel={t("Settings")}
        preferencesShortcut="⌘,"
      />

      <CreateSpaceDialog
        open={createSpaceOpen}
        onClose={() => setCreateSpaceOpen(false)}
        onSubmit={(prompt) => onCreateSpace?.(prompt)}
      />

      <Toast message={menuNotice} testId="shell-rail-toast" />
    </>
  );
}
