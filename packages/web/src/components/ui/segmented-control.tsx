import type { ComponentType, ReactNode } from "react";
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
      {options.map((option) => {
        const active = option.id === value;
        const Icon = option.icon;
        return (
          <button
            key={option.id}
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
        );
      })}
    </div>
  );
}
