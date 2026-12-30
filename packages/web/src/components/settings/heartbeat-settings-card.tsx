import { Save } from "lucide-react";
import type { HeartbeatSettingsDto } from "@muse/shared";
import { useI18n } from "../../lib/i18n";
import { formatScheduleTime } from "../../lib/schedule";
import { SettingsGroup, SettingsToggleRow } from "../common/setting-row";
import { AlertBanner } from "../ui/alert-banner";
import { Button } from "../ui/button";
import { Field, FieldDescription, FieldGroup, FieldLabel } from "../ui/form-field";
import { Input } from "../ui/input";
import { Separator } from "../ui/separator";
import { Skeleton } from "../ui/skeleton";
import { Spinner } from "../ui/spinner";

export interface HeartbeatSettingsCardProps {
  settings: HeartbeatSettingsDto | null;
  enabledDraft: boolean;
  intervalDraft: string;
  timezone: string;
  loading: boolean;
  saving: boolean;
  notice: { kind: "ok" | "error"; text: string } | null;
  onEnabledChange: (value: boolean) => void;
  onIntervalChange: (value: string) => void;
  onSubmit: () => void;
}

/** Presentational Heartbeat schedule configuration card. */
export function HeartbeatSettingsCard({
  settings,
  enabledDraft,
  intervalDraft,
  timezone,
  loading,
  saving,
  notice,
  onEnabledChange,
  onIntervalChange,
  onSubmit,
}: HeartbeatSettingsCardProps) {
  const { t, locale } = useI18n();
  return (
    <SettingsGroup testId="heartbeat-settings-card">
      <SettingsToggleRow
        id="heartbeat-enabled-switch"
        testId="heartbeat-enabled-toggle"
        label={t("Heartbeat check-ins")}
        ariaLabel={t("Enable Heartbeat")}
        description={t(
          "Muse wakes up on this interval to inspect explicit - [ ] checklist items in HEARTBEAT.md. The schedule is persisted in SQLite across restarts.",
        )}
        checked={enabledDraft}
        onCheckedChange={onEnabledChange}
        disabled={loading || saving}
      />
      <Separator className="mx-3 w-auto" />
      <form
        className="p-3"
        onSubmit={(event) => {
          event.preventDefault();
          onSubmit();
        }}
      >
        {loading ? (
          <div className="flex flex-col gap-2 py-1" aria-busy="true">
            <span className="sr-only">{t("Loading Heartbeat settings…")}</span>
            <Skeleton className="h-9 rounded-12" />
            <Skeleton className="h-14 rounded-12" />
          </div>
        ) : (
          <FieldGroup className="gap-3">
            <FieldGroup columns={2} className="gap-3">
              <Field>
                <FieldLabel htmlFor="heartbeat-interval-minutes">
                  {t("Check interval (minutes)")}
                </FieldLabel>
                <Input
                  id="heartbeat-interval-minutes"
                  data-testid="heartbeat-interval-input"
                  type="number"
                  min={1}
                  max={1440}
                  value={intervalDraft}
                  disabled={saving}
                  onChange={(event) => onIntervalChange(event.target.value)}
                  className="h-9 rounded-12"
                />
                <FieldDescription>
                  {t("Between 1 and 1440 minutes; default 30.")}
                </FieldDescription>
              </Field>
              <div className="rounded-12 bg-fill-primary px-3 py-2 text-caption-1 text-text-secondary">
                <p>
                  {t("Next check")}:{" "}
                  {settings?.nextCheckAt
                    ? formatScheduleTime(settings.nextCheckAt, locale, timezone)
                    : t("Not scheduled")}
                </p>
                <p className="mt-1">
                  {t("Last checked")}:{" "}
                  {settings?.lastCheckedAt
                    ? formatScheduleTime(settings.lastCheckedAt, locale, timezone)
                    : t("Never")}
                </p>
              </div>
            </FieldGroup>
            <div className="flex flex-wrap items-center gap-2">
              <Button
                type="submit"
                size="sm"
                data-testid="heartbeat-save"
                aria-busy={saving}
                disabled={saving}
              >
                {saving ? (
                  <Spinner data-icon="inline-start" />
                ) : (
                  <Save data-icon="inline-start" aria-hidden />
                )}
                {t("Save Heartbeat")}
              </Button>
              <span className="text-caption-1 text-text-secondary">
                {t("Empty or [NO_ACTION] check-ins never send notifications.")}
              </span>
            </div>
            {notice ? (
              <AlertBanner tone={notice.kind} testId="heartbeat-notice">
                {notice.text}
              </AlertBanner>
            ) : null}
          </FieldGroup>
        )}
      </form>
    </SettingsGroup>
  );
}
