import type { ReactNode } from "react";
import { cn } from "../../lib/utils";

export interface ConfirmBarProps {
  message: ReactNode;
  confirmLabel: string;
  cancelLabel?: string;
  onConfirm: () => void;
  onCancel: () => void;
  busy?: boolean;
  tone?: "danger" | "default";
  testId?: string;
  className?: string;
}

export function ConfirmBar({
  message,
  confirmLabel,
  cancelLabel = "Cancel",
  onConfirm,
  onCancel,
  busy = false,
  tone = "danger",
  testId,
  className,
}: ConfirmBarProps) {
  return (
    <div
      role="alertdialog"
      aria-label={typeof message === "string" ? message : undefined}
      data-testid={testId}
      className={cn(
        "flex flex-wrap items-center gap-2.5 rounded-16 px-3.5 py-3 text-footnote",
        tone === "danger"
          ? "bg-[color-mix(in_srgb,var(--text-destructive)_8%,transparent)] text-text-destructive"
          : "bg-fill-secondary-elevated text-text-secondary",
        className,
      )}
    >
      <span className="min-w-0 flex-1">{message}</span>
      <div className="flex items-center gap-2">
        <button
          type="button"
          onClick={onCancel}
          disabled={busy}
          className="inline-flex h-8 items-center rounded-full px-3 text-footnote-medium text-text-secondary transition-colors duration-150 hover:bg-fill-secondary-elevated disabled:opacity-50"
        >
          {cancelLabel}
        </button>
        <button
          type="button"
          onClick={onConfirm}
          disabled={busy}
          className={cn(
            "inline-flex h-8 items-center rounded-full px-3.5 text-footnote-medium text-white disabled:opacity-50",
            tone === "danger"
              ? "bg-[var(--text-destructive)] hover:bg-[color-mix(in_srgb,var(--text-destructive)_88%,black)]"
              : "bg-[var(--accent-action)] hover:bg-[color-mix(in_srgb,var(--accent-action)_88%,black)]",
          )}
        >
          {confirmLabel}
        </button>
      </div>
    </div>
  );
}
