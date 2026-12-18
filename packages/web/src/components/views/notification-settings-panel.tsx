import { AlertBanner } from "../ui/alert-banner";
import { Textarea } from "../ui/textarea";
import {
  Bell,
  RefreshCw,
  Send,
  Trash2,
  Webhook,
} from "lucide-react";
import type { NotificationSettingsResponse } from "@muse/shared";
import { useNotifications } from "../../hooks/use-notifications";
import { translateError, useI18n } from "../../lib/i18n";
import { cn } from "../../lib/utils";
import { Button } from "../ui/button";
import { Input } from "../ui/input";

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
    refreshLogs,
    updateSettings,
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
      <section className="mt-10 text-xs text-zinc-400">
        {t("Loading notification settings…")}
      </section>
    );
  }

  if (!settings) {
    return (
      <section className="mt-10 rounded-2xl border border-red-200 bg-red-50 px-4 py-3 text-xs text-red-700 dark:border-red-500/20 dark:bg-red-500/10 dark:text-red-300">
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
        <Bell className="size-4 text-zinc-400" />
        <h2
          id="notifications-heading"
          className="text-[13px] font-semibold uppercase tracking-[0.14em] text-zinc-500 dark:text-zinc-400"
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
        <div className="rounded-2xl border border-zinc-200/80 bg-white/75 p-4 backdrop-blur dark:border-white/[0.08] dark:bg-white/[0.03]">
          <h3 className="text-[13.5px] font-semibold text-zinc-900 dark:text-zinc-100">
            {t("Browser Web Push (PWA)")}
          </h3>
          <p className="mt-1 text-[11.5px] leading-5 text-zinc-500 dark:text-zinc-400">
            {t("VAPID keys are generated and persisted automatically. Subscribe this browser to receive desktop and installed PWA notifications even when Muse is closed.")}
          </p>
          <div className="mt-3 flex flex-wrap items-center gap-2">
            <span
              data-testid="web-push-status"
              data-subscribed={pushEnabledHere ? "true" : "false"}
              className={cn(
                "inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-[11px] font-medium",
                pushEnabledHere
                  ? "border-emerald-200/70 bg-emerald-50/80 text-emerald-700 dark:border-emerald-500/20 dark:bg-emerald-500/10 dark:text-emerald-300"
                  : "border-zinc-200/80 bg-zinc-100/70 text-zinc-500 dark:border-white/10 dark:bg-white/[0.04] dark:text-zinc-400",
              )}
            >
              <span
                className={cn(
                  "size-1.5 rounded-full",
                  pushEnabledHere ? "bg-emerald-500" : "bg-zinc-400",
                )}
              />
              {t(pushEnabledHere ? "Subscribed" : "Not subscribed")}
            </span>
            {!pushSupported ? (
              <span className="text-[10.5px] text-amber-600 dark:text-amber-400">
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
                <span className="size-3.5 animate-spin rounded-full border-2 border-current border-t-transparent" />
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
                <span className="size-3.5 animate-spin rounded-full border-2 border-current border-t-transparent" />
              ) : (
                <Send className="size-3.5" />
              )}
              {t("Send test push")}
            </Button>
          </div>
          <p className="mt-3 break-all font-mono text-[10px] text-zinc-400 dark:text-zinc-500">
            {t("VAPID public key")}: {settings.vapidPublicKey.slice(0, 24)}…
          </p>
        </div>

        <div className="rounded-2xl border border-zinc-200/80 bg-white/75 p-4 backdrop-blur dark:border-white/[0.08] dark:bg-white/[0.03]">
          <h3 className="text-[13.5px] font-semibold text-zinc-900 dark:text-zinc-100">
            {t("Delivery preferences")}
          </h3>
          <p className="mt-1 text-[11.5px] leading-5 text-zinc-500 dark:text-zinc-400">
            {t("Choose which channels and Run events trigger proactive notifications. Delivery failures are logged and never block a Run.")}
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
                    t(
                      currentSettings[key]
                        ? "{label} disabled."
                        : "{label} enabled.",
                      { label: t(label) },
                    ),
                  )
                }
                className={cn(
                  "inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-[11px] font-medium transition",
                  currentSettings[key]
                    ? "border-emerald-200/70 bg-emerald-50/80 text-emerald-700 dark:border-emerald-500/20 dark:bg-emerald-500/10 dark:text-emerald-300"
                    : "border-zinc-200/80 bg-zinc-100/70 text-zinc-500 dark:border-white/10 dark:bg-white/[0.04] dark:text-zinc-400",
                )}
              >
                <span
                  className={cn(
                    "size-1.5 rounded-full",
                    currentSettings[key] ? "bg-emerald-500" : "bg-zinc-400",
                  )}
                />
                {t(label)}
              </button>
            ))}
          </div>
          <div className="mt-3 grid gap-1.5 sm:grid-cols-2">
            {EVENT_LABELS.map((event) => (
              <label
                key={event.key}
                className="flex cursor-pointer items-start gap-2 rounded-xl border border-zinc-200/70 bg-white/60 px-2.5 py-2 text-[11.5px] dark:border-white/[0.08] dark:bg-white/[0.02]"
              >
                <input
                  type="checkbox"
                  data-testid={`notification-event-${event.key}`}
                  checked={currentSettings.events[event.key]}
                  disabled={busy !== null}
                  onChange={() =>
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
                  className="mt-0.5"
                />
                <span>
                  <span className="block font-medium text-zinc-700 dark:text-zinc-200">
                    {t(event.label)}
                  </span>
                  <span className="block text-[10.5px] leading-4 text-zinc-400 dark:text-zinc-500">
                    {t(event.description)}
                  </span>
                </span>
              </label>
            ))}
          </div>
        </div>
      </div>

      <div className="mt-4 rounded-2xl border border-zinc-200/80 bg-white/75 p-4 backdrop-blur dark:border-white/[0.08] dark:bg-white/[0.03]">
        <div className="flex items-center gap-2">
          <Webhook className="size-4 text-zinc-400" />
          <h3 className="text-[13.5px] font-semibold text-zinc-900 dark:text-zinc-100">
            {t("Generic webhooks")}
          </h3>
          <span className="ml-auto text-[10.5px] text-zinc-400 dark:text-zinc-500">
            {t("Bark · ntfy · Pushover · custom")}
          </span>
        </div>
        <p className="mt-1 text-[11.5px] leading-5 text-zinc-500 dark:text-zinc-400">
          {t("Every notification is POSTed as JSON with")}{" "}
          <code className="font-mono">title</code>,{" "}
          <code className="font-mono">body</code>,{" "}
          <code className="font-mono">deepLink</code>, {t("and compatibility aliases")} (<code className="font-mono">message</code>,{" "}
          <code className="font-mono">url</code>,{" "}
          <code className="font-mono">click</code>). {t("Optionally customize the body template and encrypt auth headers in the Vault.")}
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
            className="sm:col-span-2 rounded-xl border border-zinc-200 bg-white px-3 py-2 font-mono text-[11.5px] text-zinc-900 shadow-sm outline-none focus:border-violet-400 focus:ring-4 focus:ring-violet-500/10 dark:border-white/10 dark:bg-zinc-900 dark:text-zinc-100"
          />
          <Textarea
            data-testid="webhook-headers-input"
            aria-label={t("Webhook auth headers")}
            value={headersText}
            onChange={(event) => setHeadersText(event.target.value)}
            placeholder={"Authorization: Bearer secret-token\nX-Custom: value"}
            rows={2}
            className="sm:col-span-2 rounded-xl border border-zinc-200 bg-white px-3 py-2 font-mono text-[11.5px] text-zinc-900 shadow-sm outline-none focus:border-violet-400 focus:ring-4 focus:ring-violet-500/10 dark:border-white/10 dark:bg-zinc-900 dark:text-zinc-100"
          />
          <div className="flex items-center gap-2 sm:col-span-2">
            <span className="text-[10.5px] text-zinc-400 dark:text-zinc-500">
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
                <span className="size-3.5 animate-spin rounded-full border-2 border-current border-t-transparent" />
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
                className="rounded-xl border border-zinc-200/80 bg-white/70 p-3 dark:border-white/[0.08] dark:bg-white/[0.02]"
              >
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-[12.5px] font-semibold text-zinc-800 dark:text-zinc-100">
                    {webhook.name}
                  </span>
                  <span
                    className={cn(
                      "rounded-full border px-2 py-0.5 text-[10px] font-medium",
                      webhook.enabled
                        ? "border-emerald-200/70 bg-emerald-50 text-emerald-700 dark:border-emerald-500/20 dark:bg-emerald-500/10 dark:text-emerald-300"
                        : "border-zinc-200 bg-zinc-100 text-zinc-500 dark:border-white/10 dark:bg-white/[0.04] dark:text-zinc-400",
                    )}
                  >
                    {t(webhook.enabled ? "Enabled" : "Paused")}
                  </span>
                  {webhook.headerNames.length > 0 ? (
                    <span className="text-[10.5px] text-zinc-400 dark:text-zinc-500">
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
                        <span className="size-3 animate-spin rounded-full border-2 border-current border-t-transparent" />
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
                      className="h-7 rounded-lg px-2 text-zinc-500 hover:text-red-600 dark:hover:text-red-400"
                    >
                      <Trash2 className="size-3" />
                    </Button>
                  </div>
                </div>
                <p className="mt-1 break-all font-mono text-[11px] text-zinc-500 dark:text-zinc-400">
                  {webhook.url}
                </p>
                {webhook.template ? (
                  <p className="mt-1 break-all rounded-md bg-zinc-100/70 px-2 py-1 font-mono text-[10.5px] text-zinc-500 dark:bg-white/[0.04] dark:text-zinc-400">
                    {webhook.template}
                  </p>
                ) : null}
              </li>
            ))}
          </ul>
        ) : null}
      </div>

      <div className="mt-4 rounded-2xl border border-zinc-200/80 bg-white/75 p-4 backdrop-blur dark:border-white/[0.08] dark:bg-white/[0.03]">
        <div className="flex items-center gap-2">
          <h3 className="text-[13.5px] font-semibold text-zinc-900 dark:text-zinc-100">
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
          <p className="mt-2 text-[11.5px] text-zinc-400 dark:text-zinc-500">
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
                className="flex flex-wrap items-center gap-2 rounded-lg border border-zinc-200/70 bg-white/60 px-2.5 py-1.5 text-[11px] dark:border-white/[0.06] dark:bg-white/[0.02]"
              >
                <span
                  className={cn(
                    "rounded-full px-1.5 py-0.5 text-[10px] font-medium",
                    log.status === "sent"
                      ? "bg-emerald-50 text-emerald-700 dark:bg-emerald-500/10 dark:text-emerald-300"
                      : log.status === "failed"
                        ? "bg-red-50 text-red-700 dark:bg-red-500/10 dark:text-red-300"
                        : "bg-zinc-100 text-zinc-500 dark:bg-white/[0.06] dark:text-zinc-400",
                  )}
                >
                  {t(log.status)}
                </span>
                <span className="font-mono text-[10.5px] text-zinc-500 dark:text-zinc-400">
                  {log.channel}
                </span>
                <span className="font-medium text-zinc-700 dark:text-zinc-200">
                  {t(log.event)}
                </span>
                <span className="text-zinc-400 dark:text-zinc-500">
                  {log.createdAt.slice(11, 19)}
                </span>
                {log.error ? (
                  <span className="w-full break-words text-red-600 dark:text-red-400">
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
