import type { FormEvent } from "react";
import { Bell, Check, Clock, Plus, X } from "lucide-react";
import type { RoutineScheduleType, ThreadDto } from "@muse/shared";
import { useI18n } from "../../lib/i18n";
import { buildOwnerTimezoneOptions } from "../../lib/schedule";
import { Button } from "../ui/button";
import { FieldGroup, FormField } from "../ui/form-field";
import { Input } from "../ui/input";
import { SegmentedControl } from "../ui/segmented-control";
import { Select } from "../ui/select";
import { Textarea } from "../ui/textarea";
import { routineThreadLabel } from "./routine-card";

export interface RoutineDraftProps {
  ownerTimezone: string;
  threadOptions: ThreadDto[];
  name: string;
  onNameChange: (value: string) => void;
  scheduleType: RoutineScheduleType;
  onScheduleTypeChange: (value: RoutineScheduleType) => void;
  cronExpression: string;
  onCronExpressionChange: (value: string) => void;
  runAt: string;
  onRunAtChange: (value: string) => void;
  timezone: string;
  onTimezoneChange: (value: string) => void;
  instruction: string;
  onInstructionChange: (value: string) => void;
  threadId: string;
  onThreadIdChange: (value: string) => void;
  failureThreshold: string;
  onFailureThresholdChange: (value: string) => void;
}

export interface RoutineFormCardProps extends RoutineDraftProps {
  busy: string | null;
  onSubmit: (event: FormEvent<HTMLFormElement>) => void;
}

export interface RoutineEditFormProps extends RoutineDraftProps {
  busy: boolean;
  onSave: () => void;
  onCancel: () => void;
}

interface RoutineDraftFieldsProps extends RoutineDraftProps {
  variant: "create" | "edit";
}

