import { Globe, Hand, Keyboard, Maximize2, Monitor, X } from "lucide-react";
import type { BrowserStateDto } from "@muse/shared";
import { useLiveBrowser } from "../../hooks/use-live-browser";
import {
  browserAvailability,
  browserHost,
  browserIsAvailable,
} from "../../lib/browser-activity";
import { useI18n } from "../../lib/i18n";
import { cn } from "../../lib/utils";
import { BrowserAvailabilityNotice } from "../common/browser-availability-notice";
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
  statusPhrase?: string | null;
  host?: string | null;
  onStop?: () => void;
  stopLabel?: string;
  stopDisabled?: boolean;
}

export function LiveBrowserPanel({
  browser,
  modal,
  embedded = false,
  actionPending,
  error,
  onToggleModal,
  onClose,
  onTakeover,
  onRelease,
  onRetry,
  runTitle,
  statusPhrase,
  host,
  onStop,
  stopLabel,
  stopDisabled = false,
}: LiveBrowserPanelProps) {
  const { t } = useI18n();
  const { targetRef, vncStatus, locked, imeText, setImeText, handleImeSubmit, reconnect } =
    useLiveBrowser(browser);
  const availability = browserAvailability(browser);
  const unavailable = !browserIsAvailable(browser);
  const resolvedHost = host || browserHost(browser?.url);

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
                : "fixed inset-x-0 bottom-0 z-30 h-[58dvh] rounded-t-3xl border-t xl:sticky xl:inset-x-auto xl:bottom-auto xl:top-28 xl:z-auto xl:mt-28 xl:h-[calc(100dvh-8rem)] xl:w-[420px] xl:shrink-0 xl:self-start xl:rounded-none xl:border-l xl:border-t-0 xl:shadow-none",
            ),
      )}
    >
      <header className="flex shrink-0 items-start gap-2 border-b border-fill-divider px-3.5 py-2.5 pt-[max(0.625rem,env(safe-area-inset-top))]">
        <span className="mt-0.5 inline-flex size-7 shrink-0 items-center justify-center rounded-lg bg-text-primary text-fill-primary">
          <Monitor className="size-3.5" />
        </span>
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-2">
            <h3 className="text-[13px] font-semibold text-text-primary">{t("Live Browser")}</h3>
            <Badge
              data-testid="browser-mode-badge"
              tone={unavailable ? "neutral" : locked ? "warning" : "success"}
              framed={unavailable || locked}
              className="gap-1 px-2 py-0.5 text-[10px] font-semibold"
            >
              {!unavailable ? (
                <span
                  className={cn(
                    "size-1.5 rounded-full",
                    locked ? "bg-text-warning" : "bg-text-success",
                  )}
                />
              ) : null}
              {unavailable
                ? t("Unavailable")
                : locked
                  ? t("Takeover active")
                  : t("View only")}
            </Badge>
            {resolvedHost ? (
              <span
                data-testid="browser-site-host"
                className="min-w-0 truncate text-[10.5px] text-text-tertiary"
              >
                {resolvedHost}
              </span>
            ) : null}
          </div>
          {runTitle || statusPhrase ? (
            <p
              data-testid="browser-run-context"
              className="mt-1 truncate text-[11px] font-medium text-text-secondary"
            >
              {[runTitle, statusPhrase].filter(Boolean).join(" · ")}
            </p>
          ) : null}
          <p
            data-testid="browser-page-title"
            className="mt-1 truncate text-[12px] font-medium text-text-secondary"
          >
            {browser?.title || t("No active page")}
          </p>
          <p
            data-testid="browser-page-url"
            className="mt-0.5 flex items-center gap-1 truncate font-mono text-[10.5px] text-text-tertiary"
            title={browser?.url || ""}
          >
            <Globe className="size-3 shrink-0" />
            <span className="truncate">{browser?.url || "about:blank"}</span>
          </p>
        </div>
        {!embedded ? (
          <div className="flex shrink-0 items-center gap-1">
            {onStop ? (
              <Button
                type="button"
                variant="secondary"
                size="sm"
                data-testid="browser-stop-run"
                disabled={stopDisabled}
                onClick={onStop}
                className="h-7 rounded-full px-2.5 text-[11px]"
              >
                {stopLabel ?? t("Stop Run")}
              </Button>
            ) : null}
            {!modal ? (
              <Button
                type="button"
                variant="ghost"
                size="icon"
                data-testid="browser-toggle-modal"
                aria-label={t("Expand browser panel")}
                title={t("Expand browser panel")}
                onClick={onToggleModal}
                className="size-7 rounded-lg"
              >
                <Maximize2 className="size-3.5" />
              </Button>
            ) : null}
            <Button
              type="button"
              variant="ghost"
              size="icon"
              data-testid="browser-panel-close"
              aria-label={t("Hide browser panel")}
              title={t("Hide browser panel")}
              onClick={onClose}
              className="size-7 rounded-lg"
            >
              <X className="size-3.5" />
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

      {!unavailable ? (
        <footer className="flex shrink-0 flex-wrap items-center gap-2 border-t border-fill-divider px-3.5 py-2.5">
          {locked ? (
            <Button
              type="button"
              data-testid="browser-release"
              disabled={actionPending}
              onClick={() => void onRelease()}
              className="h-8 rounded-lg px-3 text-xs"
            >
              <Hand className="size-3.5" />
              {t("Hand back to Muse")}
            </Button>
          ) : (
            <Button
              type="button"
              variant="primary"
              data-testid="browser-takeover"
              disabled={actionPending || !browser?.available}
              onClick={() => void onTakeover()}
              className="h-8 rounded-lg px-3 text-xs"
            >
              <Hand className="size-3.5" />
              {t("Takeover")}
            </Button>
          )}
          <span
            data-testid="browser-control-hint"
            className="min-w-0 flex-1 truncate text-[10.5px] text-text-tertiary"
          >
            {locked
              ? t("Agent browser tools are locked. Password input stays outside the model context.")
              : t("Read-only live view. Takeover to control mouse, keyboard and IME.")}
          </span>
        </footer>
      ) : null}

      {error ? (
        <p
          role="alert"
          data-testid="browser-error"
          className="shrink-0 border-t border-[color-mix(in_srgb,var(--text-destructive)_25%,transparent)] bg-[color-mix(in_srgb,var(--text-destructive)_10%,transparent)] px-3.5 py-2 text-[11px] text-text-destructive"
        >
          {t(error)}
        </p>
      ) : null}
    </aside>
  );
}
