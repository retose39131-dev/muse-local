import type { FormEvent } from "react";
import type {
  GoalCategory,
  GoalKind,
  RoutineDto,
} from "@muse/shared";
import { Button } from "../ui/button";
import { Checkbox } from "../ui/checkbox";
import { Field, FieldGroup, FieldLabel } from "../ui/form-field";
import { Input } from "../ui/input";
import { ModalDialog } from "../ui/modal-dialog";
import { Select } from "../ui/select";
import { Textarea } from "../ui/textarea";

export interface GoalFormValues {
  id: string | null;
  title: string;
  description: string;
  kind: GoalKind;
  category: GoalCategory;
  checkInCron: string;
  routineId: string;
  createRoutine: boolean;
}

export interface GoalCreateDialogProps {
  open: boolean;
  form: GoalFormValues;
  onChange: (next: GoalFormValues) => void;
  onSubmit: (event: FormEvent<HTMLFormElement>) => void;
  onCancel: () => void;
  routines: RoutineDto[];
  busy: boolean;
  categoryOptions: Array<{ value: GoalCategory; label: string }>;
  labels: {
    title: string;
    close: string;
    goalTitle: string;
    goalTitlePlaceholder: string;
    description: string;
    descriptionPlaceholder: string;
    type: string;
    tracking: string;
    longTerm: string;
    category: string;
    checkInCron: string;
    linkedRoutine: string;
    none: string;
    createRoutine: string;
    submit: string;
    cancel: string;
  };
}

/**
 * 420px Muse create/edit goal dialog. Keeps the full goal form (including
 * tracking cron and linked routine) while matching the compact live shell.
 */
export function GoalCreateDialog({
  open,
  form,
  onChange,
  onSubmit,
  onCancel,
  routines,
  busy,
  categoryOptions,
  labels,
}: GoalCreateDialogProps) {
  if (!open) return null;
  return (
    <ModalDialog
      title={labels.title}
      size="sm"
      onClose={onCancel}
      panelClassName="max-w-[420px] p-6"
    >
      <form data-testid="goal-create-form" onSubmit={onSubmit} className="flex flex-col gap-3">
        <FieldGroup className="gap-3">
        <div className="flex items-start gap-2">
          <h2 className="min-w-0 flex-1 text-title-3-emphasized text-text-primary">
            {labels.title}
          </h2>
          <button
            type="button"
            aria-label={labels.close}
            onClick={onCancel}
            className="inline-flex size-7 shrink-0 items-center justify-center rounded-full bg-fill-blur-thick text-text-secondary shadow-elevation-1 backdrop-blur-[36px] hover:text-text-primary"
          >
            ×
          </button>
        </div>

        <Field>
          <FieldLabel className="text-caption-1 text-text-secondary">
            {labels.goalTitle}
          </FieldLabel>
          <Input
            data-testid="goal-title-input"
            value={form.title}
            maxLength={200}
            disabled={busy}
            onChange={(event) => onChange({ ...form, title: event.target.value })}
            placeholder={labels.goalTitlePlaceholder}
          />
        </Field>

        <Field>
          <FieldLabel className="text-caption-1 text-text-secondary">
            {labels.description}
          </FieldLabel>
          <Textarea
            data-testid="goal-description-input"
            rows={2}
            value={form.description}
            disabled={busy}
            onChange={(event) =>
              onChange({ ...form, description: event.target.value })
            }
            placeholder={labels.descriptionPlaceholder}
            className="min-h-[60px]"
          />
        </Field>

        <div className="grid grid-cols-2 gap-2.5">
          <Field>
            <FieldLabel className="text-caption-1 text-text-secondary">
              {labels.type}
            </FieldLabel>
            <Select
              data-testid="goal-kind-select"
              value={form.kind}
              disabled={busy}
              onChange={(event) =>
                onChange({ ...form, kind: event.target.value as GoalKind })
              }
              className="w-full"
            >
              <option value="tracking">{labels.tracking}</option>
              <option value="goal">{labels.longTerm}</option>
            </Select>
          </Field>
          <Field>
            <FieldLabel className="text-caption-1 text-text-secondary">
              {labels.category}
            </FieldLabel>
            <Select
              data-testid="goal-category-select"
              value={form.category}
              disabled={busy}
              onChange={(event) =>
                onChange({
                  ...form,
                  category: event.target.value as GoalCategory,
                })
              }
              className="w-full"
            >
              {categoryOptions.map((option) => (
                <option key={option.value} value={option.value}>
                  {option.label}
                </option>
              ))}
            </Select>
          </Field>
        </div>

        <div className="grid grid-cols-2 gap-2.5">
          <Field>
            <FieldLabel className="text-caption-1 text-text-secondary">
              {labels.checkInCron}
            </FieldLabel>
            <Input
              data-testid="goal-checkin-input"
              value={form.checkInCron}
              disabled={busy}
              onChange={(event) =>
                onChange({ ...form, checkInCron: event.target.value })
              }
              placeholder="0 9 * * 1"
              className="font-mono text-footnote"
            />
          </Field>
          <Field>
            <FieldLabel className="text-caption-1 text-text-secondary">
              {labels.linkedRoutine}
            </FieldLabel>
            <Select
              data-testid="goal-routine-select"
              value={form.routineId}
              disabled={busy}
              onChange={(event) =>
                onChange({ ...form, routineId: event.target.value })
              }
              className="w-full"
            >
              <option value="">{labels.none}</option>
              {routines.map((routine) => (
                <option key={routine.id} value={routine.id}>
                  {routine.name}
                </option>
              ))}
            </Select>
          </Field>
        </div>

        {!form.id && !form.routineId ? (
          <div className="flex items-center gap-2 text-footnote text-text-secondary">
            <Checkbox
              checked={form.createRoutine}
              onCheckedChange={(checked) =>
                onChange({ ...form, createRoutine: checked })
              }
              ariaLabel={labels.createRoutine}
              testId="goal-create-routine"
            />
            <span>{labels.createRoutine}</span>
          </div>
        ) : null}

        </FieldGroup>
        <div className="mt-1 flex items-center gap-2">
          <Button
            type="button"
            variant="secondary"
            data-testid="goal-cancel"
            onClick={onCancel}
            className="h-9 flex-1"
          >
            {labels.cancel}
          </Button>
          <Button
            type="submit"
            data-testid="goal-submit"
            disabled={busy}
            className="h-9 flex-1"
          >
            {labels.submit}
          </Button>
        </div>
      </form>
    </ModalDialog>
  );
}
