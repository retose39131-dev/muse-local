import type { FormEvent } from "react";
import { Hand, Keyboard, Maximize2, Minimize2, X } from "lucide-react";
import { useI18n } from "../../lib/i18n";
import { Badge } from "../ui/badge";
import { Button } from "../ui/button";
import { FieldLabel } from "../ui/form-field";
import { IconButton } from "../ui/icon-button";
import { Input } from "../ui/input";
import { Spinner } from "../ui/spinner";

export interface LiveBrowserToolbarProps {
  title: string;
  host: string | null;
  subtitle: string;
  pageTitle: string;
  pageUrl: string;
  embedded: boolean;
  modal: boolean;
  locked: boolean;
  unavailable: boolean;
  canTakeover: boolean;
  actionPending: boolean;
  onToggleModal: () => void;
  onClose: () => void;
  onTakeover: () => void | Promise<boolean>;
  onRelease: () => void | Promise<boolean>;
  onStop?: () => void;
  stopLabel?: string;
  stopDisabled?: boolean;
}

export function LiveBrowserToolbar({
  title,
  host,
  subtitle,
  pageTitle,
  pageUrl,
  embedded,
  modal,
  locked,
  unavailable,
  canTakeover,
  actionPending,
  onToggleModal,
  onClose,
  onTakeover,
  onRelease,
  onStop,
  stopLabel,
  stopDisabled = false,
}: LiveBrowserToolbarProps) {
  const { t } = useI18n();
  return (
    <header className="flex shrink-0 items-center gap-3 border-b border-fill-divider px-4 py-3 pt-[max(0.75rem,env(safe-area-inset-top))]">
      <div className="min-w-0 flex-1">
        <div className="flex min-w-0 items-center gap-2">
          <h3
            data-testid="browser-run-context"
            className="truncate text-[14px] font-semibold text-text-primary"
          >
            {title}
          </h3>
          {host ? (
            <Badge
              tone="outline"
              size="sm"
              data-testid="browser-header-host"
              className="max-w-[180px] truncate font-mono"
            >
              {host}
            </Badge>
          ) : null}
        </div>
        <p
          data-testid="browser-run-subtitle"
          className="mt-0.5 truncate text-[11.5px] text-text-secondary"
        >
          {subtitle}
        </p>
        <span data-testid="browser-page-title" className="sr-only">
          {pageTitle}
        </span>
        <span data-testid="browser-page-url" className="sr-only">
          {pageUrl}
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
                aria-busy={actionPending}
                onClick={() => void onRelease()}
                className="h-8 rounded-full px-3 text-[11.5px]"
              >
                {actionPending ? (
                  <Spinner data-icon="inline-start" />
                ) : (
                  <Hand data-icon="inline-start" />
                )}
                {t("Return control to Muse")}
              </Button>
            ) : (
              <Button
                type="button"
                variant="primary"
                size="sm"
                data-testid="browser-takeover"
                disabled={actionPending || !canTakeover}
                aria-busy={actionPending}
                onClick={() => void onTakeover()}
                className="h-8 rounded-full px-3 text-[11.5px]"
              >
                {actionPending ? (
                  <Spinner data-icon="inline-start" />
                ) : (
                  <Hand data-icon="inline-start" />
                )}
                {t("Take control of browser")}
              </Button>
            )
          ) : null}
          {modal ? (
            <IconButton
              icon={Minimize2}
              label={t("Exit fullscreen")}
              testId="browser-exit-fullscreen"
              size={32}
              onClick={onToggleModal}
            />
          ) : (
            <IconButton
              icon={Maximize2}
              label={t("Expand browser panel")}
              testId="browser-toggle-modal"
              size={32}
              onClick={onToggleModal}
            />
          )}
          <IconButton
            icon={X}
            label={t("Hide browser panel")}
            testId="browser-panel-close"
            size={32}
            onClick={onClose}
          />
        </div>
      ) : null}
    </header>
  );
}

export interface LiveBrowserTakeoverBarProps {
  imeText: string;
  onImeTextChange: (value: string) => void;
  onSubmit: (event: FormEvent<HTMLFormElement>) => void;
}

export function LiveBrowserTakeoverBar({
  imeText,
  onImeTextChange,
  onSubmit,
}: LiveBrowserTakeoverBarProps) {
  const { t } = useI18n();
  return (
    <form
      onSubmit={onSubmit}
      data-testid="browser-ime-form"
      className="flex shrink-0 items-center gap-1.5 border-t border-[color-mix(in_srgb,var(--text-warning)_25%,transparent)] bg-[color-mix(in_srgb,var(--text-warning)_10%,transparent)] px-3 py-2"
    >
      <Keyboard className="size-3.5 shrink-0 text-text-warning" />
      <FieldLabel htmlFor="browser-ime-input" className="sr-only">
        {t("Text to paste into the remote browser (supports IME)")}
      </FieldLabel>
      <Input
        id="browser-ime-input"
        data-testid="browser-ime-input"
        value={imeText}
        onChange={(event) => onImeTextChange(event.target.value)}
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
  );
}
