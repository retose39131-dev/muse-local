import { useCallback, useEffect, useRef, useState, type FormEvent } from "react";
import {
  DEFAULT_OWNER_TIMEZONE,
  type OwnerSettingsDto,
} from "@muse/shared";
import { api } from "../lib/api";
import { errorMessage } from "../lib/errors";
import { translateError, useI18n } from "../lib/i18n";

export function useOwnerSettings() {
  const { t } = useI18n();
  const [settings, setSettings] = useState<OwnerSettingsDto | null>(null);
  const [timezoneDraft, setTimezoneDraft] = useState(DEFAULT_OWNER_TIMEZONE);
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
      const result = await api.ownerSettings();
      if (!mountedRef.current || requestId !== loadSeqRef.current) return;
      setSettings(result);
      setTimezoneDraft(result.timezone);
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
      const timezone = timezoneDraft.trim();
      if (!timezone) {
        setNotice({ kind: "error", text: t("Timezone is required.") });
        return;
      }
      busyRef.current = true;
      setSaving(true);
      setNotice(null);
      try {
        const result = await api.updateOwnerSettings({ timezone });
        if (!mountedRef.current) return;
        loadSeqRef.current += 1;
        setLoading(false);
        setSettings(result);
        setTimezoneDraft(result.timezone);
        setNotice({
          kind: "ok",
          text: t("Owner timezone saved. Routine schedules now use {timezone}.", {
            timezone: result.timezone,
          }),
        });
      } catch (error) {
        if (mountedRef.current) {
          setNotice({ kind: "error", text: translateError(errorMessage(error)) });
        }
      } finally {
        busyRef.current = false;
        if (mountedRef.current) setSaving(false);
      }
    },
    [t, timezoneDraft],
  );

  return {
    settings,
    timezoneDraft,
    setTimezoneDraft,
    loading,
    saving,
    notice,
    handleSave,
  };
}
