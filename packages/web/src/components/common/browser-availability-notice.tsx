import type { ComponentType, ReactNode } from "react";
import type { BrowserAvailability } from "@muse/shared";
import { browserAvailabilityReason } from "../../lib/browser-activity";
import { useI18n } from "../../lib/i18n";
import { cn } from "../../lib/utils";

interface BrowserAvailabilityNoticeProps {
  availability?: BrowserAvailability;
  detail?: string | null;
  testId?: string;
  compact?: boolean;
  icon?: ComponentType<{ className?: string }>;
  title?: ReactNode;
  className?: string;
  children?: ReactNode;
}

export function BrowserAvailabilityNotice({
  availability,
  detail,
  testId,
  compact = false,
  icon: Icon,
  title,
  className,
  children,
}: BrowserAvailabilityNoticeProps) {
  const { t } = useI18n();
  const reason = t(browserAvailabilityReason(availability));
  if (compact) {
    return (
      <p
        data-testid={testId}
        data-availability={availability ?? "unknown"}
        className={cn("text-[11px] text-text-tertiary", className)}
      >
        {reason}
        {detail ? ` · ${detail}` : ""}
      </p>
    );
  }
  return (
    <div
      data-testid={testId}
      data-availability={availability ?? "unknown"}
      className={cn(
        "flex flex-col items-center justify-center gap-2 text-center text-[11.5px] text-text-secondary",
        className,
      )}
    >
      {Icon ? <Icon className="size-5 text-text-secondary" /> : null}
      {title ? (
        <p className="text-[12.5px] font-medium text-text-primary">{title}</p>
      ) : null}
      <p data-testid={testId ? `${testId}-reason` : undefined} className="max-w-xs">
        {reason}
      </p>
      {detail ? (
        <p
          data-testid={testId ? `${testId}-detail` : undefined}
          className="max-w-full break-all font-mono text-[10px] text-text-tertiary"
        >
          {detail}
        </p>
      ) : null}
      {children}
    </div>
  );
}
