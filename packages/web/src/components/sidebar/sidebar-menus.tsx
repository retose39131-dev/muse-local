import { Archive, Pencil, Pin, Trash2 } from "lucide-react";
import type { ThreadDto } from "@muse/shared";
import { useI18n } from "../../lib/i18n";
import { ConfirmDialog } from "../ui/confirm-dialog";
import { FloatingMenu, type FloatingMenuItem } from "../ui/floating-menu";
import { displayTitle } from "./sidebar-thread-list";

export interface SidebarOptionsMenuProps {
  position: { x: number; y: number } | null;
  keepPanelOpen: boolean;
  showArchived: boolean;
  onClose: () => void;
  onKeepPanelOpenChange: (value: boolean) => void;
  onShowArchivedChange: (value: boolean) => void;
}

export function SidebarOptionsMenu({
  position,
  keepPanelOpen,
  showArchived,
  onClose,
  onKeepPanelOpenChange,
  onShowArchivedChange,
}: SidebarOptionsMenuProps) {
  const { t } = useI18n();
  return (
    <FloatingMenu
      position={position}
      testId="side-chat-options-menu"
      onClose={onClose}
      items={[
        {
          id: "keep-panel",
          label: t("Keep chat panel open"),
          testId: "side-chat-options-keep",
        },
        {
          id: "show-archived",
          label: showArchived
            ? t("Hide archived chats")
            : t("Show archived chats"),
          testId: "side-chat-options-archived",
        },
      ]}
      onSelect={(id) => {
        onClose();
        if (id === "keep-panel") onKeepPanelOpenChange(!keepPanelOpen);
        if (id === "show-archived") onShowArchivedChange(!showArchived);
      }}
    />
  );
}

export interface SidebarThreadMenuProps {
  position: { x: number; y: number } | null;
  thread: ThreadDto | null;
  onClose: () => void;
  onSelect: (id: string, thread: ThreadDto) => void;
}

export function SidebarThreadMenu({
  position,
  thread,
  onClose,
  onSelect,
}: SidebarThreadMenuProps) {
  const { t } = useI18n();
  const items: FloatingMenuItem[] = thread
    ? [
        {
          id: "pin",
          label: thread.pinned ? t("Unpin") : t("Pin"),
          icon: Pin,
          testId: "side-chat-menu-pin",
        },
        {
          id: "rename",
          label: t("Rename"),
          icon: Pencil,
          testId: "side-chat-menu-rename",
        },
        {
          id: "archive",
          label: thread.archived ? t("Unarchive") : t("Archive"),
          icon: Archive,
          testId: "side-chat-menu-archive",
        },
        {
          id: "delete",
          label: t("Delete"),
          icon: Trash2,
          danger: true,
          testId: "side-chat-menu-delete",
        },
      ]
    : [];
  return (
    <FloatingMenu
      position={position}
      items={items}
      onClose={onClose}
      onSelect={(id) => {
        if (thread) onSelect(id, thread);
      }}
    />
  );
}

export interface SidebarDeleteThreadDialogProps {
  thread: ThreadDto | null;
  onConfirm: (thread: ThreadDto) => void;
  onCancel: () => void;
}

export function SidebarDeleteThreadDialog({
  thread,
  onConfirm,
  onCancel,
}: SidebarDeleteThreadDialogProps) {
  const { t } = useI18n();
  return (
    <ConfirmDialog
      open={thread !== null}
      title={t("Delete Side Chat?")}
      description={
        thread
          ? t("This permanently deletes {name}. This action cannot be undone.", {
              name: displayTitle(thread, t),
            })
          : undefined
      }
      confirmLabel={t("Delete")}
      cancelLabel={t("Cancel")}
      onConfirm={() => {
        if (thread) onConfirm(thread);
      }}
      onCancel={onCancel}
    />
  );
}
