import {
  RotateCcw,
  Server,
} from "lucide-react";
import { useSandboxReset } from "../../hooks/use-sandbox-reset";
import { AlertBanner } from "../ui/alert-banner";
import { useI18n } from "../../lib/i18n";
import { Button } from "../ui/button";

export function SandboxResetPanel() {
  const { t } = useI18n();
  const {
    clearBrowserProfile,
    setClearBrowserProfile,
    busy,
    notice,
    handleReset,
  } = useSandboxReset();

  return (
    <section
      aria-labelledby="sandbox-reset-heading"
      data-testid="sandbox-reset-panel"
      className="mt-10"
    >
      <div className="flex items-center gap-2">
        <Server className="size-4 text-zinc-400" />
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
            className="size-3.5 accent-violet-600"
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
              <span className="size-3.5 animate-spin rounded-full border-2 border-current border-t-transparent" />
            ) : (
              <RotateCcw className="size-3.5" />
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
          <AlertBanner
            tone={notice.kind}
            testId="sandbox-reset-notice"
            className="mt-3"
          >
            {t(notice.text)}
          </AlertBanner>
        ) : null}
      </div>
    </section>
  );
}
