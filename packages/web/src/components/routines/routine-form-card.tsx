import type { FormEvent } from "react";
import { Check, Plus, X } from "lucide-react";
import { useI18n } from "../../lib/i18n";
import { Button } from "../ui/button";
import { Card } from "../ui/card";
import { Spinner } from "../ui/spinner";
import {
  RoutineDraftFields,
  type RoutineDraftProps,
} from "./routine-draft-fields";

export type { RoutineDraftProps } from "./routine-draft-fields";

export interface RoutineFormCardProps extends RoutineDraftProps {
  busy: string | null;
  onSubmit: (event: FormEvent<HTMLFormElement>) => void;
}

export interface RoutineEditFormProps extends RoutineDraftProps {
  busy: boolean;
  onSave: () => void;
  onCancel: () => void;
}

export function RoutineFormCard({
  busy,
  onSubmit,
  scheduleType,
  ...draft
}: RoutineFormCardProps) {
  const { t } = useI18n();
  const creating = busy === "create";

  return (
    <section className="mt-8">
      <h2 className="text-[13px] font-semibold uppercase tracking-[0.14em] text-text-secondary">
        {t("New Routine")}
      </h2>
      <Card variant="glass" asChild>
        <form
          data-testid="routine-form"
          aria-busy={creating}
          onSubmit={onSubmit}
          className="mt-3 p-4 shadow-sm"
        >
          <RoutineDraftFields
            variant="create"
            scheduleType={scheduleType}
            {...draft}
          />
          <div className="mt-3 flex justify-end">
            <Button
              type="submit"
              size="sm"
              data-testid="routine-submit"
              aria-busy={creating}
              disabled={creating}
            >
              {creating ? (
                <Spinner data-icon="inline-start" />
              ) : (
                <Plus data-icon="inline-start" />
              )}
              {t(
                creating
                  ? "Scheduling…"
                  : scheduleType === "once"
                    ? "Create Reminder"
                    : "Create Routine",
              )}
            </Button>
          </div>
        </form>
      </Card>
    </section>
  );
}

export function RoutineEditForm({
  busy,
  onSave,
  onCancel,
  ...draft
}: RoutineEditFormProps) {
  const { t } = useI18n();

  return (
    <div className="flex flex-col gap-3" aria-busy={busy}>
      <RoutineDraftFields variant="edit" {...draft} />
      <div className="flex justify-end gap-2">
        <Button
          type="button"
          variant="ghost"
          size="sm"
          data-testid="routine-edit-cancel"
          onClick={onCancel}
          disabled={busy}
        >
          <X data-icon="inline-start" />
          {t("Cancel")}
        </Button>
        <Button
          type="button"
          size="sm"
          data-testid="routine-edit-save"
          aria-busy={busy}
          onClick={onSave}
          disabled={busy}
        >
          {busy ? (
            <Spinner data-icon="inline-start" />
          ) : (
            <Check data-icon="inline-start" />
          )}
          {t("Save")}
        </Button>
      </div>
    </div>
  );
}
