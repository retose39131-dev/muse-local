import { Check } from "lucide-react";
import { cn } from "../../lib/utils";

export interface CheckboxProps {
  checked: boolean;
  onCheckedChange?: (checked: boolean) => void;
  ariaLabel?: string;
  label?: string;
  disabled?: boolean;
  testId?: string;
  className?: string;
}

export function Checkbox({
  checked,
  onCheckedChange,
  ariaLabel,
  label,
  disabled = false,
  testId,
  className,
}: CheckboxProps) {
  return (
    <button
      type="button"
      role="checkbox"
      aria-checked={checked}
      aria-label={ariaLabel ?? label}
      data-testid={testId}
      disabled={disabled}
      onClick={(event) => {
        event.stopPropagation();
        onCheckedChange?.(!checked);
      }}
      className={cn(
        "inline-flex shrink-0 items-center justify-center rounded-[6px] border border-text-tertiary bg-transparent text-transparent transition-colors duration-150 disabled:cursor-not-allowed disabled:opacity-50",
        "size-5",
        checked &&
          "border-text-primary bg-text-primary text-fill-primary dark:border-white dark:bg-white dark:text-zinc-950",
        className,
      )}
    >
      <Check className="size-3.5" aria-hidden strokeWidth={2.6} />
    </button>
  );
}
