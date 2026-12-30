import { Fragment, type ComponentType, type ReactNode } from "react";
import { cn } from "../../lib/utils";

export interface SegmentedOption<T extends string> {
  id: T;
  label?: ReactNode;
  icon?: ComponentType<{ className?: string }>;
  testId?: string;
  disabled?: boolean;
  ariaLabel?: string;
}

export interface SegmentedControlProps<T extends string> {
  options: Array<SegmentedOption<T>>;
  value: T;
  onChange: (value: T) => void;
  ariaLabel?: string;
  testId?: string;
  className?: string;
  size?: "sm" | "md" | "lg";
  iconOnly?: boolean;
}

const heightClasses: Record<"sm" | "md" | "lg", string> = {
  sm: "h-8",
  md: "h-9",
  lg: "h-11",
};

export function SegmentedControl<T extends string>({
  options,
  value,
  onChange,
  ariaLabel,
  testId,
  className,
  size = "md",
  iconOnly = false,
}: SegmentedControlProps<T>) {
  const activeIndex = options.findIndex((option) => option.id === value);
  return (
    <div
      role="tablist"
      aria-label={ariaLabel}
      data-testid={testId}
      className={cn(
        "flex items-center rounded-full bg-fill-secondary p-1",
        heightClasses[size],
        className,
      )}
    >
      {options.map((option, index) => {
        const active = option.id === value;
        const Icon = option.icon;
        const showDivider =
          index > 0 && index !== activeIndex && index - 1 !== activeIndex;
        return (
          <Fragment key={option.id}>
            {showDivider ? (
              <span
                aria-hidden="true"
                className="h-3.5 w-px shrink-0 bg-fill-divider"
              />
            ) : null}
            <button
              type="button"
              role="tab"
              data-testid={option.testId}
              aria-selected={active}
              aria-pressed={active}
              aria-label={option.ariaLabel}
              disabled={option.disabled}
              onClick={() => onChange(option.id)}
              className={cn(
                "inline-flex h-full min-w-0 flex-1 items-center justify-center gap-1.5 rounded-full transition-colors duration-150",
                iconOnly ? "px-1" : "px-3 text-subheadline-medium",
                active
                  ? "bg-fill-primary text-text-primary shadow-elevation-1"
                  : "text-text-secondary hover:text-text-primary",
              )}
            >
              {Icon ? (
                <Icon className={cn("size-4", iconOnly && "size-[18px]")} />
              ) : null}
              {!iconOnly && option.label !== undefined ? (
                <span className="truncate">{option.label}</span>
              ) : null}
            </button>
          </Fragment>
        );
      })}
    </div>
  );
}
