import {
  Download,
  Eye,
  LayoutGrid,
  Pencil,
  Pin,
  Sparkles,
  Sticker,
  Trash2,
} from "lucide-react";
import type { ArtifactDto } from "@muse/shared";
import { triggerDownload } from "../../lib/download";
import type { Translate } from "../../lib/i18n";
import { artifactContentUrl } from "../../lib/urls";
import type { FloatingMenuItem } from "../ui/floating-menu";

export interface ArtifactCardMenuOptions {
  artifact: ArtifactDto;
  isHtml: boolean;
  t: Translate;
  onPreview?: () => void;
  onIterate?: () => void;
  onRename?: () => void;
  onChangeIcon?: () => void;
  onTogglePin?: () => void;
}

/** Shared context / "..." menu items for Space & Artifact grid cards and list rows. */
export function buildArtifactCardMenuItems({
  artifact,
  isHtml,
  t,
  onPreview,
  onIterate,
  onRename,
  onChangeIcon,
  onTogglePin,
}: ArtifactCardMenuOptions): FloatingMenuItem[] {
  const isPinned = artifact.pinned !== false;
  return [
    ...(artifact.kind === "markdown" && onPreview
      ? [
          {
            id: "preview",
            label: t("Safe preview"),
            icon: Eye,
            testId: "library-artifact-menu-preview",
          },
        ]
      : []),
    ...(isHtml && onIterate
      ? [
          {
            id: "iterate",
            label: t("Edit with Muse"),
            icon: Sparkles,
            testId: "library-artifact-menu-iterate",
          },
        ]
      : []),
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
    onPreview?: () => void;
    onIterate?: () => void;
    onTogglePin?: () => void;
    onRename?: () => void;
    onChangeIcon?: () => void;
    onDelete: () => void;
  },
): void {
  if (id === "preview") handlers.onPreview?.();
  else if (id === "iterate") handlers.onIterate?.();
  else if (id === "pin") handlers.onTogglePin?.();
  else if (id === "rename") handlers.onRename?.();
  else if (id === "icon") handlers.onChangeIcon?.();
  else if (id === "download") {
    triggerDownload(artifactContentUrl(artifact.id, true), artifact.fileName);
  } else if (id === "delete") {
    handlers.onDelete();
  }
}
