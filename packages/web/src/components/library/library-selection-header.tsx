import { Trash2, X } from "lucide-react";
import { useI18n } from "../../lib/i18n";
import { Button } from "../ui/button";
import { Spinner } from "../ui/spinner";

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
