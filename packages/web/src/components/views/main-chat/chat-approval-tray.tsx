import type { ReactNode } from "react";
import { useI18n } from "../../../lib/i18n";
import { cn } from "../../../lib/utils";
import { Button } from "../../ui/button";

export interface ChatApprovalTrayProps {
  pendingCount: number;
  reviewActive?: boolean;
  onReview: () => void;
  children: ReactNode;
}

/**
 * Unified approval tray wrapping the chat composer pill, matching real Meta Muse:
 * "#EFEFF0" outer shell with top strip ("1 task needs review" + Meta blue "Review")
 * seamlessly framing the 58px glass composer below.
 */
export function ChatApprovalTray({
  pendingCount,
  reviewActive = false,
  onReview,
  children,
}: ChatApprovalTrayProps) {
  const { t } = useI18n();
  if (pendingCount <= 0) return <>{children}</>;

  const label =
    pendingCount === 1
      ? t("1 task needs review")
      : t("{count} tasks need review", { count: pendingCount });

  return (
    <div
      data-testid="approval-cards"
      className="rounded-[34px] bg-fill-task-banner p-1.5 shadow-elevation-1"
    >
      <div className="flex items-center justify-between gap-3 px-3.5 py-2">
        <span
          data-testid="approval-tray-label"
          className="truncate text-subheadline-medium text-text-primary"
        >
          {label}
        </span>
        <Button
          type="button"
          size="sm"
          variant={reviewActive ? "secondary" : "primary"}
          data-testid="approval-tray-review"
          onClick={onReview}
          className={cn(
            "h-8 px-4 text-subheadline-medium",
            reviewActive && "bg-accent-soft text-accent hover:bg-accent-soft",
          )}
        >
          {t("Review")}
        </Button>
      </div>
      {children}
    </div>
  );
}
