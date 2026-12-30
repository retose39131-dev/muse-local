import { Hand, Keyboard, Maximize2, Minimize2, Monitor, X } from "lucide-react";
import type { BrowserStateDto } from "@muse/shared";
import { useLiveBrowser } from "../../hooks/use-live-browser";
import { browserAvailability, browserHost, browserIsAvailable } from "../../lib/browser-activity";
import { useI18n } from "../../lib/i18n";
import { cn } from "../../lib/utils";
import { BrowserAvailabilityNotice } from "../common/browser-availability-notice";
import { AlertBanner } from "../ui/alert-banner";
import { Badge } from "../ui/badge";
import { Button } from "../ui/button";
import { Spinner } from "../ui/spinner";

interface LiveBrowserPanelProps {
  browser: BrowserStateDto | null;
  modal: boolean;
  embedded?: boolean;
  actionPending: boolean;
  error: string | null;
  onToggleModal: () => void;
  onClose: () => void;
  onTakeover: () => Promise<boolean>;
  onRelease: () => Promise<boolean>;
  onRetry?: () => void;
  runTitle?: string | null;
  subtitle?: string | null;
  statusPhrase?: string | null;
  host?: string | null;
  onStop?: () => void;
  stopLabel?: string;
  stopDisabled?: boolean;
}

