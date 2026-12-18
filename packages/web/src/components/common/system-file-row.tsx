import { FileText, Folder } from "lucide-react";
import type { SystemFileEntryDto } from "@muse/shared";
import { useI18n } from "../../lib/i18n";
import { formatFileModifiedLabel } from "../../lib/time";

function formatBytes(size: number | null): string {
  if (size === null) return "";
  if (size < 1024) return `${size} B`;
  if (size < 1024 * 1024) return `${(size / 1024).toFixed(1)} KB`;
  return `${(size / (1024 * 1024)).toFixed(1)} MB`;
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
      className="group h-12 cursor-pointer rounded-16 transition-colors duration-150 hover:bg-fill-secondary-elevated"
    >
      <td className="pl-4 pr-3">
        <div className="flex min-w-0 items-center gap-3">
          <span
            className={
              isDirectory
                ? "flex size-8 shrink-0 items-center justify-center rounded-10 bg-accent-soft text-accent"
                : "flex size-8 shrink-0 items-center justify-center rounded-10 bg-fill-secondary text-text-secondary"
            }
          >
            {isDirectory ? (
              <Folder className="size-4" />
            ) : (
              <FileText className="size-4" />
            )}
          </span>
          <span className="truncate text-footnote text-text-primary">
            {entry.name}
          </span>
        </div>
      </td>
      <td className="px-3 text-footnote text-text-secondary">
        {isDirectory ? t("文件夹") : fileTypeLabel(entry.name)}
      </td>
      <td className="whitespace-nowrap px-3 text-footnote text-text-secondary">
        {isDirectory
          ? ""
          : formatFileModifiedLabel(entry.updatedAt, now, locale)}
      </td>
      <td className="whitespace-nowrap pl-3 pr-4 text-right text-footnote text-text-secondary">
        {isDirectory ? "" : formatBytes(entry.size)}
      </td>
    </tr>
  );
}
