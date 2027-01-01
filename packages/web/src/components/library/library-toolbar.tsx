import { useState } from "react";
import {
  AudioLines, FileText, Film, Globe, Image as ImageIcon, ListFilter, Plus,
  RefreshCw, Search,
} from "lucide-react";
import {
  SORT_OPTIONS, type LibraryFilter, type LibrarySortMode, type LibraryViewMode,
} from "../../lib/library-sort";
import { useI18n } from "../../lib/i18n";
import { Button } from "../ui/button";
import { FloatingMenu, menuPositionFromTrigger } from "../ui/floating-menu";
import { InputGroup, InputGroupAddon, InputGroupInput } from "../ui/input-group";
import { SegmentedControl } from "../ui/segmented-control";
import { Spinner } from "../ui/spinner";

export {
  LIBRARY_SECTIONS, SORT_OPTIONS, sortArtifacts,
  type LibrarySortMode, type LibraryViewMode,
} from "../../lib/library-sort";
export { LibrarySelectionHeader, type LibrarySelectionHeaderProps } from "./library-selection-header";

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

export interface LibraryKindFilterChip {
  id: string;
  label: string;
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
        <InputGroup variant="search" className="h-9 w-44">
          <InputGroupAddon align="start">
            <Search className="size-4" aria-hidden="true" />
          </InputGroupAddon>
          <InputGroupInput
            data-testid="library-search"
            inputSize="md"
            value={searchValue ?? ""}
            aria-label={searchPlaceholder ?? t("Search")}
            placeholder={searchPlaceholder ?? t("Search")}
            onChange={(event) => onSearchChange(event.target.value)}
            className="pl-2 pr-3"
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
          {refreshing ? <Spinner /> : <RefreshCw />}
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
