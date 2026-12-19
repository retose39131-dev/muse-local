import { useCallback, useEffect, useState } from "react";
import type { SystemOverviewResponse } from "@muse/shared";
import { api } from "../lib/api";
import { useI18n } from "../lib/i18n";

export interface DiagnosticsBundle {
  copiedAt: string;
  locale: string;
  userAgent: string | null;
  origin: string;
  overview: SystemOverviewResponse | null;
}

export function useHelpDiagnostics() {
  const { t, locale } = useI18n();
  const [overview, setOverview] = useState<SystemOverviewResponse | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    api
      .systemOverview()
      .then((result) => {
        if (!cancelled) setOverview(result);
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, []);

  const diagnostics = useCallback((): DiagnosticsBundle => {
    return {
      copiedAt: new Date().toISOString(),
      locale,
      userAgent: typeof navigator !== "undefined" ? navigator.userAgent : null,
      origin: typeof window !== "undefined" ? window.location.origin : "unknown",
      overview,
    };
  }, [locale, overview]);

  const copyDiagnostics = useCallback(async () => {
    const payload = JSON.stringify(diagnostics(), null, 2);
    try {
      if (
        typeof navigator !== "undefined" &&
        navigator.clipboard &&
        typeof navigator.clipboard.writeText === "function"
      ) {
        await navigator.clipboard.writeText(payload);
      } else if (typeof window !== "undefined") {
        const textarea = document.createElement("textarea");
        textarea.value = payload;
        textarea.setAttribute("readonly", "true");
        textarea.style.position = "fixed";
        textarea.style.opacity = "0";
        document.body.appendChild(textarea);
        textarea.select();
        document.execCommand("copy");
        textarea.remove();
      }
      setNotice(t("System diagnostics copied to clipboard."));
    } catch {
      setNotice(t("Unable to copy diagnostics from this browser."));
    }
  }, [diagnostics, t]);

  return { overview, notice, copyDiagnostics };
}
