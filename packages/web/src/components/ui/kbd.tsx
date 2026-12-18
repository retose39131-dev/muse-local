import type { ReactNode } from "react";
import { cn } from "../../lib/utils";

export interface KbdProps {
  children: ReactNode;
  variant?: "plain" | "keys";
  className?: string;
}

export function Kbd({ children, variant = "plain", className }: KbdProps) {
  return (
    <kbd
      className={cn(
        variant === "plain" &&
          "text-subheadline text-text-secondary whitespace-nowrap",
        variant === "keys" &&
          "inline-flex h-7 items-center rounded-8 bg-fill-secondary px-2 font-mono text-caption-1 text-text-secondary",
        className,
      )}
    >
      {children}
    </kbd>
  );
}
