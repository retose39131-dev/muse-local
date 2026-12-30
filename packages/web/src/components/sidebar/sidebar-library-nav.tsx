import {
  AudioLines,
  FileText,
  Film,
  FolderOpen,
  Globe,
  Image as ImageIcon,
  type LucideIcon,
} from "lucide-react";
import type { LibraryFilter } from "../views/library-view";
import { useI18n } from "../../lib/i18n";
import { cn } from "../../lib/utils";
import { Button } from "../ui/button";

interface SidebarLibraryNavProps {
  libraryFilter: LibraryFilter;
  onLibraryFilterChange: (filter: LibraryFilter) => void;
}

/**
 * 240px Library navigation sidebar matching real Meta Muse:
 * - Files: Spaces, Documents only (no "All artifacts").
 * - Media: Images, Videos, Podcasts (waveform icon).
 * - Bottom-pinned: System files.
 * - Active row uses crisp 12px rounded rectangle (`rounded-[12px]`).
 */
export function SidebarLibraryNav({
  libraryFilter,
  onLibraryFilterChange,
}: SidebarLibraryNavProps) {
  const { t } = useI18n();
  const libraryItem = (
    id: LibraryFilter,
    label: string,
    Icon: LucideIcon,
    testId: string,
  ) => {
    const active = libraryFilter === id;
    return (
      <Button
        key={testId}
        type="button"
        variant={active ? "secondary" : "ghost"}
        size="default"
        data-testid={testId}
        aria-current={active ? "page" : undefined}
        onClick={() => onLibraryFilterChange(id)}
        className={cn(
          "h-10 w-full justify-start gap-2.5 rounded-[12px] px-2.5 text-subheadline-medium",
          active
            ? "bg-fill-secondary text-text-primary hover:bg-fill-secondary"
            : "text-text-primary hover:bg-fill-secondary/70",
        )}
      >
        <Icon data-icon="inline-start" strokeWidth={1.65} />
        <span className="truncate">{t(label)}</span>
      </Button>
    );
  };

  return (
    <>
      <div className="flex flex-col gap-0.5 pt-1">
        <p className="px-2.5 py-1.5 text-footnote font-medium text-text-secondary">
          {t("Files")}
        </p>
        {libraryItem("web", "Spaces", Globe, "library-filter-web")}
        {libraryItem("documents", "Documents", FileText, "library-filter-documents")}
      </div>
      <div className="mt-4 flex flex-col gap-0.5">
        <p className="px-2.5 py-1.5 text-footnote font-medium text-text-secondary">
          {t("Media")}
        </p>
        {libraryItem("images", "Images", ImageIcon, "library-filter-images")}
        {libraryItem("videos", "Videos", Film, "library-filter-videos")}
        {libraryItem("podcasts", "Podcasts", AudioLines, "library-filter-podcasts")}
      </div>
      <div className="mt-auto pt-3">
        {libraryItem("system", "System files", FolderOpen, "library-system-files")}
      </div>
    </>
  );
}
