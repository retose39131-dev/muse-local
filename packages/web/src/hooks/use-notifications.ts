import { useCallback, useEffect, useState, type FormEvent } from "react";
import type {
  NotificationLogDto,
  NotificationSettingsResponse,
  WebhookDto,
} from "@muse/shared";
import { api } from "../lib/api";
import { errorMessage } from "../lib/errors";
import { translateError, useI18n } from "../lib/i18n";

function urlBase64ToUint8Array(value: string): Uint8Array<ArrayBuffer> {
  const padding = "=".repeat((4 - (value.length % 4)) % 4);
  const base64 = (value + padding).replace(/-/g, "+").replace(/_/g, "/");
  const raw = window.atob(base64);
  const output = new Uint8Array(new ArrayBuffer(raw.length));
  for (let index = 0; index < raw.length; index += 1) {
    output[index] = raw.charCodeAt(index);
  }
  return output;
}

function arrayBufferToBase64Url(buffer: ArrayBuffer): string {
  const bytes = new Uint8Array(buffer);
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return window
    .btoa(binary)
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=+$/, "");
}

function parseHeadersInput(raw: string): Record<string, string> {
  const trimmed = raw.trim();
  if (!trimmed) return {};
  if (trimmed.startsWith("{")) {
    const parsed: unknown = JSON.parse(trimmed);
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
      throw new Error(translateError("Headers JSON must be an object"));
    }
    const result: Record<string, string> = {};
    for (const [key, value] of Object.entries(parsed)) {
      if (typeof value !== "string") {
        throw new Error(
          translateError("Header {key} must be a string", { key }),
        );
      }
      result[key] = value;
    }
    return result;
  }
  const result: Record<string, string> = {};
  for (const line of trimmed.split("\n")) {
    const separator = line.indexOf(":");
    if (separator === -1) continue;
    const key = line.slice(0, separator).trim();
    const value = line.slice(separator + 1).trim();
    if (key) result[key] = value;
  }
  return result;
}

function browserPushSupported(): boolean {
  return (
    typeof window !== "undefined" &&
    "serviceWorker" in navigator &&
    "PushManager" in window &&
    "Notification" in window
  );
}

