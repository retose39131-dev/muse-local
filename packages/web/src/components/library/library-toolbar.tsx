import { useState } from "react";
import {
  AudioLines,
  FileText,
  Film,
  Globe,
  Image as ImageIcon,
  ListFilter,
  Plus,
  RefreshCw,
  Search,
  Trash2,
  X,
} from "lucide-react";
import type { ArtifactDto } from "@muse/shared";
import type { LibraryFilter } from "../../hooks/use-library";
import { useI18n } from "../../lib/i18n";
import { Button } from "../ui/button";
import { FloatingMenu, menuPositionFromTrigger } from "../ui/floating-menu";
import {
  InputGroup,
  InputGroupAddon,
  InputGroupInput,
} from "../ui/input-group";
import { SegmentedControl } from "../ui/segmented-control";
import { Spinner } from "../ui/spinner";

const CREATE_SPACE_LIBRARY_PROMPT =
  "Create a new Space in my Library and call create_space directly to publish it under Spaces.";

export const LIBRARY_SECTIONS: Record<
  LibraryFilter,
  { title: string; createLabel: string; prompt: string; emptyTitle: string }
> = {
  all: {
    title: "All artifacts",
    createLabel: "Create space",
    prompt: CREATE_SPACE_LIBRARY_PROMPT,
    emptyTitle: "No Artifacts yet.",
  },
  web: {
    title: "Spaces",
    createLabel: "Create space",
    prompt: CREATE_SPACE_LIBRARY_PROMPT,
    emptyTitle: "No spaces yet",
  },
  documents: {
    title: "Documents",
    createLabel: "Create document",
    prompt:
      "Create a new Document in my Library and call create_document directly to publish a Markdown document under Documents.",
    emptyTitle: "No documents yet",
  },
  images: {
    title: "Images",
    createLabel: "Create image",
    prompt: "Create a new image in my Library and publish it under Images.",
    emptyTitle: "No images yet",
  },
  videos: {
    title: "Videos",
    createLabel: "Create video",
    prompt: "Create a new video in my Library and publish it under Videos.",
    emptyTitle: "No videos yet",
  },
  podcasts: {
    title: "Podcasts",
    createLabel: "Create podcast",
    prompt: "Create a new podcast in my Library and publish it under Podcasts.",
    emptyTitle: "No podcasts yet",
  },
  system: {
    title: "System files",
    createLabel: "Create space",
    prompt: CREATE_SPACE_LIBRARY_PROMPT,
    emptyTitle: "This folder is empty.",
  },
};

export function emptyIconForFilter(filter: LibraryFilter) {
  switch (filter) {
    case "web":
      return Globe;
    case "documents":
      return FileText;
    case "images":
      return ImageIcon;
    case "videos":
      return Film;
    case "podcasts":
      return AudioLines;
    default:
      return FileText;
  }
}

export type LibraryViewMode = "grid" | "list";

export type LibrarySortMode =
  | "last-opened"
  | "last-modified"
  | "newest"
  | "name-asc"
  | "oldest"
  | "name-desc"
  | "size";

export const SORT_OPTIONS: Array<{ id: LibrarySortMode; label: string }> = [
  { id: "last-opened", label: "Last opened" },
  { id: "last-modified", label: "Last modified" },
  { id: "newest", label: "Date created" },
  { id: "name-asc", label: "Title" },
];

