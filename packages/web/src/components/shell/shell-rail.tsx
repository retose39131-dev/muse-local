import { useEffect, useRef, useState, type ReactNode } from "react";
import {
  CheckSquare,
  CircleHelp,
  Download,
  ExternalLink,
  Keyboard,
  LayoutGrid,
  Lightbulb,
  MessageCircle,
  Newspaper,
  Pencil,
  Search,
  Sparkles,
  Sticker,
  Trash2,
} from "lucide-react";
import type { ArtifactDto, SpaceIconId } from "@muse/shared";
import { useI18n } from "../../lib/i18n";
import type { ViewId } from "../../lib/navigation";
import { AppRail } from "../common/app-rail";
import { SpaceIcon } from "../common/space-icon";
import {
  ChangeSpaceIconDialog,
  RenameSpaceDialog,
} from "../library/space-dialogs";
import { ConfirmDialog } from "../ui/confirm-dialog";
import { FloatingMenu, type FloatingMenuItem } from "../ui/floating-menu";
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
  const [menuNotice, setMenuNotice] = useState<string | null>(null);
  const [spaceMenu, setSpaceMenu] = useState<{
    space: ArtifactDto;
    position: { x: number; y: number };
  } | null>(null);
  const [renameTarget, setRenameTarget] = useState<ArtifactDto | null>(null);
  const [iconTarget, setIconTarget] = useState<ArtifactDto | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<ArtifactDto | null>(null);
  const [dialogBusy, setDialogBusy] = useState(false);
  const noticeTimerRef = useRef<number | null>(null);
  const mountedRef = useRef(true);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      if (noticeTimerRef.current !== null) {
        window.clearTimeout(noticeTimerRef.current);
      }
    };
  }, []);

  useEffect(() => {
    if (menuOpen) setSpaceMenu(null);
  }, [menuOpen]);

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

  const spaceMenuItems: FloatingMenuItem[] = [
    {
      id: "open",
      label: t("Open"),
      icon: ExternalLink,
      testId: "rail-space-menu-open",
    },
    ...(onIterateSpace
      ? [
          {
            id: "iterate",
            label: t("Edit with Muse"),
            icon: Sparkles,
            testId: "rail-space-menu-iterate",
          },
        ]
      : []),
    ...(onRenameSpace
      ? [
          {
            id: "rename",
            label: t("Rename"),
            icon: Pencil,
            testId: "rail-space-menu-rename",
          },
        ]
      : []),
    ...(onChangeSpaceIcon
      ? [
          {
            id: "icon",
            label: t("Change icon"),
            icon: Sticker,
            testId: "rail-space-menu-icon",
          },
        ]
      : []),
    ...(onTogglePinSpace
      ? [
          {
            id: "pin",
            label: t("Move to Library"),
            icon: LayoutGrid,
            testId: "rail-space-menu-pin",
          },
        ]
      : []),
    ...(onDeleteSpace
      ? [
          {
            id: "delete",
            label: t("Delete"),
            icon: Trash2,
            danger: true,
            separatorBefore: true,
            testId: "rail-space-menu-delete",
          },
        ]
      : []),
  ];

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
          else if (id === "rename") setRenameTarget(target);
          else if (id === "icon") setIconTarget(target);
          else if (id === "pin") void onTogglePinSpace?.(target);
          else if (id === "delete") setDeleteTarget(target);
        }}
      />

      <RenameSpaceDialog
        open={renameTarget !== null}
        initialTitle={renameTarget?.title ?? ""}
        busy={dialogBusy}
        onClose={() => {
          if (!dialogBusy) setRenameTarget(null);
        }}
        onConfirm={(nextTitle) => {
          const target = renameTarget;
          if (!target || !onRenameSpace || dialogBusy) return;
          setDialogBusy(true);
          void onRenameSpace(target.id, nextTitle)
            .then((updated) => {
              if (mountedRef.current && updated) setRenameTarget(null);
            })
            .finally(() => {
              if (mountedRef.current) setDialogBusy(false);
            });
        }}
      />

      <ChangeSpaceIconDialog
        open={iconTarget !== null}
        title={iconTarget?.title ?? ""}
        initialIcon={iconTarget?.icon}
        busy={dialogBusy}
        onClose={() => {
          if (!dialogBusy) setIconTarget(null);
        }}
        onConfirm={(nextIcon) => {
          const target = iconTarget;
          if (!target || !onChangeSpaceIcon || dialogBusy) return;
          setDialogBusy(true);
          void onChangeSpaceIcon(target.id, nextIcon)
            .then((updated) => {
              if (mountedRef.current && updated) setIconTarget(null);
            })
            .finally(() => {
              if (mountedRef.current) setDialogBusy(false);
            });
        }}
      />

      <ConfirmDialog
        open={deleteTarget !== null}
        title={t("Delete {title}?", { title: deleteTarget?.title ?? "" })}
        description={t(
          "This permanently deletes this Space. This action cannot be undone.",
        )}
        confirmLabel={t("Delete")}
        cancelLabel={t("Cancel")}
        busy={dialogBusy}
        testId="rail-space-delete-dialog"
        onCancel={() => {
          if (!dialogBusy) setDeleteTarget(null);
        }}
        onConfirm={() => {
          const target = deleteTarget;
          if (!target || !onDeleteSpace || dialogBusy) return;
          setDialogBusy(true);
          void onDeleteSpace(target.id)
            .then((ok) => {
              if (mountedRef.current && ok) setDeleteTarget(null);
            })
            .finally(() => {
              if (mountedRef.current) setDialogBusy(false);
            });
        }}
      />

      <Toast message={menuNotice} testId="shell-rail-toast" />
    </>
  );
}
