import { Banknote } from "lucide-react";
import { useUsage } from "../../hooks/use-usage";
import { useI18n } from "../../lib/i18n";
import { SettingRow, SettingsGroup } from "../common/setting-row";
import { AlertBanner } from "../ui/alert-banner";
import { Badge } from "../ui/badge";
import { Button } from "../ui/button";
import { EmptyState } from "../ui/empty-state";
import { Progress } from "../ui/progress";
import { Skeleton } from "../ui/skeleton";
import { formatUsd } from "../usage/usage-format";

export { formatUsd };

export function clampUsagePercent(ratio: number | undefined): number {
  return Math.max(0, Math.min(100, Math.round((ratio ?? 0) * 100)));
}

export interface WalletPanelProps {
  onOpenUsage: () => void;
}

/** Displays self-hosted usage summary in Muse's 2-section Wallet layout. */
export function WalletPanel({ onOpenUsage }: WalletPanelProps) {
  const { t } = useI18n();
  const { overview, loading, notice } = useUsage();
  const monthPercent = clampUsagePercent(overview?.month.ratio);

  return (
    <div data-testid="settings-wallet-panel" className="flex flex-col gap-6">
      <p className="text-subheadline text-text-primary">
        {t(
          "Muse Local runs entirely on your own infrastructure. Payment methods are not required.",
        )}
      </p>

      {notice ? (
        <AlertBanner tone={notice.kind} testId="wallet-notice">
          {notice.text}
        </AlertBanner>
      ) : null}

      <SettingsGroup label={t("Payment methods")} divided>
        {loading ? (
          <div
            role="status"
            aria-busy="true"
            aria-label={t("Loading usage and budgets…")}
            data-testid="wallet-loading"
            className="flex flex-col gap-2 p-2"
          >
            <Skeleton className="h-14 w-full rounded-12" />
            <Skeleton className="h-12 w-full rounded-12" />
          </div>
        ) : !overview ? (
          <EmptyState
            testId="wallet-unavailable"
            description={t("Unable to load usage overview.")}
            className="py-6"
          />
        ) : (
          [
            <div
              key="month-spend"
              data-testid="wallet-month-spend"
              className="flex flex-col gap-2 px-3 py-2.5"
            >
              <div className="flex flex-wrap items-center gap-2">
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-body-muse text-text-primary">
                      {t("Monthly usage")}
                    </span>
                    <Badge tone={overview.month.exceeded ? "warning" : "success"}>
                      {overview.month.exceeded
                        ? t("Budget exceeded")
                        : t("Within budget")}
                    </Badge>
                  </div>
                  <p className="mt-0.5 font-mono text-footnote text-text-secondary">
                    {formatUsd(overview.month.costUsd)} /{" "}
                    {formatUsd(overview.month.limitUsd)}
                    {" · "}
                    {t("Daily spend {spent} of {limit}", {
                      spent: formatUsd(overview.today.costUsd),
                      limit: formatUsd(overview.today.limitUsd),
                    })}
                    {" · "}
                    {t("{count} calls", { count: overview.totals.calls })}
                  </p>
                </div>
                <Button
                  type="button"
                  variant="link"
                  size="sm"
                  data-testid="wallet-open-usage"
                  onClick={onOpenUsage}
                >
                  {t("Open usage & budget")}
                </Button>
              </div>
              <Progress
                value={monthPercent}
                label={t("Monthly usage")}
                tone={overview.month.exceeded ? "warning" : "default"}
              />
            </div>,
            <SettingRow
              key="external-methods"
              label={t("External payment methods")}
              control={
                <span className="text-subheadline text-text-secondary">
                  {t("Not required")}
                </span>
              }
            />,
          ]
        )}
      </SettingsGroup>

      <SettingsGroup label={t("Purchase history")} divided>
        <SettingRow
          icon={
            <Banknote
              aria-hidden="true"
              className="size-5 text-text-primary"
            />
          }
          label={t("Pre-approved purchases")}
          control={
            <span className="text-subheadline text-text-secondary">
              {t("None")}
            </span>
          }
          disclosure="chevron"
        />
        <SettingRow
          label={t("Purchase history")}
          control={
            <span className="text-subheadline text-text-secondary">
              {t("No purchases")}
            </span>
          }
        />
      </SettingsGroup>
    </div>
  );
}