function RoutineDraftFields({
  variant,
  ownerTimezone,
  threadOptions,
  name,
  onNameChange,
  scheduleType,
  onScheduleTypeChange,
  cronExpression,
  onCronExpressionChange,
  runAt,
  onRunAtChange,
  timezone,
  onTimezoneChange,
  instruction,
  onInstructionChange,
  threadId,
  onThreadIdChange,
  failureThreshold,
  onFailureThresholdChange,
}: RoutineDraftFieldsProps) {
  const { t } = useI18n();
  const editing = variant === "edit";
  const nameId = editing ? "routine-edit-name-input" : "routine-name-input";
  const scheduleTestId = editing
    ? "routine-edit-schedule-type"
    : "routine-schedule-type";
  const cronId = editing ? "routine-edit-cron-input" : "routine-cron-input";
  const runAtId = editing ? "routine-edit-run-at-input" : "routine-run-at-input";
  const threadIdName = editing
    ? "routine-edit-thread-select"
    : "routine-thread-select";
  const timezoneId = editing
    ? "routine-edit-timezone-select"
    : "routine-timezone-select";
  const thresholdId = editing
    ? "routine-edit-threshold-input"
    : "routine-failure-threshold-input";
  const instructionId = editing
    ? "routine-edit-instruction-input"
    : "routine-instruction-input";
  const scheduleOptions = [
    {
      id: "cron" as const,
      label: t("Recurring"),
      icon: Clock,
      testId: editing ? "routine-edit-type-cron" : "routine-type-cron",
    },
    {
      id: "once" as const,
      label: t("One-time"),
      icon: Bell,
      testId: editing ? "routine-edit-type-once" : "routine-type-once",
    },
  ];
  const timezoneOptions = buildOwnerTimezoneOptions(timezone || ownerTimezone);
  const effectiveTimezone = timezone.trim() || ownerTimezone;

  return (
    <FieldGroup columns={2}>
      <FormField label={t("Name")} htmlFor={nameId}>
        <Input
          id={nameId}
          data-testid={nameId}
          value={name}
          onChange={(event) => onNameChange(event.target.value)}
          placeholder={editing ? undefined : t("Morning briefing")}
          maxLength={120}
        />
      </FormField>
      <FormField label={t("Schedule type")}>
        <SegmentedControl<RoutineScheduleType>
          testId={scheduleTestId}
          ariaLabel={t("Schedule type")}
          value={scheduleType}
          onChange={onScheduleTypeChange}
          options={scheduleOptions}
        />
      </FormField>
      {scheduleType === "cron" ? (
        <FormField
          label={t("Cron")}
          htmlFor={cronId}
          description={
            editing
              ? undefined
              : t("Evaluated in {timezone}", { timezone: effectiveTimezone })
          }
        >
          <Input
            id={cronId}
            data-testid={cronId}
            value={cronExpression}
            onChange={(event) => onCronExpressionChange(event.target.value)}
            placeholder={editing ? undefined : "0 8 * * *"}
            maxLength={120}
          />
        </FormField>
      ) : (
        <FormField
          label={t("Reminder time")}
          htmlFor={runAtId}
          description={
            editing
              ? undefined
              : t("Runs once, then marks itself completed.")
          }
        >
          <Input
            id={runAtId}
            data-testid={runAtId}
            type="datetime-local"
            value={runAt}
            onChange={(event) => onRunAtChange(event.target.value)}
          />
        </FormField>
      )}
      <FormField label={t("Target Thread")} htmlFor={threadIdName}>
        <Select
          id={threadIdName}
          data-testid={threadIdName}
          value={threadId}
          onChange={(event) => onThreadIdChange(event.target.value)}
          className="h-9 rounded-lg border border-fill-divider bg-fill-primary px-2.5 text-[13px] text-text-primary outline-none focus:border-accent focus:ring-2 focus:ring-accent/25"
        >
          {threadOptions.length === 0 ? (
            <option value="main">{t("Main Chat")}</option>
          ) : (
            threadOptions.map((thread) => (
              <option key={thread.id} value={thread.id}>
                {routineThreadLabel(thread)}
              </option>
            ))
          )}
        </Select>
      </FormField>
      <FormField label={t("Timezone")} htmlFor={timezoneId}>
        <Select
          id={timezoneId}
          data-testid={timezoneId}
          aria-label={t("Timezone")}
          value={timezone}
          onChange={(event) => onTimezoneChange(event.target.value)}
          className="h-9 rounded-lg border border-fill-divider bg-fill-primary px-2.5 text-[13px] text-text-primary outline-none focus:border-accent focus:ring-2 focus:ring-accent/25"
        >
          <option value="">
            {t("Owner timezone ({timezone})", { timezone: ownerTimezone })}
          </option>
          {timezoneOptions.map((zone) => (
            <option key={zone} value={zone}>
              {zone}
            </option>
          ))}
        </Select>
      </FormField>
      <FormField label={t("Pause after failures")} htmlFor={thresholdId}>
        <Input
          id={thresholdId}
          data-testid={thresholdId}
          type="number"
          min={1}
          max={50}
          value={failureThreshold}
          onChange={(event) => onFailureThresholdChange(event.target.value)}
        />
      </FormField>
      <FormField
        label={t("Instruction")}
        htmlFor={instructionId}
        className="sm:col-span-2"
      >
        <Textarea
          id={instructionId}
          data-testid={instructionId}
          value={instruction}
          onChange={(event) => onInstructionChange(event.target.value)}
          rows={3}
          placeholder={
            editing
              ? undefined
              : t(
                  "Summarize important email and today's calendar, then post the brief here.",
                )
          }
          className="w-full resize-y rounded-xl border border-fill-divider bg-fill-primary px-3 py-2 text-[13.5px] leading-6 text-text-primary outline-none focus:border-accent focus:ring-2 focus:ring-accent/25"
        />
      </FormField>
    </FieldGroup>
  );
}

export function RoutineFormCard({
  busy,
  onSubmit,
  scheduleType,
  ...draft
}: RoutineFormCardProps) {
  const { t } = useI18n();

  return (
    <section className="mt-8">
      <h2 className="text-[13px] font-semibold uppercase tracking-[0.14em] text-text-secondary">
        {t("New Routine")}
      </h2>
      <form
        data-testid="routine-form"
        onSubmit={onSubmit}
        className="mt-3 rounded-2xl border border-fill-divider bg-fill-primary p-4 shadow-sm backdrop-blur"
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
            disabled={busy === "create"}
          >
            <Plus className="size-4" />
            {t(
              busy === "create"
                ? "Scheduling…"
                : scheduleType === "once"
                  ? "Create Reminder"
                  : "Create Routine",
            )}
          </Button>
        </div>
      </form>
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
    <div className="flex flex-col gap-3">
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
          <X className="size-4" />
          {t("Cancel")}
        </Button>
        <Button
          type="button"
          size="sm"
          data-testid="routine-edit-save"
          onClick={onSave}
          disabled={busy}
        >
          <Check className="size-4" />
          {t("Save")}
        </Button>
      </div>
    </div>
  );
}
