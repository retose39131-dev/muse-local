import { ChevronLeft, MoreHorizontal } from "lucide-react";
import { Button } from "../ui/button";

export interface SidebarHeaderProps {
  showOptions: boolean;
  optionsLabel: string;
  closeLabel: string;
  onToggleOptions: (trigger: HTMLButtonElement) => void;
  onClose: () => void;
}

/**
 * Presentational sidebar header controls rendered next to the ContextPanel
 * search field: optional Side Chat options and collapse action.
 */
export function SidebarHeader({
  showOptions,
  optionsLabel,
  closeLabel,
  onToggleOptions,
  onClose,
}: SidebarHeaderProps) {
  return (
    <div className="flex shrink-0 items-center gap-0.5">
      {showOptions ? (
        <Button
          type="button"
          variant="ghost"
          size="icon-sm"
          data-testid="side-chat-options"
          aria-label={optionsLabel}
          title={optionsLabel}
          onClick={(event) => onToggleOptions(event.currentTarget)}
        >
          <MoreHorizontal data-icon="inline-start" />
        </Button>
      ) : null}
      <Button
        type="button"
        variant="ghost"
        size="icon-sm"
        data-testid="sidebar-close"
        aria-label={closeLabel}
        title={closeLabel}
        onClick={onClose}
      >
        <ChevronLeft data-icon="inline-start" />
      </Button>
    </div>
  );
}
