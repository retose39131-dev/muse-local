import { Save } from "lucide-react";
import { useI18n } from "../../lib/i18n";
import { SettingsGroup, SettingsSelectRow } from "../common/setting-row";
import { AlertBanner } from "../ui/alert-banner";
import { Button } from "../ui/button";
import { Separator } from "../ui/separator";
import { Spinner } from "../ui/spinner";

export interface OwnerTimezoneCardProps {
  timezone: string;
  timezoneDraft: string;
  timezoneOptions: readonly string[];
  loading: boolean;
  saving: boolean;
  notice: { kind: "ok" | "error"; text: string } | null;
  onTimezoneDraftChange: (value: string) => void;
  onSubmit: () => void;
}

/** Presentational Owner timezone card used by General Settings. */
export function OwnerTimezoneCard({
  timezone,
  timezoneDraft,
  timezoneOptions,
  loading,
  saving,
  notice,
  onTimezoneDraftChange,
  onSubmit,
}: OwnerTimezoneCardProps) {
  const { t } = useI18n();

  return (
    <SettingsGroup
      testId="owner-timezone-card"
      label={t("Owner timezone")}
      action={
        <span
          data-testid="owner-timezone-current"
          className="rounded-full bg-fill-secondary-elevated px-2.5 py-0.5 font-mono text-caption-1 text-text-secondary"
        >
          {timezone}
        </span>
      }
      footer={t(
        "Routine schedules and quiet hours are evaluated in your local IANA timezone instead of UTC.",
      )}
    >
      {loading ? (
        <div className="flex items-center gap-2 px-3 py-3 text-footnote text-text-secondary">
          <Spinner size="sm" />
          {t("Loading timezone…")}
        </div>
      ) : (
        <form
          className="flex flex-col"
          onSubmit={(event) => {
            event.preventDefault();
            onSubmit();
          }}
        >
          <SettingsSelectRow
            id="owner-timezone-select"
            testId="owner-timezone-select"
            label={t("IANA timezone")}
            description={t(
              "For example Asia/Shanghai, Europe/London or America/New_York.",
            )}
            value={timezoneDraft}
            disabled={saving}
            options={timezoneOptions.map((zone) => ({
              value: zone,
              label: zone,
            }))}
            onValueChange={onTimezoneDraftChange}
          />
          <Separator className="mx-3 w-auto" />
          <div className="flex flex-wrap items-center justify-between gap-2 px-3 py-2.5">
            <span className="text-caption-1 text-text-secondary">
              {t("One-shot reminders always keep their exact UTC instant.")}
            </span>
            <Button
              type="submit"
              size="sm"
              data-testid="owner-timezone-save"
              aria-busy={saving}
              disabled={saving}
            >
              {saving ? (
                <Spinner data-icon="inline-start" />
              ) : (
                <Save data-icon="inline-start" aria-hidden="true" />
              )}
              {t("Save timezone")}
            </Button>
          </div>
          {notice ? (
            <div className="px-3 pb-2.5">
              <AlertBanner tone={notice.kind} testId="owner-timezone-notice">
                {notice.text}
              </AlertBanner>
            </div>
          ) : null}
        </form>
      )}
    </SettingsGroup>
  );
}
