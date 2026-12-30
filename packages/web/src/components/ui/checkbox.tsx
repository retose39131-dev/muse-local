import { Check } from "lucide-react";
import { cn } from "../../lib/utils";

export interface CheckboxProps {
  id?: string;
  checked: boolean;
  onCheckedChange?: (checked: boolean) => void;
  ariaLabel?: string;
  label?: string;
  disabled?: boolean;
  testId?: string;
  className?: string;
}

export function Checkbox({
  id,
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
      id={id}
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
        "inline-flex shrink-0 items-center justify-center rounded-[5px] border-[1.5px] border-text-primary/55 bg-transparent text-transparent transition-colors duration-150 disabled:cursor-not-allowed disabled:opacity-50",
        "size-[18px]",
        checked && "border-text-primary bg-text-primary text-fill-primary",
        className,
      )}
    >
      <Check className="size-3.5" aria-hidden strokeWidth={2.6} />
    </button>
  );
}
