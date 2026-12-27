import { AlertBanner } from "../ui/alert-banner";
import { Textarea } from "../ui/textarea";
import { Bell, RefreshCw, Send, Trash2, Webhook } from "lucide-react";
import { DEFAULT_OWNER_TIMEZONE, type NotificationSettingsResponse } from "@muse/shared";
import { useNotifications } from "../../hooks/use-notifications";
import { useHeartbeatSettings } from "../../hooks/use-heartbeat-settings";
import { useOwnerSettings } from "../../hooks/use-owner-settings";
import { AntiNoiseSettingsCard } from "../settings/anti-noise-settings-card";
import { HeartbeatSettingsCard } from "../settings/heartbeat-settings-card";
import { translateError, useI18n } from "../../lib/i18n";
import { cn } from "../../lib/utils";
import { Button } from "../ui/button";
import { Checkbox } from "../ui/checkbox";
import { Field, FieldLabel } from "../ui/form-field";
import { Input } from "../ui/input";
import { Spinner } from "../ui/spinner";

const EVENT_LABELS: Array<{
  key: keyof NotificationSettingsResponse["settings"]["events"];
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
      <section className="mt-10 rounded-2xl border border-[color-mix(in_srgb,var(--text-destructive)_25%,transparent)] bg-[color-mix(in_srgb,var(--text-destructive)_10%,transparent)] px-4 py-3 text-xs text-text-destructive">
        {notice?.text ?? t("Unable to load notification settings.")}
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
        <div className="rounded-2xl border border-fill-divider bg-fill-primary p-4 backdrop-blur">
          <h3 className="text-[13.5px] font-semibold text-text-primary">
            {t("Browser Web Push (PWA)")}
          </h3>
          <p className="mt-1 text-[11.5px] leading-5 text-text-secondary">
            {t(
              "VAPID keys are generated and persisted automatically. Subscribe this browser to receive desktop and installed PWA notifications even when Muse is closed.",
            )}
          </p>
          <div className="mt-3 flex flex-wrap items-center gap-2">
            <span
              data-testid="web-push-status"
              data-subscribed={pushEnabledHere ? "true" : "false"}
              className={cn(
                "inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-[11px] font-medium",
                pushEnabledHere
                  ? "border-transparent bg-status-success-tint text-text-success"
                  : "border-fill-divider bg-fill-secondary text-text-secondary",
              )}
            >
              <span
                className={cn(
                  "size-1.5 rounded-full",
                  pushEnabledHere ? "bg-text-success" : "bg-text-tertiary",
                )}
              />
              {t(pushEnabledHere ? "Subscribed" : "Not subscribed")}
            </span>
            {!pushSupported ? (
              <span className="text-[10.5px] text-text-warning">
                {t("Web Push unavailable in this browser context")}
              </span>
            ) : null}
          </div>
          <div className="mt-3 flex flex-wrap gap-2">
            <Button
              type="button"
              size="sm"
              data-testid="web-push-toggle"
              disabled={busy !== null}
              onClick={() => void (pushEnabledHere ? disablePush() : enablePush())}
              className="h-8 rounded-lg"
            >
              {busy === "push" ? (
                <Spinner size="sm" />
              ) : (
                <Bell className="size-3.5" />
              )}
              {t(pushEnabledHere ? "Disable Web Push" : "Enable Web Push")}
            </Button>
            <Button
              type="button"
              size="sm"
              variant="outline"
              data-testid="web-push-test"
              disabled={busy !== null}
              onClick={() => void sendTestPush()}
              className="h-8 rounded-lg"
            >
              {busy === "test-push" ? (
                <Spinner size="sm" />
              ) : (
                <Send className="size-3.5" />
              )}
              {t("Send test push")}
            </Button>
          </div>
          <p className="mt-3 break-all font-mono text-[10px] text-text-tertiary">
            {t("VAPID public key")}: {settings.vapidPublicKey.slice(0, 24)}…
          </p>
        </div>

        <div className="rounded-2xl border border-fill-divider bg-fill-primary p-4 backdrop-blur">
          <h3 className="text-[13.5px] font-semibold text-text-primary">
            {t("Delivery preferences")}
          </h3>
          <p className="mt-1 text-[11.5px] leading-5 text-text-secondary">
            {t(
              "Choose which channels and Run events trigger proactive notifications. Delivery failures are logged and never block a Run.",
            )}
          </p>
          <div className="mt-3 flex flex-wrap gap-2">
            {(
              [
                ["enabled", "Master switch"],
                ["webPushEnabled", "Web Push"],
                ["webhookEnabled", "Webhooks"],
              ] as const
            ).map(([key, label]) => (
              <button
                key={key}
                type="button"
                data-testid={`notification-toggle-${key}`}
                data-enabled={currentSettings[key] ? "true" : "false"}
                disabled={busy !== null}
                onClick={() =>
                  void updateSettings(
                    { [key]: !currentSettings[key] },
                    t(currentSettings[key] ? "{label} disabled." : "{label} enabled.", {
                      label: t(label),
                    }),
                  )
                }
                className={cn(
                  "inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-[11px] font-medium transition",
                  currentSettings[key]
                    ? "border-transparent bg-status-success-tint text-text-success"
                    : "border-fill-divider bg-fill-secondary text-text-secondary",
                )}
              >
                <span
                  className={cn(
                    "size-1.5 rounded-full",
                    currentSettings[key] ? "bg-text-success" : "bg-text-tertiary",
                  )}
                />
                {t(label)}
              </button>
            ))}
          </div>
          <div className="mt-3 grid gap-1.5 sm:grid-cols-2">
            {EVENT_LABELS.map((event) => (
              <Field
                key={event.key}
                orientation="horizontal"
                className="items-start rounded-xl border border-fill-divider bg-fill-primary px-2.5 py-2 text-[11.5px]"
              >
                <Checkbox
                  id={`notification-event-${event.key}`}
                  testId={`notification-event-${event.key}`}
                  checked={currentSettings.events[event.key]}
                  disabled={busy !== null}
                  onCheckedChange={() =>
                    void updateSettings(
                      { events: { [event.key]: !currentSettings.events[event.key] } },
                      t(
                        currentSettings.events[event.key]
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
                  <span className="block font-medium text-text-secondary">{t(event.label)}</span>
                  <span className="block text-[10.5px] leading-4 text-text-tertiary">
                    {t(event.description)}
                  </span>
                </FieldLabel>
              </Field>
            ))}
          </div>
        </div>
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

      <div className="mt-4 rounded-2xl border border-fill-divider bg-fill-primary p-4 backdrop-blur">
        <div className="flex items-center gap-2">
          <Webhook className="size-4 text-text-tertiary" />
          <h3 className="text-[13.5px] font-semibold text-text-primary">{t("Generic webhooks")}</h3>
          <span className="ml-auto text-[10.5px] text-text-tertiary">
            {t("Bark · ntfy · Pushover · custom")}
          </span>
        </div>
        <p className="mt-1 text-[11.5px] leading-5 text-text-secondary">
          {t("Every notification is POSTed as JSON with")} <code className="font-mono">title</code>,{" "}
          <code className="font-mono">body</code>, <code className="font-mono">deepLink</code>,{" "}
          {t("and compatibility aliases")} (<code className="font-mono">message</code>,{" "}
          <code className="font-mono">url</code>, <code className="font-mono">click</code>).{" "}
          {t("Optionally customize the body template and encrypt auth headers in the Vault.")}
        </p>

        <form
          data-testid="webhook-form"
          onSubmit={(event) => void handleCreateWebhook(event)}
          className="mt-3 grid gap-2 sm:grid-cols-2"
        >
          <Input
            data-testid="webhook-name-input"
            aria-label={t("Webhook name")}
            value={name}
            onChange={(event) => setName(event.target.value)}
            placeholder={t("Name (e.g. Bark phone)")}
            className="h-9 rounded-xl text-[12.5px]"
          />
          <Input
            data-testid="webhook-url-input"
            aria-label={t("Webhook URL")}
            value={url}
            onChange={(event) => setUrl(event.target.value)}
            placeholder="https://api.day.app/your-key"
            className="h-9 rounded-xl font-mono text-[12px]"
          />
          <Textarea
            data-testid="webhook-template-input"
            aria-label={t("Webhook body template")}
            value={template}
            onChange={(event) => setTemplate(event.target.value)}
            placeholder={`${t("Optional template")}: {"title":"{{title}}","body":"{{body}}","url":"{{deepLink}}"}`}
            rows={2}
            className="sm:col-span-2 rounded-xl border border-fill-divider bg-fill-primary px-3 py-2 font-mono text-[11.5px] text-text-primary shadow-sm outline-none focus:border-accent focus:ring-2 focus:ring-accent/25"
          />
          <Textarea
            data-testid="webhook-headers-input"
            aria-label={t("Webhook auth headers")}
            value={headersText}
            onChange={(event) => setHeadersText(event.target.value)}
            placeholder={"Authorization: Bearer secret-token\nX-Custom: value"}
            rows={2}
            className="sm:col-span-2 rounded-xl border border-fill-divider bg-fill-primary px-3 py-2 font-mono text-[11.5px] text-text-primary shadow-sm outline-none focus:border-accent focus:ring-2 focus:ring-accent/25"
          />
          <div className="flex items-center gap-2 sm:col-span-2">
            <span className="text-[10.5px] text-text-tertiary">
              {t("Auth headers are encrypted in the Vault and never returned to the browser.")}
            </span>
            <Button
              type="submit"
              size="sm"
              data-testid="webhook-submit"
              disabled={busy !== null}
              className="ml-auto h-8 rounded-lg"
            >
              {busy === "create-webhook" ? (
                <Spinner size="sm" />
              ) : (
                <Webhook className="size-3.5" />
              )}
              {t("Add webhook")}
            </Button>
          </div>
        </form>

        {webhooks.length > 0 ? (
          <ul className="mt-4 flex flex-col gap-2" data-testid="webhook-list">
            {webhooks.map((webhook) => (
              <li
                key={webhook.id}
                data-testid="webhook-card"
                data-webhook-id={webhook.id}
                data-enabled={webhook.enabled ? "true" : "false"}
                className="rounded-xl border border-fill-divider bg-fill-primary p-3"
              >
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-[12.5px] font-semibold text-text-primary">
                    {webhook.name}
                  </span>
                  <span
                    className={cn(
                      "rounded-full border px-2 py-0.5 text-[10px] font-medium",
                      webhook.enabled
                        ? "border-transparent bg-status-success-tint text-text-success"
                        : "border-fill-divider bg-fill-secondary text-text-secondary",
                    )}
                  >
                    {t(webhook.enabled ? "Enabled" : "Paused")}
                  </span>
                  {webhook.headerNames.length > 0 ? (
                    <span className="text-[10.5px] text-text-tertiary">
                      {t("Vault headers:")} {webhook.headerNames.join(", ")}
                    </span>
                  ) : null}
                  <div className="ml-auto flex items-center gap-1.5">
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      data-testid="webhook-test"
                      disabled={busy !== null}
                      onClick={() => void handleTestWebhook(webhook)}
                      className="h-7 rounded-lg px-2"
                    >
                      {busy === `test-${webhook.id}` ? (
                        <Spinner size="xs" />
                      ) : (
                        <Send className="size-3" />
                      )}
                      {t("Test")}
                    </Button>
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      data-testid="webhook-toggle"
                      disabled={busy !== null}
                      onClick={() => void handleToggleWebhook(webhook)}
                      className="h-7 rounded-lg px-2"
                    >
                      <RefreshCw className="size-3" />
                      {t(webhook.enabled ? "Pause" : "Enable")}
                    </Button>
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      data-testid="webhook-delete"
                      disabled={busy !== null}
                      onClick={() => void handleDeleteWebhook(webhook)}
                      className="h-7 rounded-lg px-2 text-text-secondary hover:text-text-destructive"
                    >
                      <Trash2 className="size-3" />
                    </Button>
                  </div>
                </div>
                <p className="mt-1 break-all font-mono text-[11px] text-text-secondary">
                  {webhook.url}
                </p>
                {webhook.template ? (
                  <p className="mt-1 break-all rounded-md bg-fill-secondary px-2 py-1 font-mono text-[10.5px] text-text-secondary">
                    {webhook.template}
                  </p>
                ) : null}
              </li>
            ))}
          </ul>
        ) : null}
      </div>

      <div className="mt-4 rounded-2xl border border-fill-divider bg-fill-primary p-4 backdrop-blur">
        <div className="flex items-center gap-2">
          <h3 className="text-[13.5px] font-semibold text-text-primary">
            {t("Recent notification deliveries")}
          </h3>
          <Button
            type="button"
            variant="ghost"
            size="sm"
            data-testid="notification-logs-refresh"
            onClick={() => void refreshLogs()}
            className="ml-auto h-7 rounded-lg px-2"
          >
            <RefreshCw className="size-3" />
            {t("Refresh")}
          </Button>
        </div>
        {logs.length === 0 ? (
          <p className="mt-2 text-[11.5px] text-text-tertiary">
            {t("No notifications dispatched yet.")}
          </p>
        ) : (
          <ul className="mt-2 flex flex-col gap-1.5" data-testid="notification-log-list">
            {logs.map((log) => (
              <li
                key={log.id}
                data-testid="notification-log"
                data-status={log.status}
                data-channel={log.channel}
                className="flex flex-wrap items-center gap-2 rounded-lg border border-fill-divider bg-fill-primary px-2.5 py-1.5 text-[11px]"
              >
                <span
                  className={cn(
                    "rounded-full px-1.5 py-0.5 text-[10px] font-medium",
                    log.status === "sent"
                      ? "bg-status-success-tint text-text-success"
                      : log.status === "failed"
                        ? "bg-[color-mix(in_srgb,var(--text-destructive)_10%,transparent)] text-text-destructive"
                        : "bg-fill-secondary text-text-secondary",
                  )}
                >
                  {t(log.status)}
                </span>
                <span className="font-mono text-[10.5px] text-text-secondary">{log.channel}</span>
                <span className="font-medium text-text-secondary">{t(log.event)}</span>
                <span className="text-text-tertiary">{log.createdAt.slice(11, 19)}</span>
                {log.error ? (
                  <span className="w-full break-words text-text-destructive">
                    {translateError(log.error)}
                  </span>
                ) : null}
              </li>
            ))}
          </ul>
        )}
      </div>
    </section>
  );
}
