import { Activity, Save } from "lucide-react";
import type { HeartbeatSettingsDto } from "@muse/shared";
import { useI18n } from "../../lib/i18n";
import { formatScheduleTime } from "../../lib/schedule";
import { AlertBanner } from "../ui/alert-banner";
import { Button } from "../ui/button";
import { SectionCard } from "../ui/card";
import { Field, FieldDescription, FieldGroup, FieldLabel } from "../ui/form-field";
import { Input } from "../ui/input";
import { Spinner } from "../ui/spinner";
import { Switch } from "../ui/switch";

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
    <SectionCard
      data-testid="heartbeat-settings-card"
      title={t("Heartbeat check-ins")}
      description={t(
        "Muse wakes up on this interval to inspect explicit - [ ] checklist items in HEARTBEAT.md. The schedule is persisted in SQLite across restarts.",
      )}
      icon={<Activity className="size-[18px]" />}
      action={
        <Switch
          checked={enabledDraft}
          onCheckedChange={onEnabledChange}
          ariaLabel={t("Enable Heartbeat")}
          testId="heartbeat-enabled-toggle"
          disabled={loading || saving}
        />
      }
    >
      <form
        className="p-2.5 pt-1"
        onSubmit={(event) => {
          event.preventDefault();
          onSubmit();
        }}
      >
        {loading ? (
          <p className="flex items-center gap-2 py-2 text-footnote text-text-secondary">
            <Spinner className="size-3.5" />
            {t("Loading Heartbeat settings…")}
          </p>
        ) : (
          <FieldGroup className="gap-3">
            <div className="grid gap-3 sm:grid-cols-2">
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
            </div>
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
    </SectionCard>
  );
}
