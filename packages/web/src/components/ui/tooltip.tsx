import type { ReactElement, ReactNode } from "react";
import * as TooltipPrimitive from "@radix-ui/react-tooltip";
import { cn } from "@/lib/utils";

export interface TooltipProviderProps {
  children: ReactNode;
  delayDuration?: number;
}

/** Single app-root Tooltip provider; standalone tests may wrap their own. */
export function TooltipProvider({
  children,
  delayDuration = 0,
}: TooltipProviderProps) {
  return (
    <TooltipPrimitive.Provider delayDuration={delayDuration}>
      {children}
    </TooltipPrimitive.Provider>
  );
}

export interface TooltipProps {
  content: ReactNode;
  side?: "top" | "right" | "bottom" | "left";
  children: ReactElement;
  className?: string;
  testId?: string;
}

/**
 * Pure hover/focus tooltip matching the live Muse frosted 28px pill.
 */
export function Tooltip({ content, side = "top", children, className, testId }: TooltipProps) {
  return (
    <TooltipPrimitive.Root>
      <span className={cn("relative inline-flex", className)}>
        <TooltipPrimitive.Trigger asChild>{children}</TooltipPrimitive.Trigger>
      </span>
      <TooltipPrimitive.Portal>
        <TooltipPrimitive.Content
          side={side}
          sideOffset={8}
          data-testid={testId}
          className="pointer-events-none inline-flex h-7 max-w-[240px] items-center whitespace-nowrap rounded-10 bg-fill-blur-thick px-2.5 text-caption-1 font-medium text-text-primary opacity-0 shadow-elevation-1 backdrop-blur-[36px] transition-opacity duration-150 data-[state=delayed-open]:opacity-100 data-[state=instant-open]:opacity-100"
        >
          {content}
        </TooltipPrimitive.Content>
      </TooltipPrimitive.Portal>
    </TooltipPrimitive.Root>
  );
}
