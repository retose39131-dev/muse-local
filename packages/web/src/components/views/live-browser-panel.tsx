import { Monitor } from "lucide-react";
import type { BrowserStateDto } from "@muse/shared";
import { useLiveBrowser } from "../../hooks/use-live-browser";
import { browserAvailability, browserHost, browserIsAvailable } from "../../lib/browser-activity";
import { useI18n } from "../../lib/i18n";
import { cn } from "../../lib/utils";
import { BrowserAvailabilityNotice } from "../common/browser-availability-notice";
import {
  LiveBrowserTakeoverBar,
  LiveBrowserToolbar,
} from "../common/live-browser-toolbar";
import { AlertBanner } from "../ui/alert-banner";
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
      <LiveBrowserToolbar
        title={displayTitle}
        host={resolvedHost}
        subtitle={displaySubtitle}
        pageTitle={browser?.title || t("No active page")}
        pageUrl={browser?.url || "about:blank"}
        embedded={embedded}
        modal={modal}
        locked={locked}
        unavailable={unavailable}
        canTakeover={Boolean(browser?.available)}
        actionPending={actionPending}
        onToggleModal={onToggleModal}
        onClose={onClose}
        onTakeover={onTakeover}
        onRelease={onRelease}
        onStop={onStop}
        stopLabel={stopLabel}
        stopDisabled={stopDisabled}
      />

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
        <LiveBrowserTakeoverBar
          imeText={imeText}
          onImeTextChange={setImeText}
          onSubmit={handleImeSubmit}
        />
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
