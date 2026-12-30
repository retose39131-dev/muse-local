import { useEffect, useState, type FormEvent } from "react";
import { AlertBanner } from "../ui/alert-banner";
import { Button } from "../ui/button";
import { DialogHeader } from "../ui/dialog-header";
import { Field, FieldGroup, FieldLabel } from "../ui/form-field";
import { Input } from "../ui/input";
import { ModalDialog } from "../ui/modal-dialog";
import { Textarea } from "../ui/textarea";
import { cn } from "../../lib/utils";

export interface GoalQuickStartValues {
  title: string;
  description: string;
  checkInCron: string;
}

export interface GoalQuickStartLabels {
  close: string;
  prompt: string;
  goalTitle: string;
  goalTitlePlaceholder: string;
  description: string;
  descriptionPlaceholder: string;
  checkInCron: string;
  checkInCronPlaceholder: string;
  advanced: string;
  advancedHide: string;
  start: string;
  cancel: string;
}

export interface GoalQuickStartDialogProps {
  open: boolean;
  title: string;
  values: GoalQuickStartValues;
  onChange: (next: GoalQuickStartValues) => void;
  onSubmit: (event: FormEvent<HTMLFormElement>) => void;
  onCancel: () => void;
  busy?: boolean;
  error?: string | null;
  labels: GoalQuickStartLabels;
}

/**
 * Live-matched 420×210 quick-start dialog for creating a Goal from a category
 * row. Power users can expand the optional plan and Cron fields.
 */
export function GoalQuickStartDialog({
  open,
  title,
  values,
  onChange,
  onSubmit,
  onCancel,
  busy = false,
  error = null,
  labels,
}: GoalQuickStartDialogProps) {
  const [advancedOpen, setAdvancedOpen] = useState(false);
  useEffect(() => {
    if (open) setAdvancedOpen(false);
  }, [open]);
  if (!open) return null;
  return (
    <ModalDialog
      title={title}
      size="sm"
      onClose={onCancel}
      testId="goal-quick-start-dialog"
      panelClassName={cn(
        "box-border w-[420px] max-w-[420px] p-5",
        advancedOpen || error ? "min-h-[210px]" : "h-[210px]",
      )}
    >
      <form
        data-testid="goal-quick-form"
        onSubmit={onSubmit}
        className="flex h-full min-h-0 flex-col gap-2"
      >
        <DialogHeader
          title={title}
          closeLabel={labels.close}
          onClose={onCancel}
          closeTestId="goal-quick-close"
          className="h-6 shrink-0"
        />
        <p className="shrink-0 truncate text-caption-1 text-text-secondary">
          {labels.prompt}
        </p>
        <div className="muse-scrollbar min-h-0 flex-1 overflow-y-auto">
          <FieldGroup className="gap-2">
            <Field className="gap-1">
              <FieldLabel
                htmlFor="goal-quick-title"
                className="text-caption-1 text-text-secondary"
              >
                {labels.goalTitle}
              </FieldLabel>
              <Input
                id="goal-quick-title"
                data-testid="goal-quick-title-input"
                value={values.title}
                maxLength={200}
                disabled={busy}
                onChange={(event) =>
                  onChange({ ...values, title: event.target.value })
                }
                placeholder={labels.goalTitlePlaceholder}
              />
            </Field>
            {advancedOpen ? (
              <>
                <Field className="gap-1">
                  <FieldLabel
                    htmlFor="goal-quick-description"
                    className="text-caption-1 text-text-secondary"
                  >
                    {labels.description}
                  </FieldLabel>
                  <Textarea
                    id="goal-quick-description"
                    data-testid="goal-quick-description-input"
                    rows={2}
                    value={values.description}
                    disabled={busy}
                    onChange={(event) =>
                      onChange({ ...values, description: event.target.value })
                    }
                    placeholder={labels.descriptionPlaceholder}
                    className="min-h-[52px]"
                  />
                </Field>
                <Field className="gap-1">
                  <FieldLabel
                    htmlFor="goal-quick-cron"
                    className="text-caption-1 text-text-secondary"
                  >
                    {labels.checkInCron}
                  </FieldLabel>
                  <Input
                    id="goal-quick-cron"
                    data-testid="goal-quick-cron-input"
                    value={values.checkInCron}
                    disabled={busy}
                    onChange={(event) =>
                      onChange({ ...values, checkInCron: event.target.value })
                    }
                    placeholder={labels.checkInCronPlaceholder}
                    className="font-mono text-footnote"
                  />
                </Field>
              </>
            ) : null}
          </FieldGroup>
        </div>
        {error ? (
          <AlertBanner
            tone="error"
            testId="goal-quick-error"
            className="shrink-0 py-1.5 text-caption-1"
          >
            {error}
          </AlertBanner>
        ) : null}
        <div className="flex shrink-0 items-center gap-2">
          <Button
            type="button"
            variant="link"
            size="sm"
            data-testid="goal-quick-advanced-toggle"
            aria-expanded={advancedOpen}
            onClick={() => setAdvancedOpen((current) => !current)}
            className="mr-auto h-8 min-w-0 truncate px-0 text-caption-1"
          >
            {advancedOpen ? labels.advancedHide : labels.advanced}
          </Button>
          <Button
            type="button"
            variant="secondary"
            size="sm"
            data-testid="goal-quick-cancel"
            onClick={onCancel}
            className="h-9"
          >
            {labels.cancel}
          </Button>
          <Button
            type="submit"
            size="sm"
            data-testid="goal-quick-submit"
            disabled={busy}
            className="h-9"
          >
            {labels.start}
          </Button>
        </div>
      </form>
    </ModalDialog>
  );
}