export function sortArtifacts(
  artifacts: ArtifactDto[],
  mode: LibrarySortMode,
): ArtifactDto[] {
  const sorted = [...artifacts];
  sorted.sort((a, b) => {
    switch (mode) {
      case "last-opened": {
        const aTime = a.lastOpenedAt ?? a.updatedAt ?? a.createdAt;
        const bTime = b.lastOpenedAt ?? b.updatedAt ?? b.createdAt;
        return bTime.localeCompare(aTime) || b.id.localeCompare(a.id);
      }
      case "last-modified": {
        const aTime = a.updatedAt ?? a.createdAt;
        const bTime = b.updatedAt ?? b.createdAt;
        return bTime.localeCompare(aTime) || b.id.localeCompare(a.id);
      }
      case "newest":
        return b.createdAt.localeCompare(a.createdAt) || b.id.localeCompare(a.id);
      case "oldest":
        return a.createdAt.localeCompare(b.createdAt) || a.id.localeCompare(a.id);
      case "name-asc":
        return a.title.localeCompare(b.title) || a.id.localeCompare(b.id);
      case "name-desc":
        return b.title.localeCompare(a.title) || b.id.localeCompare(a.id);
      case "size":
        return b.size - a.size || a.title.localeCompare(b.title);
    }
  });
  return sorted;
}

export interface LibraryKindFilterChip {
  id: string;
  label: string;
}

export interface LibrarySelectionHeaderProps {
  selectedCount: number;
  allSelected: boolean;
  busy?: boolean;
  onSelectAll: () => void;
  onDeselectAll: () => void;
  onDelete: () => void;
  onExit: () => void;
}

/**
 * Inline selection-mode header matching live Meta Muse: replaces the page H1
 * and normal toolbar in place ("已选 N 项" + red Delete + Select all + ×).
 */
export function LibrarySelectionHeader({
  selectedCount,
  allSelected,
  busy = false,
  onSelectAll,
  onDeselectAll,
  onDelete,
  onExit,
}: LibrarySelectionHeaderProps) {
  const { t } = useI18n();
  return (
    <header
      data-testid="library-batch-bar"
      className="flex flex-wrap items-center justify-between gap-3"
    >
      <h1
        data-testid="library-batch-bar-count"
        className="text-page-title tabular-nums text-text-primary"
      >
        {t("{count} selected", { count: selectedCount })}
      </h1>
      <div className="flex flex-wrap items-center gap-2">
        <Button
          type="button"
          variant="destructive"
          size="default"
          data-testid="library-batch-bar-delete"
          disabled={selectedCount === 0 || busy}
          onClick={onDelete}
        >
          {busy ? (
            <Spinner data-icon="inline-start" />
          ) : (
            <Trash2 data-icon="inline-start" />
          )}
          {t("Delete")}
        </Button>
        <Button
          type="button"
          variant="secondary"
          size="default"
          data-testid="library-batch-bar-select-all"
          disabled={busy}
          onClick={allSelected ? onDeselectAll : onSelectAll}
        >
          {allSelected ? t("Deselect all") : t("Select all")}
        </Button>
        <Button
          type="button"
          variant="secondary"
          size="icon"
          data-testid="library-batch-bar-close"
          aria-label={t("Exit selection mode")}
          title={t("Exit selection mode")}
          disabled={busy}
          onClick={onExit}
        >
          <X />
        </Button>
      </div>
    </header>
  );
}

export interface LibraryToolbarProps {
  selecting: boolean;
  onToggleSelect: () => void;
  sortMode: LibrarySortMode;
  onSortModeChange: (mode: LibrarySortMode) => void;
  viewMode?: LibraryViewMode;
  onViewModeChange?: (mode: LibraryViewMode) => void;
  createLabel: string;
  onCreate: () => void;
  searchValue?: string;
  onSearchChange?: (value: string) => void;
  searchPlaceholder?: string;
  kindFilters?: LibraryKindFilterChip[];
  kindFilter?: string;
  onKindFilterChange?: (id: string) => void;
  onRefresh?: () => void;
  refreshing?: boolean;
}

/**
 * Presentational Library toolbar matching real Meta Muse:
 * Select pill + 3-bar descending ListFilter sort/view menu + Meta-blue Create pill.
 */
