import { useEffect, useState } from "react";
import { Bell, Webhook } from "lucide-react";
import { useHeartbeatSettings } from "../../hooks/use-heartbeat-settings";
import { useNotifications } from "../../hooks/use-notifications";
import { useI18n } from "../../lib/i18n";
import {
  onRoutineEditDraft,
  peekRoutineEditDraft,
} from "../../lib/routine-edit-draft";
import {
  SettingRow,
  SettingsGroup,
  SettingsSubpageHeader,
} from "../common/setting-row";
import {
  NotificationSettingsPanel,
  type NotificationSettingsSection,
} from "../views/notification-settings-panel";
import { RoutinesView } from "../views/routines-view";

export type ChannelsSubpage =
  | Exclude<NotificationSettingsSection, "all">
  | "routines";

const SUBPAGE_TITLES: Record<ChannelsSubpage, string> = {
  "web-push": "Web Push",
  webhooks: "Webhooks",
  delivery: "Delivery preferences",
  "anti-noise": "Anti-noise gating",
  heartbeat: "Heartbeat check-ins",
  routines: "Scheduled Routines",
  logs: "Recent deliveries",
};

interface ChannelsOverviewListProps {
  webPushSummary?: string;
  webhooksSummary?: string;
  deliverySummary?: string;
  antiNoiseSummary?: string;
  heartbeatSummary?: string;
  logsSummary?: string;
  onSelect: (subpage: ChannelsSubpage) => void;
}

function SummaryValue({ value }: { value?: string }) {
  if (!value) return null;
  return <span className="text-subheadline text-text-secondary">{value}</span>;
}

/** Pure presentational root view for the Channels settings tab. */
function ChannelsOverviewList({
  webPushSummary,
  webhooksSummary,
  deliverySummary,
  antiNoiseSummary,
  heartbeatSummary,
  logsSummary,
  onSelect,
}: ChannelsOverviewListProps) {
  const { t } = useI18n();
  return (
    <>
      <p className="text-subheadline text-text-primary">
        {t(
          "Receive proactive alerts and stay connected with Muse across your channels.",
        )}
      </p>

      <SettingsGroup
        label={t("Available")}
        divided
        testId="channels-available-group"
      >
        <SettingRow
          testId="channels-open-web-push"
          icon={
            <span className="inline-flex size-8 items-center justify-center rounded-8 bg-fill-primary text-text-primary">
              <Bell className="size-4" aria-hidden="true" />
            </span>
          }
          label={t("Web Push")}
          control={<SummaryValue value={webPushSummary} />}
          disclosure="chevron"
          onClick={() => onSelect("web-push")}
        />
        <SettingRow
          testId="channels-open-webhooks"
          icon={
            <span className="inline-flex size-8 items-center justify-center rounded-8 bg-fill-primary text-text-primary">
              <Webhook className="size-4" aria-hidden="true" />
            </span>
          }
          label={t("Webhooks")}
          control={<SummaryValue value={webhooksSummary} />}
          disclosure="chevron"
          onClick={() => onSelect("webhooks")}
        />
      </SettingsGroup>

      <SettingsGroup
        label={t("Notifications & automation")}
        divided
        testId="channels-automation-group"
      >
        <SettingRow
          testId="channels-open-delivery"
          label={t("Delivery preferences")}
          control={<SummaryValue value={deliverySummary} />}
          disclosure="chevron"
          onClick={() => onSelect("delivery")}
        />
        <SettingRow
          testId="channels-open-anti-noise"
          label={t("Anti-noise gating")}
          control={<SummaryValue value={antiNoiseSummary} />}
          disclosure="chevron"
          onClick={() => onSelect("anti-noise")}
        />
        <SettingRow
          testId="channels-open-heartbeat"
          label={t("Heartbeat check-ins")}
          control={<SummaryValue value={heartbeatSummary} />}
          disclosure="chevron"
          onClick={() => onSelect("heartbeat")}
        />
        <SettingRow
          testId="channels-open-routines"
          label={t("Scheduled Routines")}
          disclosure="chevron"
          onClick={() => onSelect("routines")}
        />
        <SettingRow
          testId="channels-open-logs"
          label={t("Recent deliveries")}
          control={<SummaryValue value={logsSummary} />}
          disclosure="chevron"
          onClick={() => onSelect("logs")}
        />
      </SettingsGroup>
    </>
  );
}

/** Loads live notification and Heartbeat summaries whenever the root view is visible. */
function ChannelsOverview({
  onSelect,
}: {
  onSelect: (subpage: ChannelsSubpage) => void;
}) {
  const { t } = useI18n();
  const { settings, webhooks, logs, currentEndpoint, loading } =
    useNotifications();
  const heartbeat = useHeartbeatSettings();

  const webPushSummary = loading
    ? undefined
    : currentEndpoint !== null
      ? t("Subscribed")
      : t("Not subscribed");
  const webhooksSummary = loading
    ? undefined
    : t("{count} configured", { count: webhooks.length });
  const deliverySummary = settings
    ? settings.settings.enabled
      ? t("On")
      : t("Off")
    : undefined;
  const antiNoiseSummary = settings
    ? settings.settings.quietHoursEnabled
      ? t("Quiet hours on")
      : t("Off")
    : undefined;
  const heartbeatSummary = heartbeat.settings
    ? heartbeat.settings.enabled
      ? t("Every {minutes}m", { minutes: heartbeat.settings.intervalMinutes })
      : t("Paused")
    : undefined;
  const logsSummary = loading ? undefined : String(logs.length);

  return (
    <ChannelsOverviewList
      webPushSummary={webPushSummary}
      webhooksSummary={webhooksSummary}
      deliverySummary={deliverySummary}
      antiNoiseSummary={antiNoiseSummary}
      heartbeatSummary={heartbeatSummary}
      logsSummary={logsSummary}
      onSelect={onSelect}
    />
  );
}

/** Drill-down Channels, Notifications & Routines settings panel. */
export function ChannelsSettingsPanel() {
  const { t } = useI18n();
  const [subpage, setSubpage] = useState<ChannelsSubpage | null>(() =>
    peekRoutineEditDraft() ? "routines" : null,
  );

  useEffect(
    () =>
      onRoutineEditDraft(() => {
        if (peekRoutineEditDraft()) setSubpage("routines");
      }),
    [],
  );

  return (
    <div
      data-testid="settings-notifications-panel"
      className="flex flex-col gap-5"
    >
      {subpage === null ? (
        <ChannelsOverview onSelect={setSubpage} />
      ) : (
        <>
          <SettingsSubpageHeader
            title={t(SUBPAGE_TITLES[subpage])}
            backLabel={t("Back")}
            backTestId="channels-subpage-back"
            onBack={() => setSubpage(null)}
          />
          {subpage === "routines" ? (
            <RoutinesView embedded />
          ) : (
            <NotificationSettingsPanel embedded section={subpage} />
          )}
        </>
      )}
    </div>
  );
}
