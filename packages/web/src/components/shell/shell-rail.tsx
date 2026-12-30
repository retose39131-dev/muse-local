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
  Search,
} from "lucide-react";
import type { ArtifactDto } from "@muse/shared";
import { useI18n } from "../../lib/i18n";
import type { ViewId } from "../../lib/navigation";
import { AppRail } from "../common/app-rail";
import { SpaceIcon } from "../common/space-icon";
import { Toast } from "../ui/toast";

export interface ShellRailProps {
  profileName: string;
  avatarSlot: ReactNode;
  showAvatar: boolean;
  onAvatarClick: () => void;
  activeView: ViewId;
  activeSpaceId: string | null;
  pinnedSpaces: ArtifactDto[];
  hasUnreadActivity: boolean;
  isMobile: boolean;
  menuOpen: boolean;
  onMenuOpenChange: (open: boolean) => void;
  onSelectMain: () => void;
  onSelectView: (view: ViewId) => void;
  onSelectSpace: (space: ArtifactDto) => void;
  onCreateSpace: () => void;
  onOpenSearch: () => void;
  onOpenShortcuts: () => void;
  onOpenDiagnostics: () => void;
  onOpenSettings: () => void;
}

export function ShellRail({
  profileName,
  avatarSlot,
  showAvatar,
  onAvatarClick,
  activeView,
  activeSpaceId,
  pinnedSpaces,
  hasUnreadActivity,
  isMobile,
  menuOpen,
  onMenuOpenChange,
  onSelectMain,
  onSelectView,
  onSelectSpace,
  onCreateSpace,
  onOpenSearch,
  onOpenShortcuts,
  onOpenDiagnostics,
  onOpenSettings,
}: ShellRailProps) {
  const { t } = useI18n();
  const [menuNotice, setMenuNotice] = useState<string | null>(null);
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
        showAvatar={showAvatar}
        onAvatarClick={onAvatarClick}
        items={[
          {
            id: "main",
            testId: "rail-chat",
            label: t("Main chat"),
            icon: MessageCircle,
            active: !activeSpaceId && activeView === "main",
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
            active: !activeSpaceId && activeView === "feed",
            onClick: () => onSelectView("feed"),
          },
          {
            id: "ideas",
            testId: "rail-ideas",
            label: t("Ideas"),
            icon: Lightbulb,
            active: !activeSpaceId && activeView === "ideas",
            onClick: () => onSelectView("ideas"),
          },
          {
            id: "goals",
            testId: "rail-goals",
            label: t("Goals"),
            icon: CheckSquare,
            active: !activeSpaceId && activeView === "goals",
            onClick: () => onSelectView("goals"),
          },
          {
            id: "library",
            testId: "rail-library",
            label: t("Library"),
            icon: LayoutGrid,
            dividerBefore: true,
            active: !activeSpaceId && activeView === "library",
            onClick: () => onSelectView("library"),
          },
        ]}
        pinnedItems={pinnedSpaces.map((space) => ({
          id: space.id,
          label: space.title,
          active: activeSpaceId === space.id,
          testId: "rail-pinned-space",
          iconSlot: (
            <SpaceIcon icon={space.icon} title={space.title} size="sm" />
          ),
          onClick: () => onSelectSpace(space),
        }))}
        onCreate={onCreateSpace}
        createLabel={t("Create space")}
        createTestId="rail-create-space"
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

      <Toast message={menuNotice} testId="shell-rail-toast" />
    </>
  );
}
