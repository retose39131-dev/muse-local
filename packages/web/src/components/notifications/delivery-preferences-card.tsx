import type {
  NotificationSettingsDto,
  NotificationSettingsUpdateRequest,
} from "@muse/shared";
import { useI18n } from "../../lib/i18n";
import { cn } from "../../lib/utils";
import { Button } from "../ui/button";
import { Card } from "../ui/card";
import { Checkbox } from "../ui/checkbox";
import { Field, FieldGroup, FieldLabel } from "../ui/form-field";

const EVENT_LABELS: Array<{
  key: keyof NotificationSettingsDto["events"];
  label: string;
  description: string;
}> = [
  {
    key: "approvalCreated",
    label: "Approvals",
    description: "A Run is suspended waiting for Owner approval.",
  },
  {
    key: "waitingTakeover",
    label: "Takeover",
    description: "Muse needs help in the Live Browser.",
  },
  {
    key: "budgetExceeded",
    label: "Budget limits",
    description: "A hard cost or step ceiling was reached.",
  },
  {
    key: "runCompleted",
    label: "Run completion",
    description: "A background Run finishes.",
  },
  {
    key: "routinePaused",
    label: "Routine paused",
    description: "A Routine auto-pauses after failures or budget limits.",
  },
];

export interface DeliveryPreferencesCardProps {
  settings: NotificationSettingsDto;
  busy: string | null;
  onUpdate: (
    patch: NotificationSettingsUpdateRequest,
    successText: string,
  ) => void;
}

/** Presentational channel and Run-event delivery preference card. */
export function DeliveryPreferencesCard({
  settings,
  busy,
  onUpdate,
}: DeliveryPreferencesCardProps) {
  const { t } = useI18n();
  const toggles = [
    ["enabled", "Master switch"],
    ["webPushEnabled", "Web Push"],
    ["webhookEnabled", "Webhooks"],
  ] as const;

  return (
    <Card variant="glass" className="p-4">
      <h3 className="text-[13.5px] font-semibold text-text-primary">
        {t("Delivery preferences")}
      </h3>
      <p className="mt-1 text-[11.5px] leading-5 text-text-secondary">
        {t(
          "Choose which channels and Run events trigger proactive notifications. Delivery failures are logged and never block a Run.",
        )}
      </p>
      <div className="mt-3 flex flex-wrap gap-2">
        {toggles.map(([key, label]) => {
          const enabled = settings[key];
          return (
            <Button
              key={key}
              type="button"
              size="sm"
              variant={enabled ? "secondary" : "outline"}
              data-testid={`notification-toggle-${key}`}
              data-enabled={enabled ? "true" : "false"}
              aria-pressed={enabled}
              disabled={busy !== null}
              onClick={() =>
                void onUpdate(
                  { [key]: !enabled },
                  t(enabled ? "{label} disabled." : "{label} enabled.", {
                    label: t(label),
                  }),
                )
              }
            >
              <span
                aria-hidden="true"
                className={cn(
                  "size-1.5 rounded-full",
                  enabled ? "bg-text-success" : "bg-text-tertiary",
                )}
              />
              {t(label)}
            </Button>
          );
        })}
      </div>
      <FieldGroup columns={2} className="mt-3 gap-1.5">
        {EVENT_LABELS.map((event) => (
          <Field
            key={event.key}
            orientation="horizontal"
            className="items-start rounded-xl border border-fill-divider bg-fill-primary px-2.5 py-2 text-[11.5px]"
          >
            <Checkbox
              id={`notification-event-${event.key}`}
              testId={`notification-event-${event.key}`}
              checked={settings.events[event.key]}
              disabled={busy !== null}
              onCheckedChange={() =>
                void onUpdate(
                  { events: { [event.key]: !settings.events[event.key] } },
                  t(
                    settings.events[event.key]
                      ? "{label} notifications disabled."
                      : "{label} notifications enabled.",
                    { label: t(event.label) },
                  ),
                )
              }
              ariaLabel={t(event.label)}
              className="mt-0.5"
            />
            <FieldLabel
              htmlFor={`notification-event-${event.key}`}
              className="min-w-0 flex-1 cursor-pointer font-normal"
            >
              <span className="block font-medium text-text-secondary">
                {t(event.label)}
              </span>
              <span className="block text-[10.5px] leading-4 text-text-tertiary">
                {t(event.description)}
              </span>
            </FieldLabel>
          </Field>
        ))}
      </FieldGroup>
    </Card>
  );
}
