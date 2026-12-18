import { useEffect, useRef, useState, type FormEvent } from "react";
import type RFBType from "@novnc/novnc";
import {
  Globe,
  Hand,
  Keyboard,
  Maximize2,
  Minimize2,
  Monitor,
  X,
} from "lucide-react";
import type { BrowserStateDto } from "@muse/shared";
import { useI18n } from "../../lib/i18n";
import { cn } from "../../lib/utils";
import { Button } from "../ui/button";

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
}

type VncStatus = "connecting" | "connected" | "disconnected";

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
}: LiveBrowserPanelProps) {
  const { t } = useI18n();
  const targetRef = useRef<HTMLDivElement>(null);
  const rfbRef = useRef<RFBType | null>(null);
  const [vncStatus, setVncStatus] = useState<VncStatus>("connecting");
  const [reconnectNonce, setReconnectNonce] = useState(0);
  const [imeText, setImeText] = useState("");
  const locked = browser?.takeoverLocked ?? false;
  const vncPath = browser?.vncPath ?? "/api/browser/vnc";

  useEffect(() => {
    const target = targetRef.current;
    if (!target) return;
    let cancelled = false;
    setVncStatus("connecting");
    target.innerHTML = "";
    const protocol = window.location.protocol === "https:" ? "wss" : "ws";
    const url = `${protocol}://${window.location.host}${vncPath}`;

    void import("@novnc/novnc")
      .then(({ default: RFB }) => {
        if (cancelled) return;
        const rfb = new RFB(target, url, {
          credentials: {},
          wsProtocols: ["binary"],
        });
        rfb.viewOnly = !locked;
        rfb.scaleViewport = true;
        rfb.resizeSession = false;
        rfb.focusOnClick = true;
        rfb.addEventListener("connect", () => {
          if (!cancelled) setVncStatus("connected");
        });
        rfb.addEventListener("disconnect", () => {
          if (!cancelled) setVncStatus("disconnected");
        });
        rfb.addEventListener("securityfailure", () => {
          if (!cancelled) setVncStatus("disconnected");
        });
        rfbRef.current = rfb;
      })
      .catch(() => {
        if (!cancelled) setVncStatus("disconnected");
      });

    return () => {
      cancelled = true;
      const rfb = rfbRef.current;
      rfbRef.current = null;
      if (rfb) {
        try {
          rfb.disconnect();
        } catch {
          // Ignore disconnect failures while unmounting.
        }
      }
    };
    // Reconnect only when the panel path or explicit retry changes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [vncPath, reconnectNonce]);

  useEffect(() => {
    if (rfbRef.current) {
      rfbRef.current.viewOnly = !locked;
    }
  }, [locked]);

  const handleImeSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const text = imeText.trim();
    if (!text || !locked) return;
    try {
      rfbRef.current?.clipboardPasteFrom(text);
      setImeText("");
    } catch {
      // Ignore clipboard relay failures if VNC is still connecting.
    }
  };

  return (
    <aside
      data-testid="browser-panel"
      data-mode={embedded ? "embedded" : modal ? "modal" : "docked"}
      data-takeover={locked ? "true" : "false"}
      data-vnc-status={vncStatus}
      aria-label={t("Live Browser")}
      className={cn(
        "flex flex-col overflow-hidden border-[#e8eaed] bg-white/95 text-[#111827] backdrop-blur-xl dark:border-white/[0.08] dark:bg-zinc-950/95 dark:text-zinc-50",
        embedded
          ? "relative h-[340px] w-full"
          : cn(
              "shadow-[0_24px_70px_-24px_rgba(24,24,27,0.35)] dark:shadow-[0_24px_70px_-24px_rgba(0,0,0,0.8)]",
              modal
                ? "fixed inset-0 z-50 h-dvh w-screen border-0 shadow-none"
                : "fixed inset-x-0 bottom-0 z-30 h-[58dvh] rounded-t-3xl border-t xl:sticky xl:top-28 xl:z-auto xl:mt-28 xl:h-[calc(100dvh-8rem)] xl:w-[420px] xl:shrink-0 xl:self-start xl:rounded-none xl:border-l xl:border-t-0 xl:shadow-none",
            ),
      )}
    >
      <header className="flex shrink-0 items-start gap-2 border-b border-[#eceef1] px-3.5 py-2.5 pt-[max(0.625rem,env(safe-area-inset-top))] dark:border-white/[0.07]">
        <span className="mt-0.5 inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-[#111827] text-white dark:bg-white dark:text-zinc-950">
          <Monitor className="h-3.5 w-3.5" />
        </span>
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-2">
            <h3 className="text-[13px] font-semibold text-[#111827] dark:text-white">
              {t("Live Browser")}
            </h3>
            <span
              data-testid="browser-mode-badge"
              className={cn(
                "inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[10px] font-semibold",
                locked
                  ? "border-amber-200 bg-amber-50 text-amber-700 dark:border-amber-500/30 dark:bg-amber-500/10 dark:text-amber-300"
                  : "border-emerald-200 bg-emerald-50 text-emerald-700 dark:border-emerald-500/20 dark:bg-emerald-500/10 dark:text-emerald-300",
              )}
            >
              <span
                className={cn(
                  "h-1.5 w-1.5 rounded-full",
                  locked ? "bg-amber-500" : "bg-emerald-500",
                )}
              />
              {locked ? t("Takeover active") : t("View only")}
            </span>
          </div>
          <p
            data-testid="browser-page-title"
            className="mt-1 truncate text-[12px] font-medium text-zinc-700 dark:text-zinc-200"
          >
            {browser?.title || t("No active page")}
          </p>
          <p
            data-testid="browser-page-url"
            className="mt-0.5 flex items-center gap-1 truncate font-mono text-[10.5px] text-zinc-400 dark:text-zinc-500"
            title={browser?.url || ""}
          >
            <Globe className="h-3 w-3 shrink-0" />
            <span className="truncate">{browser?.url || "about:blank"}</span>
          </p>
        </div>
        {!embedded ? (
          <div className="flex shrink-0 items-center gap-1">
            <Button
              type="button"
              variant="ghost"
              size="icon"
              data-testid="browser-toggle-modal"
              aria-label={modal ? t("Dock browser panel") : t("Expand browser panel")}
              title={modal ? t("Dock browser panel") : t("Expand browser panel")}
              onClick={onToggleModal}
              className="h-7 w-7 rounded-lg"
            >
              {modal ? (
                <Minimize2 className="h-3.5 w-3.5" />
              ) : (
                <Maximize2 className="h-3.5 w-3.5" />
              )}
            </Button>
            <Button
              type="button"
              variant="ghost"
              size="icon"
              data-testid="browser-panel-close"
              aria-label={t("Hide browser panel")}
              title={t("Hide browser panel")}
              onClick={onClose}
              className="h-7 w-7 rounded-lg"
            >
              <X className="h-3.5 w-3.5" />
            </Button>
          </div>
        ) : null}
      </header>

      <div className="relative min-h-0 flex-1 bg-zinc-950">
        <div
          ref={targetRef}
          data-testid="browser-vnc-viewport"
          className="h-full w-full"
        />
        {vncStatus !== "connected" ? (
          <div
            data-testid="browser-vnc-status"
            data-state={vncStatus}
            className="absolute inset-0 flex flex-col items-center justify-center gap-2 bg-zinc-950/85 px-5 text-center text-[12px] text-zinc-300"
          >
            {vncStatus === "connecting" ? (
              <>
                <span className="h-4 w-4 animate-spin rounded-full border-2 border-zinc-600 border-t-zinc-100" />
                {t("Connecting to Sandbox live display…")}
              </>
            ) : (
              <>
                <Monitor className="h-5 w-5 text-zinc-500" />
                <span>{t("Live VNC stream is not available right now.")}</span>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  data-testid="browser-vnc-retry"
                  onClick={() => setReconnectNonce((value) => value + 1)}
                  className="border-white/15 bg-white/5 text-zinc-100 hover:bg-white/10"
                >
                  {t("Reconnect")}
                </Button>
              </>
            )}
          </div>
        ) : null}
      </div>

      {locked ? (
        <form
          onSubmit={handleImeSubmit}
          data-testid="browser-ime-form"
          className="flex shrink-0 items-center gap-1.5 border-t border-amber-200/70 bg-amber-50/70 px-3 py-2 dark:border-white/[0.07] dark:bg-amber-500/[0.06]"
        >
          <Keyboard className="h-3.5 w-3.5 shrink-0 text-amber-600 dark:text-amber-300" />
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
            className="h-7 min-w-0 flex-1 rounded-lg border border-amber-200/80 bg-white/80 px-2 text-[11.5px] text-zinc-800 outline-none placeholder:text-amber-700/50 focus:border-amber-400 dark:border-amber-500/20 dark:bg-black/20 dark:text-zinc-100 dark:placeholder:text-amber-200/40"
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

      <footer className="flex shrink-0 flex-wrap items-center gap-2 border-t border-[#eceef1] px-3.5 py-2.5 dark:border-white/[0.07]">
        {locked ? (
          <Button
            type="button"
            data-testid="browser-release"
            disabled={actionPending}
            onClick={() => void onRelease()}
            className="h-8 rounded-lg px-3 text-xs"
          >
            <Hand className="h-3.5 w-3.5" />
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
            <Hand className="h-3.5 w-3.5" />
            {t("Takeover")}
          </Button>
        )}
        <span
          data-testid="browser-control-hint"
          className="min-w-0 flex-1 truncate text-[10.5px] text-zinc-400 dark:text-zinc-500"
        >
          {locked
            ? t("Agent browser tools are locked. Password input stays outside the model context.")
            : t("Read-only live view. Takeover to control mouse, keyboard and IME.")}
        </span>
      </footer>

      {error ? (
        <p
          role="alert"
          data-testid="browser-error"
          className="shrink-0 border-t border-red-200 bg-red-50 px-3.5 py-2 text-[11px] text-red-700 dark:border-red-500/20 dark:bg-red-500/10 dark:text-red-300"
        >
          {t(error)}
        </p>
      ) : null}
    </aside>
  );
}
