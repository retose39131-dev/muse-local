import { cn } from "../../lib/utils";
import { Badge } from "../ui/badge";

export interface SlashCommandMenuEntry {
  name: string;
  command: string;
  argsHint?: string;
  description: string;
  categoryLabel: string;
  categoryTone?: "neutral" | "accent";
}

export interface SlashCommandMenuProps {
  open: boolean;
  items: readonly SlashCommandMenuEntry[];
  activeIndex: number;
  onSelect: (index: number) => void;
  onHover?: (index: number) => void;
  ariaLabel?: string;
  testId?: string;
  className?: string;
}

/**
 * Presentational slash-command palette that floats above the chat composer.
 * Callers own filtering, highlight state and command execution.
 */
export function SlashCommandMenu({
  open,
  items,
  activeIndex,
  onSelect,
  onHover,
  ariaLabel,
  testId = "slash-command-menu",
  className,
}: SlashCommandMenuProps) {
  if (!open || items.length === 0) return null;
  return (
    <div
      data-testid={testId}
      role="listbox"
      aria-label={ariaLabel}
      className={cn(
        "absolute inset-x-0 bottom-full z-30 mb-2 overflow-hidden rounded-16 border border-fill-divider bg-fill-primary/95 p-1.5 text-text-primary shadow-elevation-3 backdrop-blur-[36px]",
        className,
      )}
    >
      {items.map((item, index) => {
        const active = index === activeIndex;
        return (
          <button
            key={item.name}
            type="button"
            role="option"
            aria-selected={active}
            data-testid="slash-command-item"
            data-command={item.command}
            data-active={active ? "true" : "false"}
            onMouseDown={(event) => event.preventDefault()}
            onMouseEnter={() => onHover?.(index)}
            onClick={() => onSelect(index)}
            className={cn(
              "flex min-h-10 w-full items-center gap-3 rounded-12 px-3 py-2 text-left transition-colors duration-150",
              active
                ? "bg-fill-secondary-elevated"
                : "hover:bg-fill-secondary",
            )}
          >
            <span className="flex min-w-0 flex-1 flex-col gap-0.5">
              <span className="truncate font-mono text-[13px] font-medium text-text-primary">
                {item.command}
                {item.argsHint ? (
                  <span className="font-normal text-text-tertiary">
                    {" "}
                    {item.argsHint}
                  </span>
                ) : null}
              </span>
              <span className="truncate text-caption-1 text-text-secondary">
                {item.description}
              </span>
            </span>
            <Badge
              tone={item.categoryTone ?? "neutral"}
              size="sm"
              className="shrink-0"
            >
              {item.categoryLabel}
            </Badge>
          </button>
        );
      })}
    </div>
  );
}
