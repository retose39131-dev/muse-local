import type { HTMLAttributes } from "react";
import { cn } from "../../lib/utils";

export interface SeparatorProps extends HTMLAttributes<HTMLDivElement> {
  orientation?: "horizontal" | "vertical";
}

export function Separator({
  className,
  orientation = "horizontal",
  ...props
}: SeparatorProps) {
  return (
    <div
      role="separator"
      aria-orientation={orientation}
      className={cn(
        orientation === "vertical"
          ? "w-px self-stretch bg-fill-divider"
          : "h-px w-full bg-fill-divider",
        className,
      )}
      {...props}
    />
  );
}
