import type { ReactNode } from "react";
import { ModalDialog } from "./modal-dialog";
import { Button } from "./button";
import { Spinner } from "./spinner";

export interface ConfirmDialogProps {
  open: boolean;
  title: string;
  description?: ReactNode;
  confirmLabel: string;
  cancelLabel?: string;
  confirmIcon?: ReactNode;
  confirmDisabled?: boolean;
  busy?: boolean;
  tone?: "danger" | "default";
  onConfirm: () => void;
  onCancel: () => void;
  testId?: string;
  confirmTestId?: string;
  cancelTestId?: string;
}

/**
 * Shared confirmation dialog for destructive or irreversible actions.
 */
export function ConfirmDialog({
  open,
  title,
  description,
  confirmLabel,
  cancelLabel = "Cancel",
  confirmIcon,
  confirmDisabled = false,
  busy = false,
  tone = "danger",
  onConfirm,
  onCancel,
  testId = "confirm-dialog",
  confirmTestId,
  cancelTestId,
}: ConfirmDialogProps) {
  if (!open) return null;
  return (
    <ModalDialog
      title={title}
      size="sm"
      closeOnEscape={!busy}
      closeOnBackdrop={!busy}
      onClose={() => {
        if (busy) return;
        onCancel();
      }}
      testId={testId}
      panelClassName="p-5"
    >
      <p className="text-body-emphasized text-text-primary">{title}</p>
      {description ? (
        <div className="mt-2 text-subheadline text-text-secondary">{description}</div>
      ) : null}
      <div className="mt-4 flex justify-end gap-2">
        <Button
          type="button"
          variant="secondary"
          data-testid={cancelTestId ?? `${testId}-cancel`}
          disabled={busy}
          onClick={onCancel}
        >
          {cancelLabel}
        </Button>
        <Button
          type="button"
          variant={tone === "danger" ? "danger" : "primary"}
          data-testid={confirmTestId ?? `${testId}-confirm`}
          aria-busy={busy}
          disabled={busy || confirmDisabled}
          onClick={onConfirm}
        >
          {busy ? <Spinner data-icon="inline-start" /> : confirmIcon}
          {confirmLabel}
        </Button>
      </div>
    </ModalDialog>
  );
}
