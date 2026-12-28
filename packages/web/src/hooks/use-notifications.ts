import { useCallback, useEffect, useRef, useState, type FormEvent } from "react";
import type { NotificationLogDto, NotificationSettingsResponse } from "@muse/shared";
import { api } from "../lib/api";
import { errorMessage } from "../lib/errors";
import { translateError, useI18n } from "../lib/i18n";
import {
  browserPushSupported,
  getCurrentPushEndpoint,
  subscribeBrowserPush,
  unsubscribeBrowserPush,
} from "../lib/web-push-client";
import { useNotificationWebhooks } from "./use-notification-webhooks";

type Notice = { kind: "ok" | "error"; text: string } | null;

export function useNotifications() {
  const { t } = useI18n();
  const [settings, setSettings] = useState<NotificationSettingsResponse | null>(null);
  const [logs, setLogs] = useState<NotificationLogDto[]>([]);
  const [currentEndpoint, setCurrentEndpoint] = useState<string | null>(null);
  const [pushSupported, setPushSupported] = useState(true);
  const [loading, setLoading] = useState(true);
  const mountedRef = useRef(true);
  const busyRef = useRef<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [notice, setNotice] = useState<Notice>(null);
  const [antiNoiseNotice, setAntiNoiseNotice] = useState<Notice>(null);
  const [antiNoiseDraft, setAntiNoiseDraft] = useState({
    quietHoursEnabled: false,
    quietStart: "23:00",
    quietEnd: "08:00",
    dedupWindowMinutes: "5",
  });

  const refreshLogs = useCallback(async () => {
    try {
      const next = (await api.notificationLogs({ limit: 20 })).logs;
      if (mountedRef.current) setLogs(next);
    } catch { /* best-effort */ }
  }, []);

  const webhookState = useNotificationWebhooks({
    busyRef,
    setBusy,
    setNotice,
    onLogsChanged: refreshLogs,
  });
  const { reloadWebhooks } = webhookState;

  const runBusy = useCallback(async (key: string, task: () => Promise<void>) => {
    if (busyRef.current) return;
    busyRef.current = key;
    setBusy(key);
    try {
      await task();
    } finally {
      busyRef.current = null;
      if (mountedRef.current) setBusy(null);
    }
  }, []);

  const load = useCallback(async () => {
    try {
      const [nextSettings, nextLogs] = await Promise.all([
        api.notificationSettings(),
        api.notificationLogs({ limit: 20 }),
        reloadWebhooks(),
      ]);
      if (!mountedRef.current) return;
      setSettings(nextSettings);
      setAntiNoiseDraft((current) => ({
        quietHoursEnabled: nextSettings.settings.quietHoursEnabled ?? current.quietHoursEnabled,
        quietStart: nextSettings.settings.quietStart ?? current.quietStart,
        quietEnd: nextSettings.settings.quietEnd ?? current.quietEnd,
        dedupWindowMinutes: String(nextSettings.settings.dedupWindowMinutes ?? current.dedupWindowMinutes),
      }));
      setLogs(nextLogs.logs);
      const supported = browserPushSupported();
      setPushSupported(supported);
      if (supported) {
        const endpoint = await getCurrentPushEndpoint();
        if (mountedRef.current) setCurrentEndpoint(endpoint);
      }
    } catch (error) {
      if (mountedRef.current) setNotice({ kind: "error", text: errorMessage(error) });
    } finally {
      if (mountedRef.current) setLoading(false);
    }
  }, [reloadWebhooks]);

  useEffect(() => {
    mountedRef.current = true;
    void load();
    return () => { mountedRef.current = false; };
  }, [load]);

  const updateSettings = useCallback(
    async (patch: Parameters<typeof api.updateNotificationSettings>[0], successText: string) =>
      runBusy("settings", async () => {
        setNotice(null);
        try {
          const next = await api.updateNotificationSettings(patch);
          if (!mountedRef.current) return;
          setSettings(next);
          setNotice({ kind: "ok", text: successText });
        } catch (error) {
          if (mountedRef.current) setNotice({ kind: "error", text: errorMessage(error) });
        }
      }),
    [runBusy],
  );

  const handleSaveAntiNoise = useCallback(
    async (event?: FormEvent<HTMLFormElement>) => {
      event?.preventDefault();
      if (busyRef.current) return;
      const quietStart = antiNoiseDraft.quietStart.trim();
      const quietEnd = antiNoiseDraft.quietEnd.trim();
      const clockPattern = /^([01]\d|2[0-3]):[0-5]\d$/;
      if (!clockPattern.test(quietStart) || !clockPattern.test(quietEnd)) {
        setAntiNoiseNotice({ kind: "error", text: t("Quiet hours must use HH:MM between 00:00 and 23:59.") });
        return;
      }
      const dedupWindowMinutes = Number(antiNoiseDraft.dedupWindowMinutes);
      if (!Number.isInteger(dedupWindowMinutes) || dedupWindowMinutes < 0 || dedupWindowMinutes > 1440) {
        setAntiNoiseNotice({ kind: "error", text: t("Dedup window must be an integer between 0 and 1440 minutes.") });
        return;
      }
      await runBusy("anti-noise", async () => {
        setAntiNoiseNotice(null);
        try {
          const next = await api.updateNotificationSettings({
            quietHoursEnabled: antiNoiseDraft.quietHoursEnabled,
            quietStart, quietEnd, dedupWindowMinutes,
          });
          if (!mountedRef.current) return;
          setSettings(next);
          setAntiNoiseDraft({
            quietHoursEnabled: next.settings.quietHoursEnabled,
            quietStart: next.settings.quietStart,
            quietEnd: next.settings.quietEnd,
            dedupWindowMinutes: String(next.settings.dedupWindowMinutes),
          });
          setAntiNoiseNotice({ kind: "ok", text: t("Anti-noise settings saved.") });
        } catch (error) {
          if (mountedRef.current) setAntiNoiseNotice({ kind: "error", text: errorMessage(error) });
        }
      });
    },
    [antiNoiseDraft, runBusy, t],
  );

  const enablePush = useCallback(async () => {
    if (!browserPushSupported()) {
      setNotice({ kind: "error", text: t("This browser does not support Web Push. Use HTTPS and a modern browser.") });
      return;
    }
    await runBusy("push", async () => {
      setNotice(null);
      try {
        const subscription = await subscribeBrowserPush(async () => (await api.vapidPublicKey()).vapidPublicKey);
        await api.subscribePush(subscription);
        if (!mountedRef.current) return;
        setCurrentEndpoint(subscription.endpoint);
        setNotice({ kind: "ok", text: t("Web Push enabled for this browser.") });
      } catch (error) {
        if (mountedRef.current) setNotice({ kind: "error", text: errorMessage(error) });
      }
    });
  }, [runBusy, t]);

  const disablePush = useCallback(
    () =>
      runBusy("push", async () => {
        setNotice(null);
        try {
          const endpoint = (await unsubscribeBrowserPush()) ?? currentEndpoint;
          if (endpoint) await api.unsubscribePushByEndpoint(endpoint);
          if (!mountedRef.current) return;
          setCurrentEndpoint(null);
          setNotice({ kind: "ok", text: t("Web Push disabled for this browser.") });
        } catch (error) {
          if (mountedRef.current) setNotice({ kind: "error", text: errorMessage(error) });
        }
      }),
    [currentEndpoint, runBusy, t],
  );

  const sendTestPush = useCallback(
    () =>
      runBusy("test-push", async () => {
        setNotice(null);
        try {
          const result = await api.testPush();
          await refreshLogs();
          if (!mountedRef.current) return;
          if (result.deliveries.length === 0) {
            setNotice({ kind: "error", text: t("No enabled browser subscription is registered yet.") });
            return;
          }
          if (result.failed > 0) {
            const firstError =
              result.deliveries.find((delivery) => !delivery.ok)?.error ??
              t("Push endpoint rejected the request");
            setNotice({
              kind: "error",
              text: t("Test push failed ({sent} sent, {failed} failed): {error}", {
                sent: result.sent, failed: result.failed, error: translateError(firstError),
              }),
            });
            return;
          }
          setNotice({ kind: "ok", text: t("Test push sent to {count} subscriptions.", { count: result.sent }) });
        } catch (error) {
          if (mountedRef.current) setNotice({ kind: "error", text: errorMessage(error) });
        }
      }),
    [refreshLogs, runBusy, t],
  );

  return {
    settings, logs, currentEndpoint, pushSupported, loading, busy,
    notice, antiNoiseNotice, antiNoiseDraft, setAntiNoiseDraft, load,
    refreshLogs, updateSettings, handleSaveAntiNoise, enablePush, disablePush,
    sendTestPush, ...webhookState,
  };
}
