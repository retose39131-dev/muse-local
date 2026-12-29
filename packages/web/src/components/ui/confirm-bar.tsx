import type { ReactNode } from "react";
import { cn } from "../../lib/utils";
import { Button } from "./button";
import { Spinner } from "./spinner";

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
        <Button
          type="button"
          variant="ghost"
          size="sm"
          onClick={onCancel}
          disabled={busy}
          className="rounded-full"
        >
          {cancelLabel}
        </Button>
        <Button
          type="button"
          variant={tone === "danger" ? "destructive" : "default"}
          size="sm"
          onClick={onConfirm}
          disabled={busy}
          aria-busy={busy}
          className="rounded-full"
        >
          {busy ? <Spinner data-icon="inline-start" /> : null}
          {confirmLabel}
        </Button>
      </div>
    </div>
  );
}
