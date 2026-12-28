import { Bell } from "lucide-react";
import { DEFAULT_OWNER_TIMEZONE } from "@muse/shared";
import { useHeartbeatSettings } from "../../hooks/use-heartbeat-settings";
import { useNotifications } from "../../hooks/use-notifications";
import { useOwnerSettings } from "../../hooks/use-owner-settings";
import { useI18n } from "../../lib/i18n";
import { DeliveryPreferencesCard } from "../notifications/delivery-preferences-card";
import { NotificationLogsCard } from "../notifications/notification-logs-card";
import { WebPushCard } from "../notifications/web-push-card";
import { WebhookSectionCard } from "../notifications/webhook-section-card";
import { AntiNoiseSettingsCard } from "../settings/anti-noise-settings-card";
import { HeartbeatSettingsCard } from "../settings/heartbeat-settings-card";
import { AlertBanner } from "../ui/alert-banner";

export function NotificationSettingsPanel() {
  const { t } = useI18n();
  const heartbeat = useHeartbeatSettings();
  const owner = useOwnerSettings();
  const ownerTimezone = owner.settings?.timezone ?? DEFAULT_OWNER_TIMEZONE;
  const {
    settings,
    webhooks,
    logs,
    currentEndpoint,
    pushSupported,
    loading,
    busy,
    notice,
    name,
    setName,
    url,
    setUrl,
    template,
    setTemplate,
    headersText,
    setHeadersText,
    antiNoiseDraft,
    setAntiNoiseDraft,
    antiNoiseNotice,
    refreshLogs,
    updateSettings,
    handleSaveAntiNoise,
    enablePush,
    disablePush,
    sendTestPush,
    handleCreateWebhook,
    handleToggleWebhook,
    handleTestWebhook,
    handleDeleteWebhook,
  } = useNotifications();

  if (loading) {
    return (
      <section className="mt-10 text-xs text-text-tertiary">
        {t("Loading notification settings…")}
      </section>
    );
  }

  if (!settings) {
    return (
      <section className="mt-10">
        <AlertBanner tone="error">
          {notice?.text ? t(notice.text) : t("Unable to load notification settings.")}
        </AlertBanner>
      </section>
    );
  }

  const currentSettings = settings.settings;
  const pushEnabledHere = currentEndpoint !== null;

  return (
    <section
      aria-labelledby="notifications-heading"
      data-testid="notifications-panel"
      className="mt-10"
    >
      <div className="flex items-center gap-2">
        <Bell className="size-4 text-text-tertiary" />
        <h2
          id="notifications-heading"
          className="text-[13px] font-semibold uppercase tracking-[0.14em] text-text-secondary"
        >
          {t("Notifications & proactive alerts")}
        </h2>
      </div>

      {notice ? (
        <AlertBanner tone={notice.kind} testId="notifications-notice">
          {t(notice.text)}
        </AlertBanner>
      ) : null}

      <div className="mt-3 grid gap-3 sm:grid-cols-2">
        <WebPushCard
          vapidPublicKey={settings.vapidPublicKey}
          subscribed={pushEnabledHere}
          pushSupported={pushSupported}
          busy={busy}
          onToggleSubscription={() =>
            void (pushEnabledHere ? disablePush() : enablePush())
          }
          onSendTest={() => void sendTestPush()}
        />
        <DeliveryPreferencesCard
          settings={currentSettings}
          busy={busy}
          onUpdate={(patch, successText) =>
            void updateSettings(patch, successText)
          }
        />
      </div>

      <div className="mt-4 grid gap-4">
        <AntiNoiseSettingsCard
          draft={antiNoiseDraft}
          timezone={ownerTimezone}
          saving={busy === "anti-noise"}
          notice={antiNoiseNotice}
          onDraftChange={setAntiNoiseDraft}
          onSubmit={() => void handleSaveAntiNoise()}
        />
        <HeartbeatSettingsCard
          settings={heartbeat.settings}
          enabledDraft={heartbeat.enabledDraft}
          intervalDraft={heartbeat.intervalDraft}
          timezone={ownerTimezone}
          loading={heartbeat.loading}
          saving={heartbeat.saving}
          notice={heartbeat.notice}
          onEnabledChange={heartbeat.setEnabledDraft}
          onIntervalChange={heartbeat.setIntervalDraft}
          onSubmit={() => void heartbeat.handleSave()}
        />
      </div>

      <WebhookSectionCard
        webhooks={webhooks}
        busy={busy}
        name={name}
        url={url}
        template={template}
        headersText={headersText}
        onNameChange={setName}
        onUrlChange={setUrl}
        onTemplateChange={setTemplate}
        onHeadersTextChange={setHeadersText}
        onCreate={handleCreateWebhook}
        onToggle={handleToggleWebhook}
        onTest={handleTestWebhook}
        onDelete={handleDeleteWebhook}
      />

      <NotificationLogsCard logs={logs} onRefresh={() => void refreshLogs()} />
    </section>
  );
}
