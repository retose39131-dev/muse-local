import { LogOut, Monitor, Wallet } from "lucide-react";
import type { OwnerSessionDto } from "@muse/shared";
import { useOwnerSessions } from "../../hooks/use-owner-sessions";
import { useUsage } from "../../hooks/use-usage";
import { localeCode, useI18n } from "../../lib/i18n";
import { AlertBanner } from "../ui/alert-banner";
import { Badge } from "../ui/badge";
import { Button } from "../ui/button";
import { SectionCard } from "../ui/card";
import { EmptyState } from "../ui/empty-state";
import { Progress } from "../ui/progress";
import { Skeleton } from "../ui/skeleton";
import { Spinner } from "../ui/spinner";
import { SettingsGroup } from "../common/setting-row";

export function formatUsd(value: number): string {
  if (value === 0) return "$0.00";
  if (Math.abs(value) < 0.01) return `$${value.toFixed(6)}`;
  return `$${value.toFixed(4)}`;
}

export function formatSessionTime(iso: string): string {
  const date = new Date(iso);
  return Number.isNaN(date.getTime()) ? iso : date.toLocaleString(localeCode());
}

export function shortBrowserLabel(userAgent: string): string {
  const browser = /Edg\//.test(userAgent)
    ? "Edge"
    : /OPR\//.test(userAgent)
      ? "Opera"
      : /Firefox\/|FxiOS\//.test(userAgent)
        ? "Firefox"
        : /Chrome\/|CriOS\//.test(userAgent)
          ? "Chrome"
          : /Safari\//.test(userAgent)
            ? "Safari"
            : null;
  const platform = /Android/.test(userAgent)
    ? "Android"
    : /iPhone|iPad|iPod/.test(userAgent)
      ? "iOS"
      : /Mac OS X|Macintosh/.test(userAgent)
        ? "macOS"
        : /Windows/.test(userAgent)
          ? "Windows"
          : /Linux/.test(userAgent)
            ? "Linux"
            : null;
  if (!browser) return userAgent.trim();
  return platform ? `${browser} · ${platform}` : browser;
}

export function deviceLabel(
  session: OwnerSessionDto,
  t: (key: string) => string,
): string {
  if (session.userAgent?.trim()) {
    return shortBrowserLabel(session.userAgent.trim());
  }
  return session.current ? t("This browser") : t("Other signed-in device");
}

export function clampUsagePercent(ratio: number | undefined): number {
  return Math.max(0, Math.min(100, Math.round((ratio ?? 0) * 100)));
}

/** Displays active Owner sessions and allows revoking devices. */
export function DevicesPanel() {
  const { t } = useI18n();
  const {
    sessions,
    loading,
    busyId,
    revokingOthers,
    notice,
    revoke,
    revokeOthers,
  } = useOwnerSessions();
  const hasOtherSessions = sessions.some((session) => !session.current);
  const anyBusy = busyId !== null || revokingOthers;
  return (
    <div data-testid="settings-devices-panel" className="flex flex-col gap-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-subheadline text-text-secondary">
          {t(
            "Devices currently signed in to this self-hosted Muse Local instance.",
          )}
        </p>
        {hasOtherSessions ? (
          <Button
            type="button"
            variant="outline"
            size="sm"
            data-testid="sessions-revoke-others"
            aria-busy={revokingOthers}
            disabled={anyBusy}
            onClick={() => void revokeOthers()}
          >
            {revokingOthers ? (
              <Spinner data-icon="inline-start" />
            ) : (
              <LogOut data-icon="inline-start" />
            )}
            {revokingOthers
              ? t("Signing out other devices…")
              : t("Sign out other devices")}
          </Button>
        ) : null}
      </div>
      {notice ? (
        <AlertBanner tone={notice.kind} testId="sessions-notice">
          {notice.text}
        </AlertBanner>
      ) : null}
      <SettingsGroup
        label={t("Phones and computers")}
        testId="owner-sessions-list"
      >
        {loading ? (
          <div
            data-testid="sessions-loading"
            role="status"
            aria-busy="true"
            aria-label={t("Loading sessions…")}
            className="flex flex-col gap-2 px-3 py-2"
          >
            {[0, 1].map((index) => (
              <div
                key={index}
                className="flex min-h-[54px] items-center gap-3 rounded-12 py-2"
              >
                <Skeleton className="size-8 shrink-0 rounded-full" />
                <div className="flex min-w-0 flex-1 flex-col gap-1.5">
                  <Skeleton className="h-4 w-36" />
                  <Skeleton className="h-3 w-56 max-w-full" />
                </div>
                <Skeleton className="h-8 w-20 shrink-0 rounded-10" />
              </div>
            ))}
          </div>
        ) : sessions.length === 0 ? (
          <EmptyState
            testId="sessions-empty"
            icon={Monitor}
            title={t("No active sessions.")}
            description={t(
              "Sign in from a browser or device to manage active sessions here.",
            )}
            className="py-6"
          />
        ) : (
          sessions.map((session) => {
            const revoking = busyId === session.id;
            return (
              <div
                key={session.id}
                data-testid="session-row"
                data-current={session.current ? "true" : "false"}
                className="flex min-h-[54px] w-full items-center gap-3 rounded-12 px-3 py-2"
              >
                <span className="inline-flex size-8 shrink-0 items-center justify-center rounded-full bg-fill-primary text-text-secondary">
                  <Monitor className="size-4" />
                </span>
                <span className="min-w-0 flex-1">
                  <span className="flex items-center gap-2">
                    <span className="truncate text-body-muse text-text-primary">
                      {deviceLabel(session, t)}
                    </span>
                    {session.current ? (
                      <Badge tone="accent">{t("Current device")}</Badge>
                    ) : null}
                  </span>
                  <span className="mt-0.5 block text-subheadline text-text-secondary">
                    {t("Signed in {created} · Last seen {seen}", {
                      created: formatSessionTime(session.createdAt),
                      seen: formatSessionTime(session.lastSeenAt),
                    })}
                  </span>
                </span>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  data-testid="session-revoke"
                  aria-busy={revoking}
                  disabled={anyBusy}
                  onClick={() => void revoke(session)}
                >
                  {revoking ? <Spinner data-icon="inline-start" /> : null}
                  {revoking ? t("Revoking…") : t("Revoke")}
                </Button>
              </div>
            );
          })
        )}
      </SettingsGroup>
    </div>
  );
}

/** Displays self-hosted usage summary with a shortcut to full budgets. */
export function WalletPanel({ onOpenUsage }: { onOpenUsage: () => void }) {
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
        icon={<Wallet className="size-[18px]" />}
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
          {loading || !overview ? (
            <p className="text-subheadline text-text-secondary">
              {t("Loading usage and budgets…")}
            </p>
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
