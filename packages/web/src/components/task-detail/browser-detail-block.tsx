import { Globe } from "lucide-react";
import type { RunDetailResponse, RunStepDetailDto } from "@muse/shared";
import { cn } from "../../lib/utils";
import { LiveBrowserPanel } from "../views/live-browser-panel";
import { Badge } from "../ui/badge";
import { Button } from "../ui/button";

export function BrowserDetailBlock({
  detail,
  detailStep,
  browserBusy,
  browserError,
  onTakeover,
  onRelease,
  t,
}: {
  detail: RunDetailResponse;
  detailStep: RunStepDetailDto | null;
  browserBusy: boolean;
  browserError: string | null;
  onTakeover: () => void;
  onRelease: () => void;
  t: (text: string, vars?: Record<string, string | number>) => string;
}) {
  const browser = detail.browser;
  const snapshot = detailStep?.browserSnapshot ?? null;
  if (!browser && !snapshot) {
    return (
      <p className="rounded-xl border border-dashed border-fill-divider px-3.5 py-4 text-[12px] text-text-tertiary">
        {t("This step did not use the Live Browser.")}
      </p>
    );
  }
  return (
    <div data-testid="task-browser-block">
      <div className="flex flex-wrap items-center gap-2">
        <h4 className="text-[12.5px] font-semibold text-text-primary">
          {t("Live Browser")}
        </h4>
        <Badge
          data-testid="task-browser-mode"
          tone={browser?.takeoverLocked ? "warning" : "success"}
          framed
          className="gap-1 px-2 py-0.5 text-[10.5px]"
        >
          <span
            className={cn(
              "size-1.5 rounded-full",
              browser?.takeoverLocked ? "bg-text-warning" : "bg-text-success",
            )}
          />
          {browser?.takeoverLocked ? t("Takeover active") : t("View only")}
        </Badge>
        {browser ? (
          <div className="ml-auto flex items-center gap-2">
            {browser.takeoverLocked ? (
              <Button
                type="button"
                size="sm"
                data-testid="task-browser-release"
                disabled={browserBusy}
                onClick={onRelease}
                className="h-8 rounded-xl px-3 text-[11.5px]"
              >
                {t("Hand back to Muse")}
              </Button>
            ) : (
              <Button
                type="button"
                size="sm"
                data-testid="task-browser-takeover"
                disabled={browserBusy || !browser.available}
                onClick={onTakeover}
                className="h-8 rounded-xl px-3 text-[11.5px]"
              >
                {t("Takeover")}
              </Button>
            )}
          </div>
        ) : null}
      </div>
      {browser?.available ? (
        <div className="mt-3 overflow-hidden rounded-2xl border border-fill-divider bg-bg-secondary">
          <LiveBrowserPanel
            browser={browser}
            modal={false}
            embedded
            actionPending={browserBusy}
            error={browserError}
            onToggleModal={() => undefined}
            onClose={() => undefined}
            onTakeover={async () => {
              onTakeover();
              return true;
            }}
            onRelease={async () => {
              onRelease();
              return true;
            }}
          />
        </div>
      ) : (
        <div className="mt-3 rounded-2xl border border-fill-divider bg-bg-secondary p-4">
          <div className="flex items-center gap-2 text-[12.5px] font-medium text-text-primary">
            <Globe className="size-4 text-text-tertiary" />
            {snapshot?.title ?? browser?.title ?? t("No active page")}
          </div>
          <p className="mt-1 break-all font-mono text-[11px] text-text-tertiary">
            {snapshot?.url ?? browser?.url ?? "about:blank"}
          </p>
          {snapshot?.text ? (
            <pre className="muse-scrollbar mt-3 max-h-48 overflow-auto whitespace-pre-wrap rounded-xl border border-fill-divider bg-fill-primary px-3 py-2.5 font-sans text-[12px] leading-5 text-text-secondary">
              {snapshot.text}
            </pre>
          ) : null}
          {!browser?.available ? (
            <p className="mt-2 text-[11.5px] text-text-tertiary">
              {t("Live Browser unavailable")}
            </p>
          ) : null}
        </div>
      )}
      {browserError ? (
        <p className="mt-2 text-[11.5px] text-text-destructive">{browserError}</p>
      ) : null}
    </div>
  );
}

