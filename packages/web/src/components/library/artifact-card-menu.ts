import { Eye } from "lucide-react";
import type { ArtifactDto } from "@muse/shared";
import { triggerDownload } from "../../lib/download";
import type { Translate } from "../../lib/i18n";
import { buildSpaceMenuItems } from "../../lib/space-menu-items";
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
  const previewItems: FloatingMenuItem[] =
    artifact.kind === "markdown" && onPreview
      ? [
          {
            id: "preview",
            label: t("Safe preview"),
            icon: Eye,
            testId: "library-artifact-menu-preview",
          },
        ]
      : [];

  return [
    ...previewItems,
    ...buildSpaceMenuItems({
      t,
      pinned: artifact.pinned !== false,
      testIdPrefix: "library-artifact-menu",
      includeIterate: isHtml && Boolean(onIterate),
      includeRename: Boolean(onRename),
      includeChangeIcon: isHtml && Boolean(onChangeIcon),
      includeTogglePin: isHtml && Boolean(onTogglePin),
      includeDownload: !isHtml,
      includeDelete: true,
    }),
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
