import { useCallback, useEffect, useState } from "react";
import { ApiError, api } from "../lib/api";
import { translateError, useI18n } from "../lib/i18n";

export interface SoulEditorNotice {
  kind: "ok" | "error";
  text: string;
}

export function useSoulEditor() {
  const { t } = useI18n();
  const [markdown, setMarkdown] = useState("");
  const [updatedAt, setUpdatedAt] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [notice, setNotice] = useState<SoulEditorNotice | null>(null);

  const load = useCallback(async () => {
    try {
      const result = await api.assistantSoul();
      setMarkdown(result.soulMarkdown);
      setUpdatedAt(result.updatedAt);
    } catch (error) {
      setNotice({
        kind: "error",
        text:
          error instanceof ApiError
            ? translateError(error.message)
            : error instanceof Error
              ? translateError(error.message)
              : t("Unable to load SOUL"),
      });
    } finally {
      setLoading(false);
    }
  }, [t]);

  useEffect(() => {
    void load();
  }, [load]);

  const save = useCallback(async () => {
    if (saving) return;
    setSaving(true);
    setNotice(null);
    try {
      const result = await api.updateAssistantSoul({ soulMarkdown: markdown });
      setMarkdown(result.soulMarkdown);
      setUpdatedAt(result.updatedAt);
      setNotice({
        kind: "ok",
        text: t("SOUL saved. It will be injected into every reasoning step."),
      });
    } catch (error) {
      setNotice({
        kind: "error",
        text:
          error instanceof ApiError
            ? translateError(error.message)
            : error instanceof Error
              ? translateError(error.message)
              : t("Something went wrong"),
      });
    } finally {
      setSaving(false);
    }
  }, [markdown, saving, t]);

  return {
    markdown,
    setMarkdown,
    updatedAt,
    loading,
    saving,
    notice,
    load,
    save,
  };
}
