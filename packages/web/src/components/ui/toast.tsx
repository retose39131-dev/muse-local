import type { ReactNode } from "react";
import { cn } from "@/lib/utils";

export interface ToastProps {
  message: ReactNode;
  tone?: "neutral" | "success" | "error";
  testId?: string;
  className?: string;
}

/** Shared fixed feedback toast for transient notices. */
export function Toast({
  message,
  tone = "neutral",
  testId = "toast",
  className,
}: ToastProps) {
  if (message === null || message === undefined || message === "") {
    return null;
  }
  return (
    <div
      role="status"
      aria-live="polite"
      data-testid={testId}
      className={cn(
        "fixed bottom-20 left-1/2 z-50 -translate-x-1/2 rounded-full px-4 py-2 text-caption-1 shadow-elevation-2",
        tone === "neutral" && "bg-fill-inverted text-fill-primary",
        tone === "success" && "bg-text-success text-fill-primary",
        tone === "error" && "bg-text-destructive text-fill-primary",
        className,
      )}
    >
      {message}
    </div>
  );
}
