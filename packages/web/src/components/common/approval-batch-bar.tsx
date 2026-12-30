import { XCircle } from "lucide-react";
import { useI18n } from "../../lib/i18n";
import { cn } from "../../lib/utils";
import { Badge } from "../ui/badge";
import { Button } from "../ui/button";
import { Spinner } from "../ui/spinner";

export interface ApprovalBatchBarProps {
  pendingCount: number;
  busy: boolean;
  onDenyAll?: () => void;
  onOpenConsole?: () => void;
  consoleLabel?: string;
  denyAllLabel?: string;
  summaryLabel: string;
  testId?: string;
  className?: string;
}

/**
 * Pure presentational batch action bar for pending Sentinel Approvals
 * (used across chat approval stack, Status Drawer, and Sentinel console).
 */
export function ApprovalBatchBar({
  pendingCount,
  busy,
  onDenyAll,
  onOpenConsole,
  consoleLabel,
  denyAllLabel,
  summaryLabel,
  testId = "approval-batch-bar",
  className,
}: ApprovalBatchBarProps) {
  const { t } = useI18n();
  if (pendingCount <= 0) return null;

  return (
    <div
      role="region"
      aria-label={summaryLabel}
      data-slot="approval-batch-bar"
      data-testid={testId}
      data-pending-count={pendingCount}
      className={cn(
        "flex flex-wrap items-center justify-between gap-2 rounded-16 border border-fill-divider bg-fill-secondary-elevated px-3 py-2 text-footnote text-text-primary",
        className,
      )}
    >
      <div className="flex min-w-0 items-center gap-2">
        <Badge
          tone="warning"
          size="sm"
          data-testid={`${testId}-count`}
        >
          {pendingCount}
        </Badge>
        <span
          data-testid={`${testId}-summary`}
          className="min-w-0 truncate text-footnote-medium text-text-primary"
        >
          {summaryLabel}
        </span>
      </div>
      <div className="flex shrink-0 items-center gap-1.5">
        {onOpenConsole ? (
          <Button
            type="button"
            variant="outline"
            size="sm"
            data-testid={`${testId}-open-console`}
            disabled={busy}
            onClick={onOpenConsole}
          >
            {consoleLabel ?? t("Open")}
          </Button>
        ) : null}
        {onDenyAll ? (
          <Button
            type="button"
            variant="ghost-destructive"
            size="sm"
            data-testid={`${testId}-deny-all`}
            aria-busy={busy}
            disabled={busy}
            onClick={onDenyAll}
          >
            {busy ? (
              <Spinner data-icon="inline-start" />
            ) : (
              <XCircle data-icon="inline-start" />
            )}
            {denyAllLabel ?? t("Deny")}
          </Button>
        ) : null}
      </div>
    </div>
  );
}
