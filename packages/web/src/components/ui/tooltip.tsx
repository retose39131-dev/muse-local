import type { ReactNode } from "react";
import { cn } from "../../lib/utils";

export interface TooltipProps {
  content: ReactNode;
  side?: "top" | "right" | "bottom" | "left";
  children: ReactNode;
  className?: string;
  testId?: string;
}

const sideClasses: Record<NonNullable<TooltipProps["side"]>, string> = {
  top: "bottom-full left-1/2 mb-2 -translate-x-1/2",
  bottom: "left-1/2 top-full mt-2 -translate-x-1/2",
  right: "left-full top-1/2 ml-2 -translate-y-1/2",
  left: "right-full top-1/2 mr-2 -translate-y-1/2",
};

/**
 * Pure hover/focus tooltip matching the live Muse frosted 28px pill.
 */
export function Tooltip({
  content,
  side = "top",
  children,
  className,
  testId,
}: TooltipProps) {
  return (
    <span className={cn("group/tooltip relative inline-flex", className)}>
      {children}
      <span
        role="tooltip"
        data-testid={testId}
        className={cn(
          "pointer-events-none absolute z-[95] inline-flex h-7 max-w-[240px] items-center whitespace-nowrap rounded-10 bg-fill-blur-thick px-2.5 text-caption-1 font-medium text-text-primary opacity-0 shadow-elevation-1 backdrop-blur-[36px] transition-opacity duration-150 group-hover/tooltip:opacity-100 group-focus-within/tooltip:opacity-100",
          sideClasses[side],
        )}
      >
        {content}
      </span>
    </span>
  );
}
