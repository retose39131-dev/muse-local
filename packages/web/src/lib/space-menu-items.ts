import {
  Download,
  ExternalLink,
  Globe,
  LayoutGrid,
  Pencil,
  Pin,
  Sparkles,
  Sticker,
  Trash2,
} from "lucide-react";
import type { Translate } from "./i18n";
import type { FloatingMenuItem } from "../components/ui/floating-menu";

export interface SpaceMenuItemsOptions {
  t: Translate;
  pinned?: boolean;
  testIdPrefix?: string;
  includeOpen?: boolean;
  includeIterate?: boolean;
  includeShare?: boolean;
  includeRename?: boolean;
  includeChangeIcon?: boolean;
  includeTogglePin?: boolean;
  includeDownload?: boolean;
  includeDelete?: boolean;
}

/**
 * Unified menu item builder shared across SpaceWorkspace, ShellRail pinned Spaces,
 * and Library Space/Artifact card menus.
 */
export function buildSpaceMenuItems({
  t,
  pinned = true,
  testIdPrefix = "space-menu",
  includeOpen = false,
  includeIterate = false,
  includeShare = false,
  includeRename = false,
  includeChangeIcon = false,
  includeTogglePin = false,
  includeDownload = false,
  includeDelete = false,
}: SpaceMenuItemsOptions): FloatingMenuItem[] {
  const testId = (action: string) => `${testIdPrefix}-${action}`;
  return [
    ...(includeOpen
      ? [
          {
            id: "open",
            label: t("Open"),
            icon: ExternalLink,
            testId: testId("open"),
          },
        ]
      : []),
    ...(includeIterate
      ? [
          {
            id: "iterate",
            label: t("Edit with Muse"),
            icon: Sparkles,
            testId: testId("iterate"),
          },
        ]
      : []),
    ...(includeShare
      ? [
          {
            id: "share",
            label: t("Share link"),
            icon: Globe,
            testId: testId("share"),
          },
        ]
      : []),
    ...(includeRename
      ? [
          {
            id: "rename",
            label: t("Rename"),
            icon: Pencil,
            testId: testId("rename"),
          },
        ]
      : []),
    ...(includeChangeIcon
      ? [
          {
            id: "icon",
            label: t("Change icon"),
            icon: Sticker,
            testId: testId("icon"),
          },
        ]
      : []),
    ...(includeTogglePin
      ? [
          {
            id: "pin",
            label: pinned ? t("Move to Library") : t("Pin to sidebar"),
            icon: pinned ? LayoutGrid : Pin,
            testId: testId("pin"),
          },
        ]
      : []),
    ...(includeDownload
      ? [
          {
            id: "download",
            label: t("Download"),
            icon: Download,
            testId: testId("download"),
          },
        ]
      : []),
    ...(includeDelete
      ? [
          {
            id: "delete",
            label: t("Delete"),
            icon: Trash2,
            danger: true,
            separatorBefore: true,
            testId: testId("delete"),
          },
        ]
      : []),
  ];
}