export function LiveBrowserPanel({
  browser, modal, embedded = false, actionPending, error, onToggleModal,
  onClose, onTakeover, onRelease, onRetry, runTitle, subtitle, statusPhrase,
  host, onStop, stopLabel, stopDisabled = false,
}: LiveBrowserPanelProps) {
  const { t } = useI18n();
  const { targetRef, vncStatus, locked, imeText, setImeText, handleImeSubmit, reconnect } =
    useLiveBrowser(browser);
  const availability = browserAvailability(browser);
  const unavailable = !browserIsAvailable(browser);
  const resolvedHost = host || browserHost(browser?.url);
  const displayTitle = runTitle?.trim() || t("Browser");
  const hostSuffix = resolvedHost ? ` · ${resolvedHost}` : "";
  const displaySubtitle =
    subtitle ||
    statusPhrase ||
    (unavailable
      ? t("Browser unavailable")
      : locked
        ? `${t("Manual takeover in progress")}${hostSuffix}`
        : `${t("Working")}${hostSuffix}`);

  return (
    <aside
      data-testid="browser-panel"
      data-mode={embedded ? "embedded" : modal ? "modal" : "docked"}
      data-takeover={locked ? "true" : "false"}
      data-vnc-status={vncStatus}
      data-availability={availability ?? "unknown"}
      aria-label={t("Live Browser")}
      className={cn(
        "flex flex-col overflow-hidden border-fill-secondary bg-fill-primary text-text-primary backdrop-blur-xl",
        embedded
          ? "relative h-[340px] w-full"
          : cn(
              "shadow-[0_24px_70px_-24px_rgba(24,24,27,0.35)]",
              modal
                ? "fixed inset-0 z-50 h-dvh w-screen border-0 shadow-none"
                : "fixed inset-x-0 bottom-0 z-30 h-[58dvh] rounded-t-3xl border-t xl:sticky xl:inset-x-auto xl:bottom-auto xl:top-28 xl:z-auto xl:mt-28 xl:h-[calc(100dvh-8rem)] xl:w-[clamp(480px,46vw,720px)] xl:shrink-0 xl:self-start xl:rounded-none xl:border-l xl:border-t-0 xl:shadow-none",
            ),
      )}
    >
      <header className="flex shrink-0 items-center gap-3 border-b border-fill-divider px-4 py-3 pt-[max(0.75rem,env(safe-area-inset-top))]">
        <div className="min-w-0 flex-1">
          <div className="flex min-w-0 items-center gap-2">
            <h3 data-testid="browser-run-context" className="truncate text-[14px] font-semibold text-text-primary">
              {displayTitle}
            </h3>
            {resolvedHost ? (
              <Badge tone="outline" size="sm" data-testid="browser-header-host" className="max-w-[180px] truncate font-mono">
                {resolvedHost}
              </Badge>
            ) : null}
          </div>
          <p data-testid="browser-run-subtitle" className="mt-0.5 truncate text-[11.5px] text-text-secondary">
            {displaySubtitle}
          </p>
          <span data-testid="browser-page-title" className="sr-only">
            {browser?.title || t("No active page")}
          </span>
          <span data-testid="browser-page-url" className="sr-only">
            {browser?.url || "about:blank"}
          </span>
        </div>
        {!embedded ? (
          <div className="flex shrink-0 items-center gap-1.5">
            {onStop ? (
              <Button
                type="button"
                variant="secondary"
                size="sm"
                data-testid="browser-stop-run"
                disabled={stopDisabled}
                onClick={onStop}
                className="h-8 rounded-full px-3 text-[11.5px]"
              >
                {stopLabel ?? t("Stop Run")}
              </Button>
            ) : null}
            {!unavailable ? (
              locked ? (
                <Button
                  type="button"
                  variant="primary"
                  size="sm"
                  data-testid="browser-release"
                  disabled={actionPending}
                  onClick={() => void onRelease()}
                  className="h-8 rounded-full px-3 text-[11.5px]"
                >
                  <Hand data-icon="inline-start" />
                  {t("Return control to Muse")}
                </Button>
              ) : (
                <Button
                  type="button"
                  variant="primary"
                  size="sm"
                  data-testid="browser-takeover"
                  disabled={actionPending || !browser?.available}
                  onClick={() => void onTakeover()}
                  className="h-8 rounded-full px-3 text-[11.5px]"
                >
                  <Hand data-icon="inline-start" />
                  {t("Take control of browser")}
                </Button>
              )
            ) : null}
            {modal ? (
              <Button
                type="button" variant="ghost" size="icon"
                data-testid="browser-exit-fullscreen"
                aria-label={t("Exit fullscreen")} title={t("Exit fullscreen")}
                onClick={onToggleModal} className="size-8 rounded-full"
              >
                <Minimize2 />
              </Button>
            ) : (
              <Button
                type="button" variant="ghost" size="icon"
                data-testid="browser-toggle-modal"
                aria-label={t("Expand browser panel")} title={t("Expand browser panel")}
                onClick={onToggleModal} className="size-8 rounded-full"
              >
                <Maximize2 />
              </Button>
            )}
            <Button
              type="button" variant="ghost" size="icon"
              data-testid="browser-panel-close"
              aria-label={t("Hide browser panel")} title={t("Hide browser panel")}
              onClick={onClose} className="size-8 rounded-full"
            >
              <X />
            </Button>
          </div>
        ) : null}
      </header>

      <div className="relative min-h-0 flex-1 bg-fill-inverted">
        {unavailable ? (
          <BrowserAvailabilityNotice
            testId="browser-unavailable"
            availability={availability}
            detail={browser?.detail}
            icon={Monitor}
            title={t("Browser unavailable")}
            className="size-full bg-fill-inverted px-5 text-[12px]"
          >
            <Button
              type="button"
              variant="outline"
              size="sm"
              data-testid="browser-unavailable-retry"
              onClick={() => {
                reconnect();
                onRetry?.();
              }}
              className="mt-1"
            >
              {t("Retry")}
            </Button>
          </BrowserAvailabilityNotice>
        ) : (
          <>
            <div ref={targetRef} data-testid="browser-vnc-viewport" className="size-full" />
            {vncStatus !== "connected" ? (
              <div
                data-testid="browser-vnc-status"
                data-state={vncStatus}
                className="absolute inset-0 flex flex-col items-center justify-center gap-2 bg-fill-inverted px-5 text-center text-[12px] text-text-secondary"
              >
                {vncStatus === "connecting" ? (
                  <>
                    <Spinner />
                    {t("Connecting to Sandbox live display…")}
                  </>
                ) : (
                  <>
                    <Monitor className="size-5 text-text-secondary" />
                    <span>{t("Live VNC stream is not available right now.")}</span>
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      data-testid="browser-vnc-retry"
                      onClick={reconnect}
                    >
                      {t("Reconnect")}
                    </Button>
                  </>
                )}
              </div>
            ) : null}
          </>
        )}
      </div>

      {!unavailable && locked ? (
        <form
          onSubmit={handleImeSubmit}
          data-testid="browser-ime-form"
          className="flex shrink-0 items-center gap-1.5 border-t border-[color-mix(in_srgb,var(--text-warning)_25%,transparent)] bg-[color-mix(in_srgb,var(--text-warning)_10%,transparent)] px-3 py-2"
        >
          <Keyboard className="size-3.5 shrink-0 text-text-warning" />
          <label htmlFor="browser-ime-input" className="sr-only">
            {t("Text to paste into the remote browser (supports IME)")}
          </label>
          <input
            id="browser-ime-input"
            data-testid="browser-ime-input"
            value={imeText}
            onChange={(event) => setImeText(event.target.value)}
            onKeyDown={(event) => {
              if (event.nativeEvent.isComposing) event.stopPropagation();
            }}
            placeholder={t("Chinese IME / text to paste into the remote browser")}
            className="h-7 min-w-0 flex-1 rounded-lg border border-[color-mix(in_srgb,var(--text-warning)_25%,transparent)] bg-fill-primary px-2 text-[11.5px] text-text-primary outline-none placeholder:text-text-warning/50 focus:border-[color-mix(in_srgb,var(--text-warning)_25%,transparent)]"
          />
          <Button
            type="submit"
            size="sm"
            data-testid="browser-ime-send"
            disabled={!imeText.trim()}
            className="h-7 rounded-lg px-2.5"
          >
            {t("Paste")}
          </Button>
        </form>
      ) : null}

      {error ? (
        <AlertBanner
          tone="error"
          testId="browser-error"
          className="shrink-0 rounded-none border-t border-fill-divider py-2 text-[11px]"
        >
          {t(error)}
        </AlertBanner>
      ) : null}
    </aside>
  );
}
