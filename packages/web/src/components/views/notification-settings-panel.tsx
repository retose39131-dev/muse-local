import { Bell } from "lucide-react";
import { useNotifications } from "../../hooks/use-notifications";
import { useI18n } from "../../lib/i18n";
import { cn } from "../../lib/utils";
import { DeliveryPreferencesCard } from "../notifications/delivery-preferences-card";
import {
  AntiNoiseSectionView,
  HeartbeatSectionView,
} from "../notifications/heartbeat-section-view";
import { NotificationLogsCard } from "../notifications/notification-logs-card";
import { WebPushCard } from "../notifications/web-push-card";
import { WebhookSectionCard } from "../notifications/webhook-section-card";
import { AlertBanner } from "../ui/alert-banner";
import { Skeleton } from "../ui/skeleton";

export type NotificationSettingsSection =
  | "all" | "web-push" | "webhooks" | "delivery" | "anti-noise" | "heartbeat" | "logs";

function NotificationSettingsContent({
  embedded,
  section,
}: {
  embedded: boolean;
  section: Exclude<NotificationSettingsSection, "heartbeat">;
}) {
  const { t } = useI18n();
  const {
    settings, webhooks, logs, currentEndpoint, pushSupported, loading, busy,
    notice, antiNoiseDraft, setAntiNoiseDraft, antiNoiseNotice, refreshLogs,
    updateSettings, handleSaveAntiNoise, enablePush, disablePush,
    sendTestPush, webhookForm, webhookActions,
  } = useNotifications();
  const show = (target: Exclude<NotificationSettingsSection, "all">) =>
    section === "all" || section === target;

  if (loading) {
    return (
      <section
        data-testid="notifications-loading"
        role="status"
        aria-busy="true"
        aria-label={t("Loading notification settings…")}
        className={cn("flex flex-col gap-3", !embedded && "mt-10")}
      >
        <Skeleton className="h-4 w-44" />
        <Skeleton className="h-32 rounded-16" />
        <Skeleton className="h-36 rounded-16" />
        <Skeleton className="h-28 rounded-16" />
      </section>
    );
  }

  if (!settings) {
    return (
      <section className={cn(!embedded && "mt-10")}>
        <AlertBanner tone="error" testId="notifications-notice">{notice?.text ?? t("Unable to load notification settings.")}</AlertBanner>
      </section>
    );
  }

  const pushEnabledHere = currentEndpoint !== null;

  return (
    <section
      aria-labelledby={embedded ? undefined : "notifications-heading"}
      data-testid="notifications-panel"
      className={cn("flex flex-col gap-4", !embedded && "mt-10")}
    >
      {!embedded ? (
        <div className="flex items-center gap-2">
          <Bell aria-hidden="true" className="size-4 text-text-tertiary" />
          <h2 id="notifications-heading" className="text-subheadline-emphasized text-text-secondary">
            {t("Notifications & proactive alerts")}
          </h2>
        </div>
      ) : null}

      {notice ? <AlertBanner tone={notice.kind} testId="notifications-notice">{notice.text}</AlertBanner> : null}

      {show("web-push") ? (
        <WebPushCard
          vapidPublicKey={settings.vapidPublicKey}
          subscribed={pushEnabledHere}
          pushSupported={pushSupported}
          busy={busy}
          onToggleSubscription={() => void (pushEnabledHere ? disablePush() : enablePush())}
          onSendTest={() => void sendTestPush()}
        />
      ) : null}
      {show("delivery") ? (
        <DeliveryPreferencesCard
          settings={settings.settings}
          busy={busy}
          hideDescription={embedded}
          onUpdate={(patch, successText) => void updateSettings(patch, successText)}
        />
      ) : null}
      {show("anti-noise") ? (
        <AntiNoiseSectionView
          draft={antiNoiseDraft}
          saving={busy === "anti-noise"}
          notice={antiNoiseNotice}
          onDraftChange={setAntiNoiseDraft}
          onSubmit={() => void handleSaveAntiNoise()}
        />
      ) : null}
      {section === "all" ? <HeartbeatSectionView embedded /> : null}
      {show("webhooks") ? <WebhookSectionCard webhooks={webhooks} busy={busy} form={webhookForm} actions={webhookActions} /> : null}
      {show("logs") ? <NotificationLogsCard logs={logs} onRefresh={() => void refreshLogs()} /> : null}
    </section>
  );
}

export function NotificationSettingsPanel({
  embedded = false,
  section = "all",
}: {
  embedded?: boolean;
  section?: NotificationSettingsSection;
} = {}) {
  if (section === "heartbeat") return <HeartbeatSectionView embedded={embedded} standalone />;
  return <NotificationSettingsContent embedded={embedded} section={section} />;
}
