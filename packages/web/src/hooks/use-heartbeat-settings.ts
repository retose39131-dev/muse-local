import { useCallback, useEffect, useState, type FormEvent } from "react";
import {
  MAX_HEARTBEAT_INTERVAL_MINUTES,
  MIN_HEARTBEAT_INTERVAL_MINUTES,
  type HeartbeatSettingsDto,
} from "@muse/shared";
import { api } from "../lib/api";
import { errorMessage } from "../lib/errors";
import { useI18n } from "../lib/i18n";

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

  const load = useCallback(async () => {
    try {
      const result = await api.heartbeatSettings();
      setSettings(result);
      setEnabledDraft(result.enabled);
      setIntervalDraft(String(result.intervalMinutes));
    } catch (error) {
      setNotice({ kind: "error", text: errorMessage(error) });
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const handleSave = useCallback(
    async (event?: FormEvent<HTMLFormElement>) => {
      event?.preventDefault();
      if (saving) return;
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
      setSaving(true);
      setNotice(null);
      try {
        const result = await api.updateHeartbeatSettings({
          enabled: enabledDraft,
          intervalMinutes,
        });
        setSettings(result);
        setEnabledDraft(result.enabled);
        setIntervalDraft(String(result.intervalMinutes));
        setNotice({ kind: "ok", text: t("Heartbeat settings saved.") });
      } catch (error) {
        setNotice({ kind: "error", text: errorMessage(error) });
      } finally {
        setSaving(false);
      }
    },
    [enabledDraft, intervalDraft, saving, t],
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
