import { FileText, Folder } from "lucide-react";
import type { SystemFileEntryDto } from "@muse/shared";
import { formatBytes } from "../../lib/format";
import {
  translateText,
  useI18n,
  zhTranslations,
  type Locale,
} from "../../lib/i18n";
import { formatFileModifiedLabel, formatRelativeTime } from "../../lib/time";

const WORKSPACE_DIRECTORY_DESCRIPTION = "Sandbox workspace directory";

function localizeEntryDescription(
  entry: SystemFileEntryDto,
  locale: Locale,
  t: (text: string) => string,
): string | null {
  if (!entry.description || entry.isCore) return null;
  if (
    entry.description === WORKSPACE_DIRECTORY_DESCRIPTION ||
    entry.description === zhTranslations[WORKSPACE_DIRECTORY_DESCRIPTION]
  ) {
    return t(WORKSPACE_DIRECTORY_DESCRIPTION);
  }
  return translateText(locale, entry.description);
}

function fileTypeLabel(name: string): string {
  const extension = name.includes(".")
    ? name.slice(name.lastIndexOf(".") + 1).toLowerCase()
    : "";
  if (["png", "jpg", "jpeg", "gif", "webp", "bmp", "svg", "avif"].includes(extension)) {
    return "Image";
  }
  if (["pdf"].includes(extension)) return "PDF";
  if (
    ["bin", "zip", "gz", "tar", "7z", "rar", "exe", "mp3", "wav", "mp4", "mov", "webm"].includes(
      extension,
    )
  ) {
    return "Binary";
  }
  return "Text";
}

interface SystemFileRowProps {
  entry: SystemFileEntryDto;
  now?: Date;
  onOpen: (entry: SystemFileEntryDto) => void;
  onContextMenu?: (event: React.MouseEvent, entry: SystemFileEntryDto) => void;
}

export function SystemFileRow({
  entry,
  now,
  onOpen,
  onContextMenu,
}: SystemFileRowProps) {
  const { t, locale } = useI18n();
  const isDirectory = entry.kind === "directory";
  const localizedDescription = localizeEntryDescription(entry, locale, t);
  return (
    <tr
      data-testid="system-file-row"
      data-kind={entry.kind}
      data-path={entry.path}
      data-core={entry.isCore ? "true" : "false"}
      tabIndex={0}
      onClick={() => onOpen(entry)}
      onKeyDown={(event) => {
        if (event.key === "Enter" || event.key === " ") {
          event.preventDefault();
          onOpen(entry);
        }
      }}
      onContextMenu={(event) => onContextMenu?.(event, entry)}
      className="group min-h-12 cursor-pointer rounded-16 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-accent"
    >
      <td className="rounded-l-16 border-b border-fill-divider py-2.5 pl-4 pr-3 transition-colors duration-150 group-hover:bg-fill-secondary-elevated">
        <div className="flex min-w-0 items-center gap-3">
          <span
            className={
              isDirectory
                ? "muse-folder-icon-tile flex size-8 shrink-0 items-center justify-center rounded-8"
                : "flex size-8 shrink-0 items-center justify-center rounded-8 bg-fill-secondary text-text-secondary"
            }
          >
            {isDirectory ? (
              <Folder className="size-4" strokeWidth={1.8} aria-hidden="true" />
            ) : (
              <FileText className="size-4" aria-hidden="true" />
            )}
          </span>
          <div className="min-w-0">
            <span className="block truncate text-footnote text-text-primary">
              {entry.name}
            </span>
            {localizedDescription ? (
              <span
                data-testid="system-file-description"
                className="block truncate text-caption-1 text-text-secondary"
              >
                {localizedDescription}
              </span>
            ) : null}
          </div>
        </div>
      </td>
      <td
        data-testid="system-file-type"
        className="border-b border-fill-divider px-3 text-footnote text-text-secondary transition-colors duration-150 group-hover:bg-fill-secondary-elevated"
      >
        {isDirectory ? t("Folder") : t(fileTypeLabel(entry.name))}
      </td>
      <td className="whitespace-nowrap border-b border-fill-divider px-3 text-footnote text-text-secondary transition-colors duration-150 group-hover:bg-fill-secondary-elevated">
        {isDirectory
          ? ""
          : locale === "zh-CN" &&
              entry.updatedAt &&
              (now ?? new Date()).getTime() - new Date(entry.updatedAt).getTime() <
                86_400_000
            ? formatRelativeTime(entry.updatedAt, now, locale)
            : formatFileModifiedLabel(entry.updatedAt, now, locale)}
      </td>
      <td className="whitespace-nowrap rounded-r-16 border-b border-fill-divider pl-3 pr-4 text-right text-footnote text-text-secondary transition-colors duration-150 group-hover:bg-fill-secondary-elevated">
        {isDirectory ? "" : formatBytes(entry.size)}
      </td>
    </tr>
  );
}