export function useNotifications() {
  const { t } = useI18n();
  const [settings, setSettings] = useState<NotificationSettingsResponse | null>(
    null,
  );
  const [webhooks, setWebhooks] = useState<WebhookDto[]>([]);
  const [logs, setLogs] = useState<NotificationLogDto[]>([]);
  const [currentEndpoint, setCurrentEndpoint] = useState<string | null>(null);
  const [pushSupported, setPushSupported] = useState(true);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState<string | null>(null);
  const [notice, setNotice] = useState<{
    kind: "ok" | "error";
    text: string;
  } | null>(null);
  const [antiNoiseNotice, setAntiNoiseNotice] = useState<{
    kind: "ok" | "error";
    text: string;
  } | null>(null);

  const [name, setName] = useState("");
  const [url, setUrl] = useState("");
  const [template, setTemplate] = useState("");
  const [headersText, setHeadersText] = useState("");
  const [antiNoiseDraft, setAntiNoiseDraft] = useState({
    quietHoursEnabled: false,
    quietStart: "23:00",
    quietEnd: "08:00",
    dedupWindowMinutes: "5",
  });

  const load = useCallback(async () => {
    try {
      const [nextSettings, nextWebhooks, nextLogs] = await Promise.all([
        api.notificationSettings(),
        api.webhooks(),
        api.notificationLogs({ limit: 20 }),
      ]);
      setSettings(nextSettings);
      setAntiNoiseDraft((current) => ({
        quietHoursEnabled:
          nextSettings.settings.quietHoursEnabled ??
          current.quietHoursEnabled,
        quietStart: nextSettings.settings.quietStart ?? current.quietStart,
        quietEnd: nextSettings.settings.quietEnd ?? current.quietEnd,
        dedupWindowMinutes: String(
          nextSettings.settings.dedupWindowMinutes ??
            current.dedupWindowMinutes,
        ),
      }));
      setWebhooks(nextWebhooks.webhooks);
      setLogs(nextLogs.logs);
      const supported = browserPushSupported();
      setPushSupported(supported);
      if (supported) {
        try {
          const registration = await navigator.serviceWorker.getRegistration();
          const subscription =
            await registration?.pushManager.getSubscription();
          setCurrentEndpoint(subscription?.endpoint ?? null);
        } catch {
          setCurrentEndpoint(null);
        }
      }
    } catch (error) {
      setNotice({ kind: "error", text: errorMessage(error) });
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const refreshLogs = useCallback(async () => {
    try {
      const nextLogs = await api.notificationLogs({ limit: 20 });
      setLogs(nextLogs.logs);
    } catch {
      // Logs are best-effort.
    }
  }, []);

  const updateSettings = useCallback(
    async (
      patch: Parameters<typeof api.updateNotificationSettings>[0],
      successText: string,
    ) => {
      setBusy("settings");
      setNotice(null);
      try {
        const next = await api.updateNotificationSettings(patch);
        setSettings(next);
        setNotice({ kind: "ok", text: successText });
      } catch (error) {
        setNotice({ kind: "error", text: errorMessage(error) });
      } finally {
        setBusy(null);
      }
    },
    [],
  );

  const handleSaveAntiNoise = useCallback(
    async (event?: FormEvent<HTMLFormElement>) => {
      event?.preventDefault();
      if (busy) return;
      const quietStart = antiNoiseDraft.quietStart.trim();
      const quietEnd = antiNoiseDraft.quietEnd.trim();
      const clockPattern = /^([01]\d|2[0-3]):[0-5]\d$/;
      if (!clockPattern.test(quietStart) || !clockPattern.test(quietEnd)) {
        setAntiNoiseNotice({
          kind: "error",
          text: t("Quiet hours must use HH:MM between 00:00 and 23:59."),
        });
        return;
      }
      const dedupWindowMinutes = Number(antiNoiseDraft.dedupWindowMinutes);
      if (
        !Number.isInteger(dedupWindowMinutes) ||
        dedupWindowMinutes < 0 ||
        dedupWindowMinutes > 1440
      ) {
        setAntiNoiseNotice({
          kind: "error",
          text: t("Dedup window must be an integer between 0 and 1440 minutes."),
        });
        return;
      }
      setBusy("anti-noise");
      setAntiNoiseNotice(null);
      try {
        const next = await api.updateNotificationSettings({
          quietHoursEnabled: antiNoiseDraft.quietHoursEnabled,
          quietStart,
          quietEnd,
          dedupWindowMinutes,
        });
        setSettings(next);
        setAntiNoiseDraft({
          quietHoursEnabled: next.settings.quietHoursEnabled,
          quietStart: next.settings.quietStart,
          quietEnd: next.settings.quietEnd,
          dedupWindowMinutes: String(next.settings.dedupWindowMinutes),
        });
        setAntiNoiseNotice({ kind: "ok", text: t("Anti-noise settings saved.") });
      } catch (error) {
        setAntiNoiseNotice({ kind: "error", text: errorMessage(error) });
      } finally {
        setBusy(null);
      }
    },
    [antiNoiseDraft, busy, t],
  );

  const enablePush = useCallback(async () => {
    if (!browserPushSupported()) {
      setNotice({
        kind: "error",
        text: t(
          "This browser does not support Web Push. Use HTTPS and a modern browser.",
        ),
      });
      return;
    }
    setBusy("push");
    setNotice(null);
    try {
      const permission = await Notification.requestPermission();
      if (permission !== "granted") {
        throw new Error(t("Browser notification permission was not granted."));
      }
      const vapid = await api.vapidPublicKey();
      await navigator.serviceWorker.register("/sw.js");
      const registration = await navigator.serviceWorker.ready;
      let subscription = await registration.pushManager.getSubscription();
      if (!subscription) {
        subscription = await registration.pushManager.subscribe({
          userVisibleOnly: true,
          applicationServerKey: urlBase64ToUint8Array(vapid.vapidPublicKey),
        });
      }
      const serialized = subscription.toJSON();
      const p256dh =
        serialized.keys?.p256dh ??
        (subscription.getKey("p256dh")
          ? arrayBufferToBase64Url(subscription.getKey("p256dh")!)
          : "");
      const auth =
        serialized.keys?.auth ??
        (subscription.getKey("auth")
          ? arrayBufferToBase64Url(subscription.getKey("auth")!)
          : "");
      if (!p256dh || !auth) {
        throw new Error(t("Browser did not expose valid push subscription keys."));
      }
      await api.subscribePush({
        endpoint: subscription.endpoint,
        keys: { p256dh, auth },
        expirationTime: subscription.expirationTime ?? null,
        userAgent: navigator.userAgent,
      });
      setCurrentEndpoint(subscription.endpoint);
      setNotice({ kind: "ok", text: t("Web Push enabled for this browser.") });
    } catch (error) {
      setNotice({ kind: "error", text: errorMessage(error) });
    } finally {
      setBusy(null);
    }
  }, [t]);

  const disablePush = useCallback(async () => {
    setBusy("push");
    setNotice(null);
    try {
      let endpoint = currentEndpoint;
      if (browserPushSupported()) {
        const registration = await navigator.serviceWorker.getRegistration();
        const subscription = await registration?.pushManager.getSubscription();
        if (subscription) {
          endpoint = subscription.endpoint;
          await subscription.unsubscribe();
        }
      }
      if (endpoint) {
        await api.unsubscribePushByEndpoint(endpoint);
      }
      setCurrentEndpoint(null);
      setNotice({ kind: "ok", text: t("Web Push disabled for this browser.") });
    } catch (error) {
      setNotice({ kind: "error", text: errorMessage(error) });
    } finally {
      setBusy(null);
    }
  }, [currentEndpoint, t]);

  const sendTestPush = useCallback(async () => {
    setBusy("test-push");
    setNotice(null);
    try {
      const result = await api.testPush();
      await refreshLogs();
      if (result.deliveries.length === 0) {
        setNotice({
          kind: "error",
          text: t("No enabled browser subscription is registered yet."),
        });
        return;
      }
      if (result.failed > 0) {
        const firstError =
          result.deliveries.find((delivery) => !delivery.ok)?.error ??
          t("Push endpoint rejected the request");
        setNotice({
          kind: "error",
          text: t("Test push failed ({sent} sent, {failed} failed): {error}", {
            sent: result.sent,
            failed: result.failed,
            error: translateError(firstError),
          }),
        });
        return;
      }
      setNotice({
        kind: "ok",
        text: t("Test push sent to {count} subscriptions.", {
          count: result.sent,
        }),
      });
    } catch (error) {
      setNotice({ kind: "error", text: errorMessage(error) });
    } finally {
      setBusy(null);
    }
  }, [refreshLogs, t]);

  const handleCreateWebhook = useCallback(
    async (event: FormEvent<HTMLFormElement>) => {
      event.preventDefault();
      if (!name.trim() || !url.trim()) {
        setNotice({
          kind: "error",
          text: t("Webhook name and URL are required."),
        });
        return;
      }
      let headers: Record<string, string>;
      try {
        headers = parseHeadersInput(headersText);
      } catch (error) {
        setNotice({ kind: "error", text: errorMessage(error) });
        return;
      }
      setBusy("create-webhook");
      setNotice(null);
      try {
        await api.createWebhook({
          name: name.trim(),
          url: url.trim(),
          template: template.trim() ? template : null,
          headers,
        });
        setName("");
        setUrl("");
        setTemplate("");
        setHeadersText("");
        await load();
        setNotice({
          kind: "ok",
          text: t("Webhook created. Auth headers are encrypted in the Vault."),
        });
      } catch (error) {
        setNotice({ kind: "error", text: errorMessage(error) });
      } finally {
        setBusy(null);
      }
    },
    [headersText, load, name, t, template, url],
  );

  const handleToggleWebhook = useCallback(
    async (webhook: WebhookDto) => {
      setBusy(`toggle-${webhook.id}`);
      setNotice(null);
      try {
        await api.updateWebhook(webhook.id, { enabled: !webhook.enabled });
        await load();
      } catch (error) {
        setNotice({ kind: "error", text: errorMessage(error) });
      } finally {
        setBusy(null);
      }
    },
    [load],
  );

  const handleTestWebhook = useCallback(
    async (webhook: WebhookDto) => {
      setBusy(`test-${webhook.id}`);
      setNotice(null);
      try {
        const result = await api.testWebhook(webhook.id);
        await refreshLogs();
        if (!result.ok) {
          setNotice({
            kind: "error",
            text: t("Test webhook failed: {error}", {
              error: result.error
                ? translateError(result.error)
                : t("unknown error"),
            }),
          });
          return;
        }
        setNotice({
          kind: "ok",
          text: t("Test notification delivered to {name} (HTTP {status}).", {
            name: webhook.name,
            status: result.statusCode ?? 200,
          }),
        });
      } catch (error) {
        setNotice({ kind: "error", text: errorMessage(error) });
      } finally {
        setBusy(null);
      }
    },
    [refreshLogs, t],
  );

  const handleDeleteWebhook = useCallback(
    async (webhook: WebhookDto) => {
      setBusy(`delete-${webhook.id}`);
      setNotice(null);
      try {
        await api.deleteWebhook(webhook.id);
        await load();
        setNotice({
          kind: "ok",
          text: t("Webhook {name} removed.", { name: webhook.name }),
        });
      } catch (error) {
        setNotice({ kind: "error", text: errorMessage(error) });
      } finally {
        setBusy(null);
      }
    },
    [load, t],
  );

  return {
    settings,
    webhooks,
    logs,
    currentEndpoint,
    pushSupported,
    loading,
    busy,
    notice,
    antiNoiseNotice,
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
    load,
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
  };
}
