import { RotateCcw } from "lucide-react";
import { useSandboxReset } from "../../hooks/use-sandbox-reset";
import { useI18n } from "../../lib/i18n";
import { AlertBanner } from "../ui/alert-banner";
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
      className="flex flex-col gap-2"
    >
      <h2
        id="sandbox-reset-heading"
        className="text-subheadline-emphasized text-text-secondary"
      >
        {t("Sandbox workspace reset")}
      </h2>

      <div className="rounded-12 bg-fill-primary p-3.5">
        <h3 className="text-subheadline-emphasized text-text-primary">
          {t("One-click clean temporary workspace")}
        </h3>
        <p className="mt-1 max-w-2xl text-footnote text-text-secondary">
          {t(
            "Clears temporary files and leftover processes in the Sandbox workspace. Published Artifacts in the persistent artifacts area and the persistent browser login profile are kept unless you opt in to clearing the browser profile below.",
          )}
        </p>

        <Field orientation="horizontal" className="mt-3">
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
            className="cursor-pointer text-footnote font-normal text-text-secondary"
          >
            {t("Also clear browser login state (persistent browser profile)")}
          </FieldLabel>
        </Field>

        <div className="mt-3 flex flex-wrap items-center gap-2.5">
          <Button
            type="button"
            size="sm"
            data-testid="sandbox-reset-submit"
            aria-busy={busy}
            disabled={busy}
            onClick={() => void handleReset()}
          >
            {busy ? (
              <Spinner data-icon="inline-start" />
            ) : (
              <RotateCcw data-icon="inline-start" />
            )}
            {t("Reset Sandbox workspace")}
          </Button>
          <span className="text-caption-1 text-text-tertiary">
            {t(
              clearBrowserProfile
                ? "Workspace and browser login state will be cleared; Artifacts stay."
                : "Workspace only; Artifacts and browser login state stay.",
            )}
          </span>
        </div>

        {notice ? (
          <AlertBanner tone={notice.kind} testId="sandbox-reset-notice" className="mt-3">
            {notice.text}
          </AlertBanner>
        ) : null}
      </div>
    </section>
  );
}
