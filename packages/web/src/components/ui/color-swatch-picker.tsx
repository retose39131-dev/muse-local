import { Check } from "lucide-react";
import { cn } from "../../lib/utils";

export interface ColorSwatch {
  value: string;
  label: string;
  color: string;
  testId?: string;
}

export interface ColorSwatchPickerProps {
  colors: ColorSwatch[];
  value: string;
  onValueChange: (value: string) => void;
  ariaLabel?: string;
  className?: string;
}

export function ColorSwatchPicker({
  colors,
  value,
  onValueChange,
  ariaLabel = "Color",
  className,
}: ColorSwatchPickerProps) {
  return (
    <div
      role="radiogroup"
      aria-label={ariaLabel}
      className={cn("inline-flex items-center gap-2", className)}
    >
      {colors.map((swatch) => {
        const selected = swatch.value === value;
        return (
          <button
            key={swatch.value}
            type="button"
            role="radio"
            aria-checked={selected}
            aria-label={swatch.label}
            title={swatch.label}
            data-testid={swatch.testId}
            onClick={() => onValueChange(swatch.value)}
            style={{ backgroundColor: swatch.color }}
            className="relative inline-flex size-7 shrink-0 items-center justify-center rounded-full border border-text-quaternary transition-transform duration-150 hover:scale-105"
          >
            {selected ? (
              <span
                aria-hidden="true"
                className="absolute -bottom-0.5 -right-0.5 inline-flex size-3.5 items-center justify-center rounded-full bg-fill-primary text-text-primary shadow-elevation-1"
              >
                <Check className="size-2.5" strokeWidth={2.5} />
              </span>
            ) : null}
          </button>
        );
      })}
    </div>
  );
}
