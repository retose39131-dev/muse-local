import { Bell, Clock } from "lucide-react";
import type { RoutineScheduleType, ThreadDto } from "@muse/shared";
import { useI18n } from "../../lib/i18n";
import { buildOwnerTimezoneOptions } from "../../lib/schedule";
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

export interface RoutineDraftFieldsProps extends RoutineDraftProps {
  variant: "create" | "edit";
}

function buildRoutineFieldIds(editing: boolean) {
  const prefix = editing ? "routine-edit" : "routine";
  return {
    nameId: `${prefix}-name-input`,
    scheduleTestId: `${prefix}-schedule-type`,
    cronTypeTestId: `${prefix}-type-cron`,
    onceTypeTestId: `${prefix}-type-once`,
    cronId: `${prefix}-cron-input`,
    runAtId: `${prefix}-run-at-input`,
    threadSelectId: `${prefix}-thread-select`,
    timezoneId: `${prefix}-timezone-select`,
    thresholdId: editing
      ? "routine-edit-threshold-input"
      : "routine-failure-threshold-input",
    instructionId: `${prefix}-instruction-input`,
  };
}

export function RoutineDraftFields({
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
  const ids = buildRoutineFieldIds(editing);
  const scheduleOptions = [
    {
      id: "cron" as const,
      label: t("Recurring"),
      icon: Clock,
      testId: ids.cronTypeTestId,
    },
    {
      id: "once" as const,
      label: t("One-time"),
      icon: Bell,
      testId: ids.onceTypeTestId,
    },
  ];
  const timezoneOptions = buildOwnerTimezoneOptions(timezone || ownerTimezone);
  const effectiveTimezone = timezone.trim() || ownerTimezone;

  return (
    <FieldGroup columns={2}>
      <FormField label={t("Name")} htmlFor={ids.nameId}>
        <Input
          id={ids.nameId}
          data-testid={ids.nameId}
          value={name}
          onChange={(event) => onNameChange(event.target.value)}
          placeholder={editing ? undefined : t("Morning briefing")}
          maxLength={120}
        />
      </FormField>
      <FormField label={t("Schedule type")}>
        <SegmentedControl<RoutineScheduleType>
          testId={ids.scheduleTestId}
          ariaLabel={t("Schedule type")}
          value={scheduleType}
          onChange={onScheduleTypeChange}
          options={scheduleOptions}
        />
      </FormField>
      {scheduleType === "cron" ? (
        <FormField
          label={t("Routine cadence")}
          htmlFor={ids.cronId}
          description={
            editing
              ? undefined
              : t("Evaluated in {timezone}", { timezone: effectiveTimezone })
          }
        >
          <Input
            id={ids.cronId}
            data-testid={ids.cronId}
            value={cronExpression}
            onChange={(event) => onCronExpressionChange(event.target.value)}
            placeholder={editing ? undefined : "0 8 * * *"}
            maxLength={120}
          />
        </FormField>
      ) : (
        <FormField
          label={t("Reminder time")}
          htmlFor={ids.runAtId}
          description={
            editing
              ? undefined
              : t("Runs once, then marks itself completed.")
          }
        >
          <Input
            id={ids.runAtId}
            data-testid={ids.runAtId}
            type="datetime-local"
            value={runAt}
            onChange={(event) => onRunAtChange(event.target.value)}
          />
        </FormField>
      )}
      <FormField label={t("Target Thread")} htmlFor={ids.threadSelectId}>
        <Select
          id={ids.threadSelectId}
          data-testid={ids.threadSelectId}
          value={threadId}
          onChange={(event) => onThreadIdChange(event.target.value)}
          className="h-9 w-full"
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
      <FormField label={t("Timezone")} htmlFor={ids.timezoneId}>
        <Select
          id={ids.timezoneId}
          data-testid={ids.timezoneId}
          aria-label={t("Timezone")}
          value={timezone}
          onChange={(event) => onTimezoneChange(event.target.value)}
          className="h-9 w-full"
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
      <FormField label={t("Pause after failures")} htmlFor={ids.thresholdId}>
        <Input
          id={ids.thresholdId}
          data-testid={ids.thresholdId}
          type="number"
          min={1}
          max={50}
          value={failureThreshold}
          onChange={(event) => onFailureThresholdChange(event.target.value)}
        />
      </FormField>
      <FormField
        label={t("Instruction")}
        htmlFor={ids.instructionId}
        className="sm:col-span-2"
      >
        <Textarea
          id={ids.instructionId}
          data-testid={ids.instructionId}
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
          className="w-full resize-y"
        />
      </FormField>
    </FieldGroup>
  );
}
