import { X } from "lucide-react";
import { Field, FieldGroup, FieldLabel } from "../ui/form-field";
import { ModalDialog } from "../ui/modal-dialog";
import { Textarea } from "../ui/textarea";
import { Button } from "../ui/button";

export interface FeedGuidanceDialogProps {
  open: boolean;
  title: string;
  description: string;
  value: string;
  onChange: (value: string) => void;
  onCancel: () => void;
  onSave: () => void;
  cancelLabel: string;
  saveLabel: string;
  saving?: boolean;
}

export function FeedGuidanceDialog({
  open,
  title,
  description,
  value,
  onChange,
  onCancel,
  onSave,
  cancelLabel,
  saveLabel,
  saving = false,
}: FeedGuidanceDialogProps) {
  if (!open) return null;
  return (
    <ModalDialog
      title={title}
      size="md"
      onClose={onCancel}
      testId="feed-guidance-dialog"
      panelClassName="max-w-[512px] p-6"
    >
      <button
        type="button"
        data-testid="feed-prompt-cancel"
        aria-label={cancelLabel}
        onClick={onCancel}
        className="absolute right-4 top-4 inline-flex size-7 items-center justify-center rounded-full bg-fill-blur-thick text-text-secondary shadow-elevation-1 backdrop-blur-[36px] hover:text-text-primary"
      >
        <X className="size-4" />
      </button>
      <h2 className="text-title-3-emphasized text-text-primary">{title}</h2>
      <p className="mt-2 text-body-muse text-text-secondary">{description}</p>
      <FieldGroup className="mt-4">
        <Field>
          <FieldLabel className="sr-only">{title}</FieldLabel>
          <Textarea
            data-testid="feed-prompt-input"
            value={value}
            onChange={(event) => onChange(event.target.value)}
            rows={9}
            className="min-h-[260px] w-full resize-none"
          />
        </Field>
      </FieldGroup>
      <div className="mt-4 flex items-center gap-3">
        <Button
          type="button"
          variant="secondary"
          onClick={onCancel}
          className="h-9 flex-1"
        >
          {cancelLabel}
        </Button>
        <Button
          type="button"
          data-testid="feed-prompt-save"
          disabled={saving}
          onClick={onSave}
          className="h-9 flex-1"
        >
          {saveLabel}
        </Button>
      </div>
    </ModalDialog>
  );
}
