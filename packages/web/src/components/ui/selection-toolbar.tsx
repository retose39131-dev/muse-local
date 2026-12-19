import { Button } from "./button";
import { cn } from "../../lib/utils";

export interface SelectionToolbarProps {
  selectedCount: number;
  selectedLabel: string;
  allSelected: boolean;
  selectAllLabel: string;
  deselectAllLabel: string;
  deleteLabel: string;
  busy?: boolean;
  onSelectAll: () => void;
  onDeselectAll: () => void;
  onDelete: () => void;
  testId?: string;
  className?: string;
}

/**
 * Shared floating/sticky batch action bar for multi-select collection views.
 */
export function SelectionToolbar({
  selectedCount,
  selectedLabel,
  allSelected,
  selectAllLabel,
  deselectAllLabel,
  deleteLabel,
  busy = false,
  onSelectAll,
  onDeselectAll,
  onDelete,
  testId = "selection-toolbar",
  className,
}: SelectionToolbarProps) {
  return (
    <div
      data-testid={testId}
      role="toolbar"
      aria-label={selectedLabel}
      className={cn(
        "flex flex-wrap items-center gap-2 rounded-16 border border-fill-divider bg-fill-blur-thick px-3 py-2 text-footnote text-text-primary shadow-elevation-1 backdrop-blur-[36px]",
        className,
      )}
    >
      <span
        data-testid={`${testId}-count`}
        className="min-w-0 truncate text-footnote-medium text-text-primary"
      >
        {selectedLabel}
      </span>
      <span className="flex-1" />
      <Button
        type="button"
        variant="ghost"
        size="sm"
        data-testid={`${testId}-select-all`}
        onClick={allSelected ? onDeselectAll : onSelectAll}
      >
        {allSelected ? deselectAllLabel : selectAllLabel}
      </Button>
      <Button
        type="button"
        variant="ghost"
        size="sm"
        data-testid={`${testId}-delete`}
        disabled={selectedCount === 0 || busy}
        onClick={onDelete}
        className="text-text-destructive hover:bg-[color-mix(in_srgb,var(--text-destructive)_8%,transparent)] hover:text-text-destructive"
      >
        {deleteLabel}
      </Button>
    </div>
  );
}
