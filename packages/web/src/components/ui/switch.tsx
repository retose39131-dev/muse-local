import * as SwitchPrimitive from "@radix-ui/react-switch";
import { cn } from "@/lib/utils";

export interface SwitchProps {
  id?: string;
  checked: boolean;
  onCheckedChange: (checked: boolean) => void;
  disabled?: boolean;
  ariaLabel?: string;
  testId?: string;
  size?: "sm" | "md";
  className?: string;
}

export function Switch({
  id,
  checked,
  onCheckedChange,
  disabled = false,
  ariaLabel,
  testId,
  size = "md",
  className,
}: SwitchProps) {
  const compact = size === "sm";
  return (
    <SwitchPrimitive.Root
      id={id}
      checked={checked}
      onCheckedChange={onCheckedChange}
      disabled={disabled}
      aria-label={ariaLabel}
      data-testid={testId}
      className={cn(
        "relative inline-flex shrink-0 items-center rounded-full transition-colors duration-150 disabled:cursor-not-allowed disabled:opacity-50",
        compact ? "h-4 w-7" : "h-[26px] w-11",
        checked ? "bg-text-primary" : "bg-fill-secondary-elevated-pressed",
        className,
      )}
    >
      <SwitchPrimitive.Thumb
        aria-hidden="true"
        className={cn(
          "inline-block rounded-full bg-fill-primary shadow-elevation-1 transition-transform duration-150",
          compact ? "size-3" : "size-[22px]",
          checked ? (compact ? "translate-x-3.5" : "translate-x-5") : "translate-x-0.5",
        )}
      />
    </SwitchPrimitive.Root>
  );
}
