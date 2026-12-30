import { Wallet } from "lucide-react";
import { useUsage } from "../../hooks/use-usage";
import { useI18n } from "../../lib/i18n";
import { AlertBanner } from "../ui/alert-banner";
import { Badge } from "../ui/badge";
import { Button } from "../ui/button";
import { SectionCard } from "../ui/card";
import { EmptyState } from "../ui/empty-state";
import { Progress } from "../ui/progress";
import { Skeleton } from "../ui/skeleton";

export function formatUsd(value: number): string {
  if (value === 0) return "$0.00";
  if (Math.abs(value) < 0.01) return `$${value.toFixed(6)}`;
  return `$${value.toFixed(4)}`;
}

export function clampUsagePercent(ratio: number | undefined): number {
  return Math.max(0, Math.min(100, Math.round((ratio ?? 0) * 100)));
}

export interface WalletPanelProps {
  onOpenUsage: () => void;
}

/** Displays self-hosted usage summary with a shortcut to full budgets. */
export function WalletPanel({ onOpenUsage }: WalletPanelProps) {
  const { t } = useI18n();
  const { overview, loading, notice } = useUsage();
  const monthPercent = clampUsagePercent(overview?.month.ratio);
  return (
    <div data-testid="settings-wallet-panel" className="flex flex-col gap-5">
      <p className="text-subheadline text-text-secondary">
        {t(
          "Muse Local runs entirely on your own infrastructure. Payment methods are not required.",
        )}
      </p>
      {notice ? (
        <AlertBanner tone={notice.kind} testId="wallet-notice">
          {notice.text}
        </AlertBanner>
      ) : null}
      <SectionCard
        title={t("Payment methods")}
        description={t("Self-hosted instance · no purchases or payment methods")}
        icon={<Wallet className="size-[18px]" aria-hidden="true" />}
        action={
          <Button
            type="button"
            size="sm"
            data-testid="wallet-open-usage"
            onClick={onOpenUsage}
          >
            {t("Open usage & budget")}
          </Button>
        }
      >
        <div className="flex flex-col gap-3 px-2.5 pb-2.5">
          {loading ? (
            <div
              role="status"
              aria-busy="true"
              aria-label={t("Loading usage and budgets…")}
              data-testid="wallet-loading"
              className="flex flex-col gap-3"
            >
              <Skeleton className="h-24 w-full rounded-12" />
              <div className="grid gap-2 sm:grid-cols-3">
                <Skeleton className="h-14 w-full rounded-12" />
                <Skeleton className="h-14 w-full rounded-12" />
                <Skeleton className="h-14 w-full rounded-12" />
              </div>
            </div>
          ) : !overview ? (
            <EmptyState
              testId="wallet-unavailable"
              description={t("Unable to load usage overview.")}
            />
          ) : (
            <>
              <div
                data-testid="wallet-month-spend"
                className="rounded-12 bg-fill-primary p-3"
              >
                <div className="flex items-center gap-2">
                  <span className="text-body-emphasized text-text-primary">
                    {t("Monthly usage")}
                  </span>
                  <Badge tone={overview.month.exceeded ? "warning" : "success"}>
                    {overview.month.exceeded
                      ? t("Budget exceeded")
                      : t("Within budget")}
                  </Badge>
                  <span className="ml-auto font-mono text-footnote text-text-secondary">
                    {formatUsd(overview.month.costUsd)} /{" "}
                    {formatUsd(overview.month.limitUsd)}
                  </span>
                </div>
                <Progress
                  value={monthPercent}
                  label={t("Monthly usage")}
                  tone={overview.month.exceeded ? "warning" : "default"}
                  className="mt-2"
                />
                <p className="mt-1.5 text-footnote text-text-tertiary">
                  {t("Daily spend {spent} of {limit}", {
                    spent: formatUsd(overview.today.costUsd),
                    limit: formatUsd(overview.today.limitUsd),
                  })}
                </p>
              </div>
              <div className="grid gap-2 sm:grid-cols-3">
                <div className="rounded-12 bg-fill-primary px-3 py-2">
                  <p className="text-caption-1 text-text-tertiary">
                    {t("Purchase history")}
                  </p>
                  <p className="text-footnote-medium text-text-primary">
                    {t("No purchases")}
                  </p>
                </div>
                <div className="rounded-12 bg-fill-primary px-3 py-2">
                  <p className="text-caption-1 text-text-tertiary">
                    {t("Pre-approved purchases")}
                  </p>
                  <p className="text-footnote-medium text-text-primary">
                    {t("None")}
                  </p>
                </div>
                <div className="rounded-12 bg-fill-primary px-3 py-2">
                  <p className="text-caption-1 text-text-tertiary">
                    {t("Total calls")}
                  </p>
                  <p className="font-mono text-footnote-medium text-text-primary">
                    {overview.totals.calls}
                  </p>
                </div>
              </div>
            </>
          )}
        </div>
      </SectionCard>
    </div>
  );
}
