import { Check } from "lucide-react";
import { cn } from "../../lib/utils";

export interface RadioCardOption<T extends string = string> {
  value: T;
  title: string;
  description?: string;
  testId?: string;
}

export interface RadioCardGroupProps<T extends string = string> {
  options: Array<RadioCardOption<T>>;
  value: T | null;
  onValueChange: (value: T) => void;
  ariaLabel?: string;
  testId?: string;
  className?: string;
}

export function RadioCardGroup<T extends string>({
  options,
  value,
  onValueChange,
  ariaLabel,
  testId,
  className,
}: RadioCardGroupProps<T>) {
  return (
    <div
      role="radiogroup"
      aria-label={ariaLabel}
      data-testid={testId}
      className={cn("flex flex-col", className)}
    >
      {options.map((option) => {
        const selected = option.value === value;
        return (
          <button
            key={option.value}
            type="button"
            role="radio"
            aria-checked={selected}
            data-testid={option.testId}
            onClick={() => onValueChange(option.value)}
            className="flex w-full items-start gap-3 rounded-12 px-3 py-2 text-left transition-colors duration-150 hover:bg-fill-secondary-elevated"
          >
            <span className="min-w-0 flex-1">
              <span className="block text-subheadline-medium text-text-primary">
                {option.title}
              </span>
              {option.description ? (
                <span className="mt-0.5 block text-footnote text-text-secondary">
                  {option.description}
                </span>
              ) : null}
            </span>
            {selected ? (
              <Check
                aria-hidden
                className="mt-0.5 size-4 shrink-0 text-text-primary"
                strokeWidth={2.2}
              />
            ) : (
              <span aria-hidden className="mt-0.5 size-4 shrink-0" />
            )}
          </button>
        );
      })}
    </div>
  );
}
