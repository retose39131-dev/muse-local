import { Save } from "lucide-react";
import { useI18n } from "../../lib/i18n";
import type { AntiNoiseDraft } from "../../lib/notification-settings-draft";
import { SettingsGroup, SettingsToggleRow } from "../common/setting-row";
import { AlertBanner } from "../ui/alert-banner";
import { Button } from "../ui/button";
import { Field, FieldDescription, FieldGroup, FieldLabel } from "../ui/form-field";
import { Input } from "../ui/input";
import { Separator } from "../ui/separator";
import { Spinner } from "../ui/spinner";

export type { AntiNoiseDraft };

export interface AntiNoiseSettingsCardProps {
  draft: AntiNoiseDraft;
  timezone: string;
  saving: boolean;
  notice: { kind: "ok" | "error"; text: string } | null;
  onDraftChange: (draft: AntiNoiseDraft) => void;
  onSubmit: () => void;
}

/** Presentational anti-noise notification gating settings. */
export function AntiNoiseSettingsCard({
  draft,
  timezone,
  saving,
  notice,
  onDraftChange,
  onSubmit,
}: AntiNoiseSettingsCardProps) {
  const { t } = useI18n();
  return (
    <SettingsGroup testId="anti-noise-settings-card">
      <SettingsToggleRow
        id="anti-noise-enabled-switch"
        testId="anti-noise-enabled"
        label={t("Anti-noise gating")}
        ariaLabel={t("Enable quiet hours")}
        description={t(
          "Quiet hours and duplicate cooldowns keep background Routines and Heartbeat check-ins from spamming you. Urgent approvals and takeovers still bypass quiet hours.",
        )}
        checked={draft.quietHoursEnabled}
        onCheckedChange={(value) =>
          onDraftChange({ ...draft, quietHoursEnabled: value })
        }
        disabled={saving}
      />
      <Separator className="mx-3 w-auto" />
      <form
        className="p-3"
        onSubmit={(event) => {
          event.preventDefault();
          onSubmit();
        }}
      >
        <FieldGroup className="gap-3">
          <FieldGroup columns={2} className="gap-3">
            <Field>
              <FieldLabel htmlFor="anti-noise-start">
                {t("Quiet start")}
              </FieldLabel>
              <Input
                id="anti-noise-start"
                data-testid="anti-noise-start"
                type="time"
                value={draft.quietStart}
                onChange={(event) =>
                  onDraftChange({ ...draft, quietStart: event.target.value })
                }
                disabled={saving}
                className="h-9 rounded-12 font-mono"
              />
              <FieldDescription>{t("24-hour HH:MM")}</FieldDescription>
            </Field>
            <Field>
              <FieldLabel htmlFor="anti-noise-end">{t("Quiet end")}</FieldLabel>
              <Input
                id="anti-noise-end"
                data-testid="anti-noise-end"
                type="time"
                value={draft.quietEnd}
                onChange={(event) =>
                  onDraftChange({ ...draft, quietEnd: event.target.value })
                }
                disabled={saving}
                className="h-9 rounded-12 font-mono"
              />
              <FieldDescription>
                {t("Quiet hours use {timezone}.", { timezone })}
              </FieldDescription>
            </Field>
            <Field className="sm:col-span-2">
              <FieldLabel htmlFor="anti-noise-dedup">
                {t("Dedup window (minutes)")}
              </FieldLabel>
              <Input
                id="anti-noise-dedup"
                data-testid="anti-noise-dedup"
                type="number"
                min={0}
                max={1440}
                value={draft.dedupWindowMinutes}
                onChange={(event) =>
                  onDraftChange({
                    ...draft,
                    dedupWindowMinutes: event.target.value,
                  })
                }
                disabled={saving}
                className="h-9 rounded-12"
              />
              <FieldDescription>
                {t("0 disables duplicate suppression.")}
              </FieldDescription>
            </Field>
          </FieldGroup>
          <div className="flex flex-wrap items-center gap-2">
            <Button
              type="submit"
              size="sm"
              data-testid="anti-noise-save"
              aria-busy={saving}
              disabled={saving}
            >
              {saving ? (
                <Spinner data-icon="inline-start" />
              ) : (
                <Save data-icon="inline-start" aria-hidden />
              )}
              {t("Save anti-noise settings")}
            </Button>
            <span className="text-caption-1 text-text-secondary">
              {t("No-action or empty background runs are suppressed automatically.")}
            </span>
          </div>
          {notice ? (
            <AlertBanner tone={notice.kind} testId="anti-noise-notice">
              {notice.text}
            </AlertBanner>
          ) : null}
        </FieldGroup>
      </form>
    </SettingsGroup>
  );
}
