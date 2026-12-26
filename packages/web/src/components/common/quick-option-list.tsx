import { Check } from "lucide-react";
import { cn } from "../../lib/utils";

export interface QuickOption {
  label: string;
  subtitle?: string;
  sendText: string;
}

export interface QuickOptionListProps {
  options: QuickOption[];
  selectedValue?: string | null;
  onSelect: (sendText: string) => void;
  disabled?: boolean;
  className?: string;
}

/**
 * Live Muse quick options: dashed 1px border when unselected, and a 2px solid
 * #111112 border with a black circular check when selected. Answered groups
 * are locked so the Owner cannot accidentally submit an option twice.
 */
export function QuickOptionList({
  options,
  selectedValue = null,
  onSelect,
  disabled = false,
  className,
}: QuickOptionListProps) {
  return (
    <div
      data-testid="quick-options"
      data-answered={disabled ? "true" : "false"}
      className={cn("flex w-full flex-col gap-2", className)}
    >
      {options.map((option, index) => {
        const selected = selectedValue === option.sendText;
        return (
          <button
            key={`${option.label}-${index}`}
            type="button"
            data-testid="quick-option"
            data-send-text={option.sendText}
            data-selected={selected ? "true" : "false"}
            aria-pressed={selected}
            disabled={disabled}
            onClick={() => onSelect(option.sendText)}
            className={cn(
              "flex w-full items-center gap-2 rounded-10 px-2.5 py-2 text-left text-[15px] leading-6 text-text-primary transition-colors duration-150 disabled:cursor-not-allowed",
              disabled ? !selected && "opacity-50" : "hover:bg-fill-secondary-elevated",
              selected
                ? "border-2 border-solid border-text-primary"
                : "border border-dashed border-text-quaternary",
            )}
          >
            <span className="min-w-0 flex-1">
              <span className="block">{option.label}</span>
              {option.subtitle ? (
                <span className="mt-0.5 block text-footnote text-text-secondary">
                  {option.subtitle}
                </span>
              ) : null}
            </span>
            {selected ? (
              <span
                data-testid="quick-option-check"
                className="inline-flex size-[18px] shrink-0 items-center justify-center rounded-full bg-text-primary text-fill-primary"
              >
                <Check className="size-3" aria-hidden strokeWidth={2.6} />
              </span>
            ) : null}
          </button>
        );
      })}
    </div>
  );
}
