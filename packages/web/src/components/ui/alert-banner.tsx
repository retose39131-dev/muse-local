import type { ReactNode } from "react";
import { AlertCircle, CheckCircle2, Info } from "lucide-react";
import { cn } from "../../lib/utils";

export type AlertBannerTone = "ok" | "error" | "info" | "warning";

export interface AlertBannerProps {
  tone?: AlertBannerTone;
  children?: ReactNode;
  message?: ReactNode;
  action?: ReactNode;
  testId?: string;
  className?: string;
  id?: string;
}

export function AlertBanner({
  tone = "info",
  children,
  message,
  action,
  testId,
  className,
  id,
}: AlertBannerProps) {
  const content = children ?? message;
  const Icon =
    tone === "error" ? AlertCircle : tone === "ok" ? CheckCircle2 : Info;
  return (
    <div
      id={id}
      role={tone === "error" ? "alert" : "status"}
      data-testid={testId}
      className={cn(
        "flex items-start gap-2.5 rounded-12 px-3 py-2.5 text-footnote",
        tone === "error" &&
          "bg-[color-mix(in_srgb,var(--text-destructive)_9%,transparent)] text-text-destructive",
        tone === "ok" && "bg-status-success-tint text-text-success",
        tone === "warning" &&
          "bg-[color-mix(in_srgb,var(--text-warning)_10%,transparent)] text-text-warning",
        tone === "info" && "bg-fill-secondary-elevated text-text-secondary",
        className,
      )}
    >
      <Icon aria-hidden="true" className="mt-0.5 size-4 shrink-0" />
      <span className="min-w-0 flex-1">{content}</span>
      {action ? <div className="shrink-0">{action}</div> : null}
    </div>
  );
}
