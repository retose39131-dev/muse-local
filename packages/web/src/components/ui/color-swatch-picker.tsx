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
      className={cn("inline-flex items-center gap-1.5", className)}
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
            className={cn(
              "inline-flex size-6 shrink-0 items-center justify-center rounded-full transition-transform duration-150 hover:scale-105",
              selected && "ring-2 ring-text-primary ring-offset-2 ring-offset-bg-primary",
            )}
          >
            {selected ? (
              <Check
                aria-hidden
                className="size-3.5 text-white mix-blend-difference"
                strokeWidth={2.6}
              />
            ) : null}
          </button>
        );
      })}
    </div>
  );
}
