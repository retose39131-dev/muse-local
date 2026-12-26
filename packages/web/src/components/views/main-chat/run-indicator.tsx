import type { RunDto } from "@muse/shared";
import { useI18n } from "../../../lib/i18n";
import { cn } from "../../../lib/utils";
import { Button } from "../../ui/button";

function runStatusLabel(status: RunDto["status"]): string {
  switch (status) {
    case "queued":
      return "Queued";
    case "running":
      return "Running";
    case "waiting_approval":
      return "Waiting for approval";
    case "waiting_takeover":
      return "Owner takeover";
    case "budget_exceeded":
      return "Budget exceeded";
    case "paused":
      return "Paused";
    case "completed":
      return "Completed";
    case "failed":
      return "Failed";
    case "cancelled":
      return "Cancelled";
  }
}

function runStatusStyles(status: RunDto["status"]): {
  label: string;
  dot: string;
} {
  switch (status) {
    case "queued":
      return {
        label: runStatusLabel(status),
        dot: "bg-text-warning",
      };
    case "running":
      return {
        label: runStatusLabel(status),
        dot: "bg-accent animate-pulse-soft",
      };
    case "waiting_approval":
    case "waiting_takeover":
      return {
        label: runStatusLabel(status),
        dot: "bg-text-warning animate-pulse-soft",
      };
    case "budget_exceeded":
    case "paused":
      return {
        label: runStatusLabel(status),
        dot: "bg-text-warning",
      };
    case "completed":
      return {
        label: runStatusLabel(status),
        dot: "bg-text-success",
      };
    case "failed":
      return {
        label: runStatusLabel(status),
        dot: "bg-text-destructive",
      };
    case "cancelled":
      return {
        label: runStatusLabel(status),
        dot: "bg-fill-divider",
      };
  }
}

export interface RunIndicatorProps {
  run: RunDto;
  onOpenDetail: () => void;
  onRelax: () => void;
  actionPending: boolean;
}

export function RunIndicator({
  run,
  onOpenDetail,
  onRelax,
  actionPending,
}: RunIndicatorProps) {
  const { t } = useI18n();
  const styles = runStatusStyles(run.status);
  return (
    <div
      data-testid="run-status-minimal"
      data-status={run.status}
      className="animate-fade-up mt-4 flex flex-wrap items-center gap-2 rounded-full border border-fill-divider bg-fill-secondary/70 px-3 py-1.5 text-caption-1 text-text-secondary"
    >
      <span className={cn("size-1.5 shrink-0 rounded-full", styles.dot)} />
      <span className="font-medium text-text-primary">{t(styles.label)}</span>
      {run.status === "budget_exceeded" ? (
        <Button
          type="button"
          size="sm"
          data-testid="relax-budget"
          disabled={actionPending}
          onClick={onRelax}
          className="h-7 rounded-lg px-2.5 text-[11px]"
        >
          {t("Temporarily raise limits & continue")}
        </Button>
      ) : null}
      <button
        type="button"
        data-testid="open-task-detail"
        onClick={onOpenDetail}
        className="ml-auto inline-flex items-center rounded-full px-2 py-0.5 text-caption-1 font-medium text-accent transition-colors duration-150 hover:bg-fill-secondary-elevated"
      >
        {t("Task details")}
      </button>
    </div>
  );
}
