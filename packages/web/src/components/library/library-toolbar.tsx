import { useState } from "react";
import { ArrowUpDown, Plus, RefreshCw, Search } from "lucide-react";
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
  { title: string; createLabel: string; prompt: string }
> = {
  all: { title: "All artifacts", createLabel: "Create space", prompt: CREATE_SPACE_LIBRARY_PROMPT },
  web: { title: "Spaces", createLabel: "Create space", prompt: CREATE_SPACE_LIBRARY_PROMPT },
  documents: {
    title: "Documents",
    createLabel: "Create document",
    prompt:
      "Create a new Document in my Library and call create_document directly to publish a Markdown document under Documents.",
  },
  images: {
    title: "Images",
    createLabel: "Create image",
    prompt: "Create a new image in my Library and publish it under Images.",
  },
  videos: {
    title: "Videos",
    createLabel: "Create video",
    prompt: "Create a new video in my Library and publish it under Videos.",
  },
  podcasts: {
    title: "Podcasts",
    createLabel: "Create podcast",
    prompt: "Create a new podcast in my Library and publish it under Podcasts.",
  },
  system: { title: "System files", createLabel: "Create space", prompt: CREATE_SPACE_LIBRARY_PROMPT },
};

export type LibrarySortMode = "newest" | "oldest" | "name-asc" | "name-desc" | "size";

export const SORT_OPTIONS: Array<{ id: LibrarySortMode; label: string }> = [
  { id: "newest", label: "Newest first" },
  { id: "oldest", label: "Oldest first" },
  { id: "name-asc", label: "Name A-Z" },
  { id: "name-desc", label: "Name Z-A" },
  { id: "size", label: "File size" },
];

export function sortArtifacts(
  artifacts: ArtifactDto[],
  mode: LibrarySortMode,
): ArtifactDto[] {
  const sorted = [...artifacts];
  sorted.sort((a, b) => {
    switch (mode) {
      case "newest":
        return b.createdAt.localeCompare(a.createdAt) || b.id.localeCompare(a.id);
      case "oldest":
        return a.createdAt.localeCompare(b.createdAt) || a.id.localeCompare(b.id);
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

export interface LibraryToolbarProps {
  selecting: boolean;
  onToggleSelect: () => void;
  sortMode: LibrarySortMode;
  onSortModeChange: (mode: LibrarySortMode) => void;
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
 * Presentational Library toolbar: optional search input, kind filter chips,
 * sort selector, refresh control, multi-select toggle and create action.
 */
export function LibraryToolbar({
  selecting,
  onToggleSelect,
  sortMode,
  onSortModeChange,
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
            current ? null : menuPositionFromTrigger(trigger),
          );
        }}
      >
        <ArrowUpDown data-icon="inline-start" />
      </Button>
      <Button
        type="button"
        data-testid="library-create-button"
        onClick={onCreate}
        className="pl-2 pr-3.5"
      >
        <Plus data-icon="inline-start" />
        {createLabel}
      </Button>
      <FloatingMenu
        position={sortMenuPosition}
        onClose={() => setSortMenuPosition(null)}
        testId="library-sort-menu"
        items={SORT_OPTIONS.map((option) => ({
          id: option.id,
          label: t(option.label),
          testId: `library-sort-${option.id}`,
        }))}
        onSelect={(id) => {
          const option = SORT_OPTIONS.find((item) => item.id === id);
          if (option) onSortModeChange(option.id);
          setSortMenuPosition(null);
        }}
      />
    </>
  );
}
