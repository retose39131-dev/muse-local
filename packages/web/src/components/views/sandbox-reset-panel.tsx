import { useState } from "react";
import { AlertCircle, Check, RotateCcw, Server } from "lucide-react";
import { ApiError, api } from "../../lib/api";
import { translateError, useI18n } from "../../lib/i18n";
import { cn } from "../../lib/utils";
import { Button } from "../ui/button";

function errorMessage(error: unknown): string {
  if (error instanceof ApiError) return translateError(error.message);
  if (error instanceof Error) return translateError(error.message);
  return "Something went wrong";
}

export function SandboxResetPanel() {
  const { t } = useI18n();
  const [clearBrowserProfile, setClearBrowserProfile] = useState(false);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<{
    kind: "ok" | "error";
    text: string;
  } | null>(null);

  const handleReset = async () => {
    if (busy) return;
    setBusy(true);
    setNotice(null);
    try {
      const result = await api.resetSandbox({ clearBrowserProfile });
      setNotice({
        kind: "ok",
        text: t(
          result.browserProfileCleared
            ? "Sandbox temporary workspace and browser login state cleared. Published Artifacts remain in the Library."
            : "Sandbox temporary workspace cleared and leftover processes stopped. Published Artifacts and browser login state were preserved.",
        ),
      });
    } catch (error) {
      setNotice({ kind: "error", text: errorMessage(error) });
    } finally {
      setBusy(false);
    }
  };

  return (
    <section
      aria-labelledby="sandbox-reset-heading"
      data-testid="sandbox-reset-panel"
      className="mt-10"
    >
      <div className="flex items-center gap-2">
        <Server className="h-4 w-4 text-zinc-400" />
        <h2
          id="sandbox-reset-heading"
          className="text-[13px] font-semibold uppercase tracking-[0.14em] text-zinc-500 dark:text-zinc-400"
        >
          {t("Sandbox workspace reset")}
        </h2>
      </div>

      <div className="mt-3 rounded-2xl border border-zinc-200/80 bg-white/75 p-4 backdrop-blur dark:border-white/[0.08] dark:bg-white/[0.03]">
        <h3 className="text-[13.5px] font-semibold text-zinc-900 dark:text-zinc-100">
          {t("One-click clean temporary workspace")}
        </h3>
        <p className="mt-1 max-w-2xl text-[11.5px] leading-5 text-zinc-500 dark:text-zinc-400">
          {t("Clears temporary files and leftover processes in the Sandbox workspace. Published Artifacts in the persistent artifacts area and the persistent browser login profile are kept unless you opt in to clearing the browser profile below.")}
        </p>

        <label className="mt-4 inline-flex items-center gap-2 text-[12.5px] text-zinc-600 dark:text-zinc-300">
          <input
            type="checkbox"
            data-testid="sandbox-reset-clear-browser"
            checked={clearBrowserProfile}
            disabled={busy}
            onChange={(event) => setClearBrowserProfile(event.target.checked)}
            className="h-3.5 w-3.5 accent-violet-600"
          />
          {t("Also clear browser login state (persistent browser profile)")}
        </label>

        <div className="mt-4 flex flex-wrap items-center gap-2.5">
          <Button
            type="button"
            size="sm"
            data-testid="sandbox-reset-submit"
            disabled={busy}
            onClick={() => void handleReset()}
            className="h-9 rounded-xl px-3.5"
          >
            {busy ? (
              <span className="h-3.5 w-3.5 animate-spin rounded-full border-2 border-current border-t-transparent" />
            ) : (
              <RotateCcw className="h-3.5 w-3.5" />
            )}
            {t("Reset Sandbox workspace")}
          </Button>
          <span className="text-[11px] text-zinc-400 dark:text-zinc-500">
            {t(
              clearBrowserProfile
                ? "Workspace and browser login state will be cleared; Artifacts stay."
                : "Workspace only; Artifacts and browser login state stay.",
            )}
          </span>
        </div>

        {notice ? (
          <p
            role={notice.kind === "error" ? "alert" : "status"}
            data-testid="sandbox-reset-notice"
            className={cn(
              "mt-3 flex items-start gap-2 rounded-xl border px-3.5 py-2.5 text-[12.5px]",
              notice.kind === "ok"
                ? "border-emerald-200/80 bg-emerald-50/80 text-emerald-700 dark:border-emerald-500/20 dark:bg-emerald-500/10 dark:text-emerald-300"
                : "border-red-200/80 bg-red-50/80 text-red-700 dark:border-red-500/20 dark:bg-red-500/10 dark:text-red-300",
            )}
          >
            {notice.kind === "ok" ? (
              <Check className="mt-0.5 h-3.5 w-3.5 shrink-0" />
            ) : (
              <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
            )}
            {t(notice.text)}
          </p>
        ) : null}
      </div>
    </section>
  );
}
