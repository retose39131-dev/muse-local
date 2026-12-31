import type { FormEvent, ReactNode, RefObject } from "react";
import { ArrowUp, Plus, Square, X } from "lucide-react";
import { cn } from "../../lib/utils";
import { useAutogrowTextarea } from "../../hooks/use-autogrow-textarea";
import { IconButton } from "../ui/icon-button";
import { Spinner } from "../ui/spinner";

export interface SlashMenuBinding {
  open: boolean;
  itemCount: number;
  activeIndex: number;
  onActiveIndexChange: (index: number) => void;
  onSelect: (index: number) => void;
  onDismiss: () => void;
}

export interface ChatComposerProps {
  value: string;
  onChange: (value: string) => void;
  onSubmit: () => void;
  placeholder: string;
  disabled?: boolean;
  sending?: boolean;
  uploading?: boolean;
  inputId?: string;
  inputTestId?: string;
  formTestId?: string;
  attachLabel: string;
  attachTestId?: string;
  onAttach?: () => void;
  sendLabel: string;
  sendTestId?: string;
  running?: boolean;
  onStop?: () => void;
  stopLabel?: string;
  stopTestId?: string;
  onFocus?: () => void;
  onBlur?: () => void;
  inputRef?: RefObject<HTMLTextAreaElement | null>;
  dragging?: boolean;
  onDragEnter?: (event: React.DragEvent<HTMLFormElement>) => void;
  onDragOver?: (event: React.DragEvent<HTMLFormElement>) => void;
  onDragLeave?: (event: React.DragEvent<HTMLFormElement>) => void;
  onDrop?: (event: React.DragEvent<HTMLFormElement>) => void;
  quote?: { label: string; dismissLabel: string; onDismiss: () => void } | null;
  topSlot?: ReactNode;
  menuOverlay?: ReactNode;
  slashMenu?: SlashMenuBinding;
  footer?: ReactNode;
  className?: string;
}

/**
 * Live Muse composer: 768×58 frosted glass pill (white 0.76 + 36px blur),
 * 32px radius, elevation-1, with a 32px attach button and send/stop button.
 * Text input only — there is no voice capture.
 */
