import { useCallback, useEffect, useRef, useState, type FormEvent } from "react";
import {
  MAX_HEARTBEAT_INTERVAL_MINUTES,
  MIN_HEARTBEAT_INTERVAL_MINUTES,
  type HeartbeatSettingsDto,
} from "@muse/shared";
import { api } from "../lib/api";
import { errorMessage } from "../lib/errors";
import { translateError, useI18n } from "../lib/i18n";

export function useHeartbeatSettings() {
  const { t } = useI18n();
  const [settings, setSettings] = useState<HeartbeatSettingsDto | null>(null);
  const [enabledDraft, setEnabledDraft] = useState(true);
  const [intervalDraft, setIntervalDraft] = useState("30");
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [notice, setNotice] = useState<{
    kind: "ok" | "error";
    text: string;
  } | null>(null);
  const mountedRef = useRef(true);
  const loadSeqRef = useRef(0);
  const busyRef = useRef(false);

  const load = useCallback(async () => {
    const requestId = ++loadSeqRef.current;
    try {
      const result = await api.heartbeatSettings();
      if (!mountedRef.current || requestId !== loadSeqRef.current) return;
      setSettings(result);
      setEnabledDraft(result.enabled);
      setIntervalDraft(String(result.intervalMinutes));
    } catch (error) {
      if (!mountedRef.current || requestId !== loadSeqRef.current) return;
      setNotice({ kind: "error", text: translateError(errorMessage(error)) });
    } finally {
      if (mountedRef.current && requestId === loadSeqRef.current) {
        setLoading(false);
      }
    }
  }, []);

  useEffect(() => {
    mountedRef.current = true;
    void load();
    return () => {
      mountedRef.current = false;
      loadSeqRef.current += 1;
    };
  }, [load]);

  const handleSave = useCallback(
    async (event?: FormEvent<HTMLFormElement>) => {
      event?.preventDefault();
      if (busyRef.current) return;
      const intervalMinutes = Number(intervalDraft);
      if (
        !Number.isInteger(intervalMinutes) ||
        intervalMinutes < MIN_HEARTBEAT_INTERVAL_MINUTES ||
        intervalMinutes > MAX_HEARTBEAT_INTERVAL_MINUTES
      ) {
        setNotice({
          kind: "error",
          text: t("Heartbeat interval must be an integer between 1 and 1440 minutes."),
        });
        return;
      }
      busyRef.current = true;
      setSaving(true);
      setNotice(null);
      try {
        const result = await api.updateHeartbeatSettings({
          enabled: enabledDraft,
          intervalMinutes,
        });
        if (!mountedRef.current) return;
        loadSeqRef.current += 1;
        setLoading(false);
        setSettings(result);
        setEnabledDraft(result.enabled);
        setIntervalDraft(String(result.intervalMinutes));
        setNotice({ kind: "ok", text: t("Heartbeat settings saved.") });
      } catch (error) {
        if (mountedRef.current) {
          setNotice({ kind: "error", text: translateError(errorMessage(error)) });
        }
      } finally {
        busyRef.current = false;
        if (mountedRef.current) setSaving(false);
      }
    },
    [enabledDraft, intervalDraft, t],
  );

  return {
    settings,
    enabledDraft,
    setEnabledDraft,
    intervalDraft,
    setIntervalDraft,
    loading,
    saving,
    notice,
    handleSave,
  };
}
