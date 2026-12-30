import type {
  NotificationSettingsDto,
  NotificationSettingsUpdateRequest,
} from "@muse/shared";
import { useI18n } from "../../lib/i18n";
import { SettingsToggleRow } from "../common/setting-row";
import { Card } from "../ui/card";
import { Checkbox } from "../ui/checkbox";
import { Field, FieldGroup, FieldLabel } from "../ui/form-field";
import { Separator } from "../ui/separator";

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
  hideDescription?: boolean;
  onUpdate: (
    patch: NotificationSettingsUpdateRequest,
    successText: string,
  ) => void;
}

/** Presentational channel and Run-event delivery preference card. */
export function DeliveryPreferencesCard({
  settings,
  busy,
  hideDescription = false,
  onUpdate,
}: DeliveryPreferencesCardProps) {
  const { t } = useI18n();
  const toggles = [
    ["enabled", "Master switch"],
    ["webPushEnabled", "Web Push"],
    ["webhookEnabled", "Webhooks"],
  ] as const;

  return (
    <Card variant="grouped" className="flex flex-col gap-3 p-4">
      <div>
        <h3 className="text-body-emphasized text-text-primary">
          {t("Delivery preferences")}
        </h3>
        {!hideDescription ? (
          <p className="mt-0.5 text-footnote text-text-secondary">
            {t(
              "Choose which channels and Run events trigger proactive notifications. Delivery failures are logged and never block a Run.",
            )}
          </p>
        ) : null}
      </div>

      <div className="flex flex-col rounded-12 bg-fill-primary px-1 py-0.5">
        {toggles.map(([key, label], index) => {
          const enabled = settings[key];
          return (
            <div key={key} className="flex flex-col">
              {index > 0 ? <Separator className="mx-3 w-auto" /> : null}
              <SettingsToggleRow
                id={`notification-switch-${key}`}
                testId={`notification-toggle-${key}`}
                label={t(label)}
                ariaLabel={t(label)}
                checked={enabled}
                disabled={busy !== null}
                onCheckedChange={(next) =>
                  void onUpdate(
                    { [key]: next },
                    t(next ? "{label} enabled." : "{label} disabled.", {
                      label: t(label),
                    }),
                  )
                }
              />
            </div>
          );
        })}
      </div>

      <FieldGroup columns={2} className="gap-2">
        {EVENT_LABELS.map((event) => (
          <Field
            key={event.key}
            orientation="horizontal"
            className="items-start rounded-12 border border-fill-divider bg-fill-primary px-3 py-2.5"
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
              <span className="block text-footnote-medium text-text-primary">
                {t(event.label)}
              </span>
              <span className="block text-caption-1 text-text-secondary">
                {t(event.description)}
              </span>
            </FieldLabel>
          </Field>
        ))}
      </FieldGroup>
    </Card>
  );
}
