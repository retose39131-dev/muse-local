import { Globe2, Save } from "lucide-react";
import { useI18n } from "../../lib/i18n";
import { AlertBanner } from "../ui/alert-banner";
import { Button } from "../ui/button";
import { SectionCard } from "../ui/card";
import { Field, FieldDescription, FieldGroup, FieldLabel } from "../ui/form-field";
import { Select } from "../ui/select";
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
    <SectionCard
      data-testid="owner-timezone-card"
      title={t("Owner timezone")}
      description={t(
        "Routine schedules and quiet hours are evaluated in your local IANA timezone instead of UTC.",
      )}
      icon={<Globe2 className="size-[18px]" />}
      action={
        <span
          data-testid="owner-timezone-current"
          className="rounded-full bg-fill-primary px-2.5 py-1 font-mono text-caption-1 text-text-secondary"
        >
          {timezone}
        </span>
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
            <Spinner size="sm" />
            {t("Loading timezone…")}
          </p>
        ) : (
          <FieldGroup className="gap-3">
            <Field disabled={saving}>
              <FieldLabel htmlFor="owner-timezone-select">
                {t("IANA timezone")}
              </FieldLabel>
              <Select
                id="owner-timezone-select"
                data-testid="owner-timezone-select"
                value={timezoneDraft}
                disabled={saving}
                onChange={(event) => onTimezoneDraftChange(event.target.value)}
              >
                {timezoneOptions.map((zone) => (
                  <option key={zone} value={zone}>
                    {zone}
                  </option>
                ))}
              </Select>
              <FieldDescription>
                {t("For example Asia/Shanghai, Europe/London or America/New_York.")}
              </FieldDescription>
            </Field>
            <div className="flex flex-wrap items-center gap-2">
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
                  <Save data-icon="inline-start" aria-hidden />
                )}
                {t("Save timezone")}
              </Button>
              <span className="text-caption-1 text-text-secondary">
                {t("One-shot reminders always keep their exact UTC instant.")}
              </span>
            </div>
            {notice ? (
              <AlertBanner tone={notice.kind} testId="owner-timezone-notice">
                {notice.text}
              </AlertBanner>
            ) : null}
          </FieldGroup>
        )}
      </form>
    </SectionCard>
  );
}