export function LibraryToolbar({
  selecting,
  onToggleSelect,
  sortMode,
  onSortModeChange,
  viewMode = "grid",
  onViewModeChange,
  createLabel,
  onCreate,
  searchValue,
  onSearchChange,
  searchPlaceholder,
  kindFilters,
  kindFilter,
  onKindFilterChange,
  onRefresh,
  refreshing = false,
}: LibraryToolbarProps) {
  const { t } = useI18n();
  const [sortMenuPosition, setSortMenuPosition] = useState<{
    x: number;
    y: number;
  } | null>(null);

  const menuItems = [
    ...SORT_OPTIONS.map((option) => ({
      id: `sort:${option.id}`,
      label: t(option.label),
      checked: sortMode === option.id,
      testId: `library-sort-${option.id}`,
    })),
    ...(onViewModeChange
      ? [
          {
            id: "view:grid",
            label: t("Grid view"),
            checked: viewMode === "grid",
            separatorBefore: true,
            testId: "library-view-grid",
          },
          {
            id: "view:list",
            label: t("List view"),
            checked: viewMode === "list",
            testId: "library-view-list",
          },
        ]
      : []),
  ];

  return (
    <>
      {onSearchChange ? (
        <InputGroup className="w-44">
          <InputGroupAddon
            align="start"
            className="pointer-events-none pl-2 text-text-secondary"
          >
            <Search className="size-4" aria-hidden="true" />
          </InputGroupAddon>
          <InputGroupInput
            data-testid="library-search"
            variant="search"
            inputSize="md"
            value={searchValue ?? ""}
            aria-label={searchPlaceholder ?? t("Search")}
            placeholder={searchPlaceholder ?? t("Search")}
            onChange={(event) => onSearchChange(event.target.value)}
            className="pl-8 pr-3"
          />
        </InputGroup>
      ) : null}
      {kindFilters && kindFilters.length > 0 && onKindFilterChange ? (
        <SegmentedControl
          testId="library-kind-filter"
          ariaLabel={t("Filters")}
          value={kindFilter ?? kindFilters[0]?.id ?? ""}
          onChange={onKindFilterChange}
          options={kindFilters.map((item) => ({
            id: item.id,
            label: item.label,
            testId: `library-kind-filter-${item.id}`,
          }))}
        />
      ) : null}
      {onRefresh ? (
        <Button
          type="button"
          variant="secondary"
          size="icon"
          data-testid="library-refresh"
          aria-label={t("Refresh")}
          title={t("Refresh")}
          disabled={refreshing}
          onClick={onRefresh}
        >
          {refreshing ? (
            <Spinner data-icon="inline-start" />
          ) : (
            <RefreshCw data-icon="inline-start" />
          )}
        </Button>
      ) : null}
      <Button
        type="button"
        data-testid="library-select-toggle"
        aria-pressed={selecting}
        variant={selecting ? "primary" : "secondary"}
        size="default"
        onClick={onToggleSelect}
      >
        {t("Select")}
      </Button>
      <Button
        type="button"
        data-testid="library-sort"
        aria-label={t("Sort")}
        title={t("Sort")}
        aria-haspopup="menu"
        aria-expanded={Boolean(sortMenuPosition)}
        variant="secondary"
        size="icon"
        onClick={(event) => {
          const trigger = event.currentTarget;
          setSortMenuPosition((current) =>
            current ? null : menuPositionFromTrigger(trigger, 232),
          );
        }}
      >
        <ListFilter strokeWidth={1.85} />
      </Button>
      <Button
        type="button"
        data-testid="library-create-button"
        onClick={onCreate}
        className="pl-2.5 pr-3.5"
      >
        <Plus data-icon="inline-start" />
        {createLabel}
      </Button>
      <FloatingMenu
        position={sortMenuPosition}
        width={232}
        onClose={() => setSortMenuPosition(null)}
        testId="library-sort-menu"
        items={menuItems}
        onSelect={(id) => {
          setSortMenuPosition(null);
          if (id === "view:grid") onViewModeChange?.("grid");
          else if (id === "view:list") onViewModeChange?.("list");
          else if (id.startsWith("sort:")) {
            const next = id.slice(5) as LibrarySortMode;
            onSortModeChange(next);
          }
        }}
      />
    </>
  );
}
