import type { ComponentProps } from "react";
import { Loader2 } from "lucide-react";
import { cn } from "../../lib/utils";

export type SpinnerSize = "xs" | "sm" | "md" | "lg";

const spinnerSizeClasses: Record<SpinnerSize, string> = {
  xs: "size-3",
  sm: "size-3.5",
  md: "size-4",
  lg: "size-[18px]",
};

export interface SpinnerProps
  extends Omit<ComponentProps<typeof Loader2>, "size"> {
  size?: SpinnerSize;
}

export function Spinner({ className, size, ...props }: SpinnerProps) {
  const sizeClass =
    size !== undefined
      ? spinnerSizeClasses[size]
      : "data-icon" in props
        ? undefined
        : spinnerSizeClasses.md;
  return (
    <Loader2
      aria-hidden="true"
      className={cn(sizeClass, "animate-spin", className)}
      {...props}
    />
  );
}