export function ChatComposer({
  value,
  onChange,
  onSubmit,
  placeholder,
  disabled = false,
  sending = false,
  uploading = false,
  inputId,
  inputTestId = "chat-composer",
  formTestId = "chat-composer-form",
  attachLabel,
  attachTestId = "attach-files",
  onAttach,
  sendLabel,
  sendTestId = "send-message",
  running = false,
  onStop,
  stopLabel = "Stop Run",
  stopTestId = "composer-stop-run",
  onFocus,
  onBlur,
  inputRef,
  dragging = false,
  onDragEnter,
  onDragOver,
  onDragLeave,
  onDrop,
  quote,
  topSlot,
  menuOverlay,
  slashMenu,
  footer,
  className,
}: ChatComposerProps) {
  const hasText = value.trim().length > 0;
  const canSend = hasText && !disabled && !uploading && !sending;
  const { textareaRef, composingRef, onCompositionStart, onCompositionEnd } =
    useAutogrowTextarea({ value, inputRef });
  const handleSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!canSend) return;
    const form = event.currentTarget;
    onSubmit();
    const textarea = form.querySelector("textarea");
    const active = document.activeElement;
    if (
      textarea &&
      !textarea.disabled &&
      (!active ||
        active === document.body ||
        active === document.documentElement ||
        form.contains(active))
    ) {
      textarea.focus({ preventScroll: true });
    }
  };
  return (
    <form
      data-testid={formTestId}
      data-dragging={dragging ? "true" : "false"}
      onSubmit={handleSubmit}
      onFocus={onFocus ? () => onFocus() : undefined}
      onBlur={
        onBlur
          ? (event) => {
              const next = event.relatedTarget as Node | null;
              if (!event.currentTarget.contains(next)) onBlur();
            }
          : undefined
      }
      onDragEnter={onDragEnter}
      onDragOver={onDragOver}
      onDragLeave={onDragLeave}
      onDrop={onDrop}
      className={cn(
        "relative rounded-32 bg-fill-blur-thick p-3 shadow-elevation-1 backdrop-blur-[36px] transition-colors duration-150 focus-within:shadow-elevation-2",
        dragging &&
          "bg-fill-primary ring-4 ring-[color-mix(in_srgb,var(--accent)_12%,transparent)]",
        className,
      )}
    >
      {menuOverlay}
      {topSlot}
      {quote ? (
        <div
          data-testid="composer-quote"
          className="mx-2 mb-1 flex items-center gap-2 rounded-12 bg-fill-secondary-elevated px-2.5 py-1.5 text-caption-1 text-text-secondary"
        >
          <span className="min-w-0 flex-1 truncate">{quote.label}</span>
          <button
            type="button"
            aria-label={quote.dismissLabel}
            onClick={quote.onDismiss}
            className="inline-flex size-5 items-center justify-center rounded-full hover:bg-fill-secondary-elevated-hover"
          >
            <X className="size-3" />
          </button>
        </div>
      ) : null}
      <div className="flex items-end gap-1.5">
        <IconButton
          icon={Plus}
          label={attachLabel}
          size={32}
          variant="plain"
          testId={attachTestId}
          disabled={uploading || disabled || sending}
          onClick={onAttach}
        />
        <label htmlFor={inputId} className="sr-only">
          {placeholder}
        </label>
        <textarea
          ref={textareaRef}
          id={inputId}
          data-testid={inputTestId}
          rows={1}
          value={value}
          disabled={disabled}
          onChange={(event) => onChange(event.target.value)}
          onCompositionStart={onCompositionStart}
          onCompositionEnd={onCompositionEnd}
          onKeyDown={(event) => {
            const composing =
              composingRef.current ||
              event.nativeEvent.isComposing ||
              event.keyCode === 229;
            if (
              !composing &&
              slashMenu?.open &&
              slashMenu.itemCount > 0
            ) {
              if (event.key === "ArrowDown") {
                event.preventDefault();
                slashMenu.onActiveIndexChange(
                  (slashMenu.activeIndex + 1) % slashMenu.itemCount,
                );
                return;
              }
              if (event.key === "ArrowUp") {
                event.preventDefault();
                slashMenu.onActiveIndexChange(
                  (slashMenu.activeIndex - 1 + slashMenu.itemCount) %
                    slashMenu.itemCount,
                );
                return;
              }
              if (event.key === "Enter" || event.key === "Tab") {
                event.preventDefault();
                slashMenu.onSelect(slashMenu.activeIndex);
                return;
              }
              if (event.key === "Escape") {
                event.preventDefault();
                event.stopPropagation();
                slashMenu.onDismiss();
                return;
              }
            }
            if (event.key === "Enter" && !event.shiftKey && !composing) {
              event.preventDefault();
              event.currentTarget.form?.requestSubmit();
            }
          }}
          placeholder={placeholder}
          className="muse-scrollbar block max-h-32 min-h-[34px] w-full flex-1 resize-none bg-transparent px-1 py-[5px] text-subheadline-large leading-6! text-text-primary outline-none placeholder:text-text-tertiary disabled:opacity-70"
        />
        {running && onStop ? (
          <button
            type="button"
            data-testid={stopTestId}
            aria-label={stopLabel}
            title={stopLabel}
            onClick={onStop}
            className="inline-flex size-8 shrink-0 items-center justify-center rounded-full bg-fill-secondary-elevated text-text-primary transition-colors duration-150 hover:bg-fill-secondary-elevated-hover"
          >
            <Square className="size-3.5 fill-current" />
          </button>
        ) : null}
        <button
          type="submit"
          data-testid={sendTestId}
          aria-label={sendLabel}
          title={sendLabel}
          disabled={!canSend}
          onMouseDown={(event) => event.preventDefault()}
          className={cn(
            "inline-flex size-8 shrink-0 items-center justify-center rounded-full transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/50 disabled:cursor-not-allowed",
            hasText
              ? "bg-text-primary text-fill-primary hover:bg-fill-inverted disabled:opacity-40"
              : "bg-fill-secondary-elevated text-text-tertiary disabled:opacity-60",
          )}
        >
          {sending && hasText ? (
            <Spinner />
          ) : (
            <ArrowUp className="size-4" strokeWidth={2.2} aria-hidden="true" />
          )}
        </button>
      </div>
      {footer}
    </form>
  );
}
