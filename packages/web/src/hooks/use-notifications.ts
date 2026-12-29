import { useCallback, useEffect, useRef, useState, type FormEvent } from "react";
import type { NotificationLogDto, NotificationSettingsResponse } from "@muse/shared";
import { api } from "../lib/api";
import { useI18n } from "../lib/i18n";
import {
  DEFAULT_ANTI_NOISE_DRAFT, antiNoiseDraftFromSettings, formatNotificationError,
  mergeAntiNoiseDraft, validateAntiNoiseDraft, type AntiNoiseDraft,
} from "../lib/notification-settings-draft";
import { browserPushSupported, getCurrentPushEndpoint, subscribeBrowserPush, unsubscribeBrowserPush } from "../lib/web-push-client";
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
  const loadSeqRef = useRef(0);
  const settingsSeqRef = useRef(0);
  const logsSeqRef = useRef(0);
  const busyRef = useRef<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [notice, setNotice] = useState<Notice>(null);
  const [antiNoiseNotice, setAntiNoiseNotice] = useState<Notice>(null);
  const [antiNoiseDraft, setAntiNoiseDraft] = useState<AntiNoiseDraft>(DEFAULT_ANTI_NOISE_DRAFT);

  const refreshLogs = useCallback(async () => {
    const logsReq = ++logsSeqRef.current;
    try {
      const next = (await api.notificationLogs({ limit: 20 })).logs;
      if (mountedRef.current && logsReq === logsSeqRef.current) setLogs(next);
    } catch { /* best-effort */ }
  }, []);

  const webhookState = useNotificationWebhooks({
    busyRef, setBusy, setNotice, onLogsChanged: refreshLogs,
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
    const loadReq = ++loadSeqRef.current;
    const settingsReq = ++settingsSeqRef.current;
    const logsReq = ++logsSeqRef.current;
    try {
      const [nextSettings, nextLogs] = await Promise.all([
        api.notificationSettings(),
        api.notificationLogs({ limit: 20 }),
        reloadWebhooks(),
      ]);
      if (!mountedRef.current) return;
      if (settingsReq === settingsSeqRef.current) {
        setSettings(nextSettings);
        setAntiNoiseDraft((current) => mergeAntiNoiseDraft(nextSettings.settings, current));
      }
      if (logsReq === logsSeqRef.current) setLogs(nextLogs.logs);
      const supported = browserPushSupported();
      if (loadReq === loadSeqRef.current) setPushSupported(supported);
      if (supported) {
        const endpoint = await getCurrentPushEndpoint();
        if (mountedRef.current && loadReq === loadSeqRef.current) setCurrentEndpoint(endpoint);
      }
    } catch (error) {
      if (mountedRef.current && loadReq === loadSeqRef.current && settingsReq === settingsSeqRef.current) {
        setNotice({ kind: "error", text: formatNotificationError(error, t) });
      }
    } finally {
      if (mountedRef.current && loadReq === loadSeqRef.current) setLoading(false);
    }
  }, [reloadWebhooks, t]);

  useEffect(() => {
    mountedRef.current = true;
    void load();
    return () => {
      mountedRef.current = false;
      loadSeqRef.current += 1;
      settingsSeqRef.current += 1;
      logsSeqRef.current += 1;
    };
  }, [load]);

  const updateSettings = useCallback(
    async (patch: Parameters<typeof api.updateNotificationSettings>[0], successText: string) =>
      runBusy("settings", async () => {
        setNotice(null);
        settingsSeqRef.current += 1;
        try {
          const next = await api.updateNotificationSettings(patch);
          if (!mountedRef.current) return;
          setSettings(next);
          setNotice({ kind: "ok", text: successText });
        } catch (error) {
          if (mountedRef.current) setNotice({ kind: "error", text: formatNotificationError(error, t) });
        }
      }),
    [runBusy, t],
  );

  const handleSaveAntiNoise = useCallback(
    async (event?: FormEvent<HTMLFormElement>) => {
      event?.preventDefault();
      if (busyRef.current) return;
      const validation = validateAntiNoiseDraft(antiNoiseDraft, t);
      if (!validation.ok) {
        setAntiNoiseNotice({ kind: "error", text: validation.errorText });
        return;
      }
      await runBusy("anti-noise", async () => {
        setAntiNoiseNotice(null);
        settingsSeqRef.current += 1;
        try {
          const next = await api.updateNotificationSettings({
            quietHoursEnabled: validation.quietHoursEnabled,
            quietStart: validation.quietStart,
            quietEnd: validation.quietEnd,
            dedupWindowMinutes: validation.dedupWindowMinutes,
          });
          if (!mountedRef.current) return;
          setSettings(next);
          setAntiNoiseDraft(antiNoiseDraftFromSettings(next.settings));
          setAntiNoiseNotice({ kind: "ok", text: t("Anti-noise settings saved.") });
        } catch (error) {
          if (mountedRef.current) setAntiNoiseNotice({ kind: "error", text: formatNotificationError(error, t) });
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
        loadSeqRef.current += 1;
        setCurrentEndpoint(subscription.endpoint);
        setNotice({ kind: "ok", text: t("Web Push enabled for this browser.") });
      } catch (error) {
        if (mountedRef.current) setNotice({ kind: "error", text: formatNotificationError(error, t) });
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
          loadSeqRef.current += 1;
          setCurrentEndpoint(null);
          setNotice({ kind: "ok", text: t("Web Push disabled for this browser.") });
        } catch (error) {
          if (mountedRef.current) setNotice({ kind: "error", text: formatNotificationError(error, t) });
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
              "Push endpoint rejected the request";
            setNotice({
              kind: "error",
              text: t("Test push failed ({sent} sent, {failed} failed): {error}", {
                sent: result.sent, failed: result.failed, error: t(firstError),
              }),
            });
            return;
          }
          setNotice({ kind: "ok", text: t("Test push sent to {count} subscriptions.", { count: result.sent }) });
        } catch (error) {
          if (mountedRef.current) setNotice({ kind: "error", text: formatNotificationError(error, t) });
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
