import { RotateCcw, Server } from "lucide-react";
import { useSandboxReset } from "../../hooks/use-sandbox-reset";
import { AlertBanner } from "../ui/alert-banner";
import { useI18n } from "../../lib/i18n";
import { Button } from "../ui/button";
import { Checkbox } from "../ui/checkbox";
import { Field, FieldLabel } from "../ui/form-field";
import { Spinner } from "../ui/spinner";

export function SandboxResetPanel() {
  const { t } = useI18n();
  const { clearBrowserProfile, setClearBrowserProfile, busy, notice, handleReset } =
    useSandboxReset();

  return (
    <section
      aria-labelledby="sandbox-reset-heading"
      data-testid="sandbox-reset-panel"
      className="mt-10"
    >
      <div className="flex items-center gap-2">
        <Server className="size-4 text-text-tertiary" />
        <h2
          id="sandbox-reset-heading"
          className="text-[13px] font-semibold uppercase tracking-[0.14em] text-text-secondary"
        >
          {t("Sandbox workspace reset")}
        </h2>
      </div>

      <div className="mt-3 rounded-2xl border border-fill-divider bg-fill-primary p-4 backdrop-blur">
        <h3 className="text-[13.5px] font-semibold text-text-primary">
          {t("One-click clean temporary workspace")}
        </h3>
        <p className="mt-1 max-w-2xl text-[11.5px] leading-5 text-text-secondary">
          {t(
            "Clears temporary files and leftover processes in the Sandbox workspace. Published Artifacts in the persistent artifacts area and the persistent browser login profile are kept unless you opt in to clearing the browser profile below.",
          )}
        </p>

        <Field orientation="horizontal" className="mt-4">
          <Checkbox
            id="sandbox-reset-clear-browser"
            testId="sandbox-reset-clear-browser"
            checked={clearBrowserProfile}
            disabled={busy}
            onCheckedChange={setClearBrowserProfile}
            ariaLabel={t("Also clear browser login state (persistent browser profile)")}
          />
          <FieldLabel
            htmlFor="sandbox-reset-clear-browser"
            className="cursor-pointer text-[12.5px] font-normal text-text-secondary"
          >
            {t("Also clear browser login state (persistent browser profile)")}
          </FieldLabel>
        </Field>

        <div className="mt-4 flex flex-wrap items-center gap-2.5">
          <Button
            type="button"
            size="sm"
            data-testid="sandbox-reset-submit"
            aria-busy={busy}
            disabled={busy}
            onClick={() => void handleReset()}
            className="h-9 rounded-xl px-3.5"
          >
            {busy ? (
              <Spinner data-icon="inline-start" />
            ) : (
              <RotateCcw data-icon="inline-start" />
            )}
            {t("Reset Sandbox workspace")}
          </Button>
          <span className="text-[11px] text-text-tertiary">
            {t(
              clearBrowserProfile
                ? "Workspace and browser login state will be cleared; Artifacts stay."
                : "Workspace only; Artifacts and browser login state stay.",
            )}
          </span>
        </div>

        {notice ? (
          <AlertBanner tone={notice.kind} testId="sandbox-reset-notice" className="mt-3">
            {t(notice.text)}
          </AlertBanner>
        ) : null}
      </div>
    </section>
  );
}
