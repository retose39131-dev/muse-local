import type { FormEvent, ReactNode, RefObject } from "react";
import { ArrowUp, Mic, Plus, X } from "lucide-react";
import { cn } from "../../lib/utils";
import { Spinner } from "../ui/spinner";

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
  micLabel?: string;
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
  footer?: ReactNode;
  className?: string;
}

/**
 * Live Muse composer: 768×58 frosted glass pill (white 0.76 + 36px blur),
 * 32px radius, elevation-1, with a 32px attach button and send/mic button.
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
  micLabel,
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
  footer,
  className,
}: ChatComposerProps) {
  const hasText = value.trim().length > 0;
  const handleSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    onSubmit();
  };
  return (
    <form
      data-testid={formTestId}
      data-dragging={dragging ? "true" : "false"}
      onSubmit={handleSubmit}
      onDragEnter={onDragEnter}
      onDragOver={onDragOver}
      onDragLeave={onDragLeave}
      onDrop={onDrop}
      className={cn(
        "rounded-[32px] bg-fill-blur-thick p-3 shadow-elevation-1 backdrop-blur-[36px] transition-colors duration-150 focus-within:shadow-elevation-2",
        dragging &&
          "bg-fill-primary ring-4 ring-[color-mix(in_srgb,var(--accent)_12%,transparent)]",
        className,
      )}
    >
      {topSlot}
      {quote ? (
        <div className="mx-2 mb-1 flex items-center gap-2 rounded-12 bg-fill-secondary-elevated px-2.5 py-1.5 text-caption-1 text-text-secondary">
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
        <button
          type="button"
          data-testid={attachTestId}
          aria-label={attachLabel}
          title={attachLabel}
          disabled={uploading || disabled}
          onClick={onAttach}
          className="inline-flex size-8 shrink-0 items-center justify-center rounded-full text-text-secondary transition-colors duration-150 hover:bg-fill-secondary-elevated hover:text-text-primary disabled:opacity-40"
        >
          <Plus className="size-[18px]" strokeWidth={2} />
        </button>
        <label htmlFor={inputId} className="sr-only">
          {placeholder}
        </label>
        <textarea
          ref={inputRef}
          id={inputId}
          data-testid={inputTestId}
          rows={1}
          value={value}
          disabled={disabled}
          onChange={(event) => onChange(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === "Enter" && !event.shiftKey) {
              event.preventDefault();
              event.currentTarget.form?.requestSubmit();
            }
          }}
          placeholder={placeholder}
          onFocus={onFocus}
          onBlur={onBlur}
          className="muse-scrollbar block max-h-32 min-h-[34px] w-full flex-1 resize-none bg-transparent px-1 py-[5px] text-[15px] leading-6 text-text-primary outline-none placeholder:text-text-tertiary disabled:opacity-70"
        />
        <button
          type="submit"
          data-testid={sendTestId}
          aria-label={hasText ? sendLabel : (micLabel ?? sendLabel)}
          disabled={disabled || uploading || (hasText && sending)}
          className={cn(
            "inline-flex size-8 shrink-0 items-center justify-center rounded-full transition-colors duration-150",
            hasText
              ? "bg-text-primary text-fill-primary hover:bg-fill-inverted disabled:opacity-40"
              : "text-text-secondary hover:bg-fill-secondary-elevated hover:text-text-primary",
          )}
        >
          {sending && hasText ? (
            <Spinner className="size-4" />
          ) : hasText ? (
            <ArrowUp className="size-4" />
          ) : (
            <Mic className="size-4" />
          )}
        </button>
      </div>
      {footer}
    </form>
  );
}
