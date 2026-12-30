import { Fragment } from "react";
import { Check } from "lucide-react";
import { cn } from "../../lib/utils";
import { Separator } from "./separator";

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
  divided?: boolean;
  ariaLabel?: string;
  testId?: string;
  className?: string;
}

export function RadioCardGroup<T extends string>({
  options,
  value,
  onValueChange,
  divided = false,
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
      {options.map((option, index) => {
        const selected = option.value === value;
        return (
          <Fragment key={option.value}>
            {divided && index > 0 ? (
              <Separator className="mx-3 w-auto" />
            ) : null}
            <button
              type="button"
              role="radio"
              aria-checked={selected}
              data-testid={option.testId}
              onClick={() => onValueChange(option.value)}
              className="flex min-h-16 w-full items-center gap-3 rounded-12 px-3.5 py-3 text-left transition-colors duration-150 hover:bg-fill-secondary-elevated"
            >
              <span className="min-w-0 flex-1">
                <span className="block text-body-medium-muse text-text-primary">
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
                  aria-hidden="true"
                  className="size-5 shrink-0 text-text-primary"
                  strokeWidth={1.75}
                />
              ) : (
                <span aria-hidden="true" className="size-5 shrink-0" />
              )}
            </button>
          </Fragment>
        );
      })}
    </div>
  );
}
