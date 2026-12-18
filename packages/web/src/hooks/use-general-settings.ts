import { useCallback } from "react";
import { api } from "../lib/api";
import { useI18n } from "../lib/i18n";
import { useUsage } from "./use-usage";

export function useGeneralSettings() {
  const { setLocale } = useI18n();
  const usage = useUsage();

  const handleLocale = useCallback(
    (next: "zh-CN" | "en") => {
      setLocale(next);
      void api.updateAssistantProfile({ locale: next }).catch(() => undefined);
    },
    [setLocale],
  );

  return {
    ...usage,
    handleLocale,
  };
}
