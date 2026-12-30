import { useCallback, useEffect, useRef, useState } from "react";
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

export interface HelpDiagnosticsNotice {
  kind: "ok" | "error";
  text: string;
}

async function copyTextToClipboard(payload: string): Promise<void> {
  if (
    typeof navigator !== "undefined" &&
    navigator.clipboard &&
    typeof navigator.clipboard.writeText === "function"
  ) {
    await navigator.clipboard.writeText(payload);
    return;
  }
  if (typeof window !== "undefined" && typeof document !== "undefined") {
    const textarea = document.createElement("textarea");
    textarea.value = payload;
    textarea.setAttribute("readonly", "true");
    textarea.style.position = "fixed";
    textarea.style.opacity = "0";
    document.body.appendChild(textarea);
    try {
      textarea.select();
      const copied =
        typeof document.execCommand === "function" &&
        document.execCommand("copy");
      if (!copied) throw new Error("Clipboard copy failed");
      return;
    } finally {
      textarea.remove();
    }
  }
  throw new Error("Clipboard unavailable");
}

export function useHelpDiagnostics() {
  const { t, locale } = useI18n();
  const [overview, setOverview] = useState<SystemOverviewResponse | null>(null);
  const [notice, setNotice] = useState<HelpDiagnosticsNotice | null>(null);
  const mountedRef = useRef(true);
  const busyRef = useRef(false);

  useEffect(() => {
    mountedRef.current = true;
    let cancelled = false;
    api
      .systemOverview()
      .then((result) => {
        if (!cancelled && mountedRef.current) setOverview(result);
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
      mountedRef.current = false;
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

  const copyPayload = useCallback(
    async (payload: string, okText: string, errorText: string) => {
      if (busyRef.current) return;
      busyRef.current = true;
      try {
        await copyTextToClipboard(payload);
        if (!mountedRef.current) return;
        setNotice({ kind: "ok", text: okText });
      } catch {
        if (!mountedRef.current) return;
        setNotice({ kind: "error", text: errorText });
      } finally {
        busyRef.current = false;
      }
    },
    [],
  );

  const copyDiagnostics = useCallback(async () => {
    const payload = JSON.stringify(diagnostics(), null, 2);
    await copyPayload(
      payload,
      t("System diagnostics copied to clipboard."),
      t("Unable to copy diagnostics from this browser."),
    );
  }, [copyPayload, diagnostics, t]);

  const copyFeedbackTemplate = useCallback(async () => {
    const bundle = diagnostics();
    const version = bundle.overview?.version ?? "unknown";
    const template = [
      "# Muse Local Feedback",
      "",
      `- Version: v${version}`,
      `- Locale: ${bundle.locale}`,
      "",
      "## What happened",
      "",
      "## Expected behavior",
      "",
      "## System diagnostics",
      "```json",
      JSON.stringify(bundle, null, 2),
      "```",
    ].join("\n");
    await copyPayload(
      template,
      t("Feedback template copied with system diagnostics."),
      t("Unable to copy feedback template from this browser."),
    );
  }, [copyPayload, diagnostics, t]);

  return { overview, notice, copyDiagnostics, copyFeedbackTemplate };
}
