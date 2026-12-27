import {
  FileText,
  Film,
  FolderOpen,
  Globe,
  Image as ImageIcon,
  LayoutGrid,
  Mic,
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
  ) => (
    <Button
      key={testId}
      type="button"
      variant={libraryFilter === id ? "secondary" : "ghost"}
      size="default"
      data-testid={testId}
      onClick={() => onLibraryFilterChange(id)}
      className={cn(
        "h-9 w-full justify-start gap-2 rounded-12 px-2 text-body-muse",
        libraryFilter === id
          ? "bg-fill-secondary-elevated text-text-primary"
          : "text-text-primary hover:bg-fill-secondary",
      )}
    >
      <Icon data-icon="inline-start" strokeWidth={1.7} />
      <span className="truncate">{t(label)}</span>
    </Button>
  );

  return (
    <>
      <div className="flex flex-col gap-0.5 pt-1">
        <p className="px-2 py-1.5 text-subheadline-medium text-text-secondary">
          {t("Files")}
        </p>
        {libraryItem("web", "Spaces", Globe, "library-filter-web")}
        {libraryItem("documents", "Documents", FileText, "library-filter-documents")}
        {libraryItem("all", "All artifacts", LayoutGrid, "library-filter-all")}
      </div>
      <div className="mt-4 flex flex-col gap-0.5">
        <p className="px-2 py-1.5 text-subheadline-medium text-text-secondary">
          {t("Media")}
        </p>
        {libraryItem("images", "Images", ImageIcon, "library-filter-images")}
        {libraryItem("videos", "Videos", Film, "library-filter-videos")}
        {libraryItem("podcasts", "Podcasts", Mic, "library-filter-podcasts")}
      </div>
      <div className="mt-auto pt-3">
        <Button
          type="button"
          variant={libraryFilter === "system" ? "secondary" : "ghost"}
          size="default"
          data-testid="library-system-files"
          onClick={() => onLibraryFilterChange("system")}
          className={cn(
            "h-9 w-full justify-start gap-2 rounded-12 px-2 text-body-muse",
            libraryFilter === "system"
              ? "bg-fill-secondary-elevated text-text-primary"
              : "text-text-primary hover:bg-fill-secondary",
          )}
        >
          <FolderOpen data-icon="inline-start" strokeWidth={1.7} />
          {t("System files")}
        </Button>
      </div>
    </>
  );
}
