import { useEffect, useState, type ReactNode } from "react";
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
import type { ArtifactDto, SpaceIconId } from "@muse/shared";
import { useSpaceActions } from "../../hooks/use-space-actions";
import { useTransientToast } from "../../hooks/use-transient-toast";
import { useI18n } from "../../lib/i18n";
import type { ViewId } from "../../lib/navigation";
import { buildSpaceMenuItems } from "../../lib/space-menu-items";
import { AppRail } from "../common/app-rail";
import { SpaceActionDialogs } from "../common/space-action-dialogs";
import { SpaceIcon } from "../common/space-icon";
import { FloatingMenu } from "../ui/floating-menu";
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
  onIterateSpace?: (space: ArtifactDto) => void;
  onRenameSpace?: (artifactId: string, title: string) => Promise<ArtifactDto | null>;
  onChangeSpaceIcon?: (artifactId: string, icon: SpaceIconId) => Promise<ArtifactDto | null>;
  onTogglePinSpace?: (artifact: ArtifactDto) => Promise<ArtifactDto | null>;
  onDeleteSpace?: (artifactId: string) => Promise<boolean>;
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
  onIterateSpace,
  onRenameSpace,
  onChangeSpaceIcon,
  onTogglePinSpace,
  onDeleteSpace,
  onOpenSearch,
  onOpenShortcuts,
  onOpenDiagnostics,
  onOpenSettings,
}: ShellRailProps) {
  const { t } = useI18n();
  const toast = useTransientToast(3200);
  const spaceActions = useSpaceActions({
    onRename: onRenameSpace,
    onChangeIcon: onChangeSpaceIcon,
    onDelete: onDeleteSpace,
  });
  const [spaceMenu, setSpaceMenu] = useState<{
    space: ArtifactDto;
    position: { x: number; y: number };
  } | null>(null);

  useEffect(() => {
    if (menuOpen) setSpaceMenu(null);
  }, [menuOpen]);

  const spaceMenuItems = buildSpaceMenuItems({
    t,
    pinned: true,
    testIdPrefix: "rail-space-menu",
    includeOpen: true,
    includeIterate: Boolean(onIterateSpace),
    includeRename: Boolean(onRenameSpace),
    includeChangeIcon: Boolean(onChangeSpaceIcon),
    includeTogglePin: Boolean(onTogglePinSpace),
    includeDelete: Boolean(onDeleteSpace),
  });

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
          onContextMenu: (event) => {
            event.preventDefault();
            onMenuOpenChange(false);
            const rect = event.currentTarget.getBoundingClientRect();
            const x =
              event.clientX > 0
                ? Math.max(rect.right + 4, event.clientX)
                : rect.right + 4;
            const y = event.clientY > 0 ? event.clientY : rect.top;
            setSpaceMenu({ space, position: { x, y } });
          },
        }))}
        onCreate={onCreateSpace}
        createLabel={t("Create space")}
        createTestId="rail-create-space"
        menuLabel={t("Menu")}
        menuOpen={!isMobile && menuOpen}
        onMenuOpenChange={(value) => {
          if (value) setSpaceMenu(null);
          onMenuOpenChange(isMobile ? false : value);
        }}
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
          else if (id === "install") {
            toast.show(
              t("Use your browser menu to install Muse Local as an app."),
            );
          } else if (id === "diagnostics") onOpenDiagnostics();
        }}
        onPreferencesClick={() => {
          onMenuOpenChange(false);
          onOpenSettings();
        }}
        preferencesLabel={t("Settings")}
        preferencesShortcut="⌘,"
      />

      <FloatingMenu
        position={spaceMenu?.position ?? null}
        items={spaceMenuItems}
        testId="rail-pinned-space-menu"
        onClose={() => setSpaceMenu(null)}
        onSelect={(id) => {
          const target = spaceMenu?.space ?? null;
          setSpaceMenu(null);
          if (!target) return;
          if (id === "open") onSelectSpace(target);
          else if (id === "iterate") onIterateSpace?.(target);
          else if (id === "rename") spaceActions.openRename(target);
          else if (id === "icon") spaceActions.openChangeIcon(target);
          else if (id === "pin") void onTogglePinSpace?.(target);
          else if (id === "delete") spaceActions.openDelete(target);
        }}
      />

      <SpaceActionDialogs
        renameTarget={spaceActions.renameTarget}
        iconTarget={spaceActions.iconTarget}
        deleteTarget={spaceActions.deleteTarget}
        busy={spaceActions.dialogBusy}
        deleteTestId="rail-space-delete-dialog"
        onCloseRename={spaceActions.closeRename}
        onConfirmRename={spaceActions.confirmRename}
        onCloseChangeIcon={spaceActions.closeChangeIcon}
        onConfirmChangeIcon={spaceActions.confirmChangeIcon}
        onCloseDelete={spaceActions.closeDelete}
        onConfirmDelete={spaceActions.confirmDelete}
      />

      <Toast message={toast.message} testId="shell-rail-toast" />
    </>
  );
}
