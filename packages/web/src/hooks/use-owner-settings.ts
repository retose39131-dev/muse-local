import { useCallback, useEffect, useState, type FormEvent } from "react";
import {
  DEFAULT_OWNER_TIMEZONE,
  type OwnerSettingsDto,
} from "@muse/shared";
import { api } from "../lib/api";
import { errorMessage } from "../lib/errors";
import { useI18n } from "../lib/i18n";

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

  const load = useCallback(async () => {
    try {
      const result = await api.ownerSettings();
      setSettings(result);
      setTimezoneDraft(result.timezone);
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
      const timezone = timezoneDraft.trim();
      if (!timezone) {
        setNotice({ kind: "error", text: t("Timezone is required.") });
        return;
      }
      setSaving(true);
      setNotice(null);
      try {
        const result = await api.updateOwnerSettings({ timezone });
        setSettings(result);
        setTimezoneDraft(result.timezone);
        setNotice({
          kind: "ok",
          text: t("Owner timezone saved. Cron schedules now use {timezone}.", {
            timezone: result.timezone,
          }),
        });
      } catch (error) {
        setNotice({ kind: "error", text: errorMessage(error) });
      } finally {
        setSaving(false);
      }
    },
    [saving, t, timezoneDraft],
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
