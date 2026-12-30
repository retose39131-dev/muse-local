import { Download, LayoutGrid, Pencil, Pin, Sticker, Trash2 } from "lucide-react";
import type { ArtifactDto } from "@muse/shared";
import { triggerDownload } from "../../lib/download";
import type { Translate } from "../../lib/i18n";
import { artifactContentUrl } from "../../lib/urls";
import type { FloatingMenuItem } from "../ui/floating-menu";

export interface ArtifactCardMenuOptions {
  artifact: ArtifactDto;
  isHtml: boolean;
  t: Translate;
  onRename?: () => void;
  onChangeIcon?: () => void;
  onTogglePin?: () => void;
}

/** Shared context / "..." menu items for Space & Artifact grid cards and list rows. */
export function buildArtifactCardMenuItems({
  artifact,
  isHtml,
  t,
  onRename,
  onChangeIcon,
  onTogglePin,
}: ArtifactCardMenuOptions): FloatingMenuItem[] {
  const isPinned = artifact.pinned !== false;
  return [
    ...(isHtml && onTogglePin
      ? [
          {
            id: "pin",
            label: isPinned ? t("Move to Library") : t("Pin to sidebar"),
            icon: isPinned ? LayoutGrid : Pin,
            testId: "library-artifact-menu-pin",
          },
        ]
      : []),
    ...(isHtml && onRename
      ? [
          {
            id: "rename",
            label: t("Rename"),
            icon: Pencil,
            testId: "library-artifact-menu-rename",
          },
        ]
      : []),
    ...(isHtml && onChangeIcon
      ? [
          {
            id: "icon",
            label: t("Change icon"),
            icon: Sticker,
            testId: "library-artifact-menu-icon",
          },
        ]
      : []),
    ...(!isHtml
      ? [
          {
            id: "download",
            label: t("Download"),
            icon: Download,
            testId: "library-artifact-menu-download",
          },
        ]
      : []),
    {
      id: "delete",
      label: t("Delete"),
      icon: Trash2,
      danger: true,
      separatorBefore: true,
      testId: "library-artifact-menu-delete",
    },
  ];
}

export function handleArtifactCardMenuSelect(
  id: string,
  artifact: ArtifactDto,
  handlers: {
    onTogglePin?: () => void;
    onRename?: () => void;
    onChangeIcon?: () => void;
    onDelete: () => void;
  },
): void {
  if (id === "pin") handlers.onTogglePin?.();
  else if (id === "rename") handlers.onRename?.();
  else if (id === "icon") handlers.onChangeIcon?.();
  else if (id === "download") {
    triggerDownload(artifactContentUrl(artifact.id, true), artifact.fileName);
  } else if (id === "delete") {
    handlers.onDelete();
  }
}
