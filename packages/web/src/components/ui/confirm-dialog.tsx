import type { ReactNode } from "react";
import { ModalDialog } from "./modal-dialog";
import { Button } from "./button";

export interface ConfirmDialogProps {
  open: boolean;
  title: string;
  description?: ReactNode;
  confirmLabel: string;
  cancelLabel?: string;
  busy?: boolean;
  tone?: "danger" | "default";
  onConfirm: () => void;
  onCancel: () => void;
  testId?: string;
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
  busy = false,
  tone = "danger",
  onConfirm,
  onCancel,
  testId = "confirm-dialog",
}: ConfirmDialogProps) {
  if (!open) return null;
  return (
    <ModalDialog
      title={title}
      size="sm"
      onClose={onCancel}
      testId={testId}
      panelClassName="p-5"
    >
      <p className="text-body-emphasized text-text-primary">{title}</p>
      {description ? (
        <p className="mt-2 text-subheadline text-text-secondary">{description}</p>
      ) : null}
      <div className="mt-4 flex justify-end gap-2">
        <Button
          type="button"
          variant="secondary"
          data-testid={`${testId}-cancel`}
          disabled={busy}
          onClick={onCancel}
        >
          {cancelLabel}
        </Button>
        <Button
          type="button"
          variant={tone === "danger" ? "danger" : "primary"}
          data-testid={`${testId}-confirm`}
          disabled={busy}
          onClick={onConfirm}
        >
          {confirmLabel}
        </Button>
      </div>
    </ModalDialog>
  );
}
