import type { ComponentType, ReactNode } from "react";
import type { BrowserAvailability } from "@muse/shared";
import { browserAvailabilityReason } from "../../lib/browser-activity";
import { translateText, useI18n } from "../../lib/i18n";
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
  const { t, locale } = useI18n();
  const englishReason = browserAvailabilityReason(availability);
  const reason = t(englishReason);
  const trimmedDetail = detail?.trim();
  let displayDetail: string | null = null;
  if (trimmedDetail && trimmedDetail !== englishReason) {
    const translated = translateText(locale, trimmedDetail);
    if (translated && translated !== reason) {
      displayDetail = translated;
    }
  }
  if (compact) {
    return (
      <p
        data-testid={testId}
        data-availability={availability ?? "unknown"}
        className={cn("text-caption-1 text-text-tertiary", className)}
      >
        {reason}
        {displayDetail ? ` · ${displayDetail}` : ""}
      </p>
    );
  }
  return (
    <div
      data-testid={testId}
      data-availability={availability ?? "unknown"}
      className={cn(
        "flex flex-col items-center justify-center gap-2 text-center text-caption-1 text-text-secondary",
        className,
      )}
    >
      {Icon ? <Icon className="size-5 text-text-secondary" /> : null}
      {title ? (
        <p className="text-footnote-medium text-text-primary">{title}</p>
      ) : null}
      <p data-testid={testId ? `${testId}-reason` : undefined} className="max-w-xs">
        {reason}
      </p>
      {displayDetail ? (
        <p
          data-testid={testId ? `${testId}-detail` : undefined}
          className="max-w-full break-all font-mono text-caption-2 text-text-tertiary"
        >
          {displayDetail}
        </p>
      ) : null}
      {children}
    </div>
  );
}
