import { Loader2 } from "lucide-react";
import { cn } from "../../lib/utils";

export type SpinnerSize = "xs" | "sm" | "md" | "lg";

const spinnerSizeClasses: Record<SpinnerSize, string> = {
  xs: "size-3",
  sm: "size-3.5",
  md: "size-4",
  lg: "size-[18px]",
};

export function Spinner({
  className,
  size = "md",
}: {
  className?: string;
  size?: SpinnerSize;
}) {
  return (
    <Loader2
      aria-hidden="true"
      className={cn(spinnerSizeClasses[size], "animate-spin", className)}
    />
  );
}
