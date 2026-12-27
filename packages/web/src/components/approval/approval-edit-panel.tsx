import { Check } from "lucide-react";
import type { ApprovalDto } from "@muse/shared";
import type { Translate } from "../../lib/approval-display";
import {
  fromDateTimeLocalValue,
  toDateTimeLocalValue,
} from "../../lib/approval-form";
import { Button } from "../ui/button";
import { FormField } from "../ui/form-field";
import { Input } from "../ui/input";
import { Textarea } from "../ui/textarea";

export function EditApprovalPanel({
  approval,
  pending,
  editText,
  setEditText,
  editParams,
  editString,
  updateEditParam,
  isEmailEdit,
  isCalendarEdit,
  onApproveEdited,
  onCancel,
  t,
}: {
  approval: ApprovalDto;
  pending: boolean;
  editText: string;
  setEditText: (value: string) => void;
  editParams: Record<string, unknown>;
  editString: (key: string) => string;
  updateEditParam: (key: string, value: unknown) => void;
  isEmailEdit: boolean;
  isCalendarEdit: boolean;
  onApproveEdited: () => void;
  onCancel: () => void;
  t: Translate;
}) {
  return (
    <div className="flex flex-col gap-2">
      {isEmailEdit ? (
        <div
          data-testid="approval-email-editor"
          className="flex flex-col gap-2 rounded-xl border border-fill-divider bg-fill-secondary p-3"
        >
          <p className="text-[11px] font-semibold uppercase tracking-[0.12em] text-text-tertiary">
            {t("Edit email before approving")}
          </p>
          <div className="grid gap-2 sm:grid-cols-2">
            <FormField label={t("To")} htmlFor="approval-edit-email-to">
              <Input
                id="approval-edit-email-to"
                data-testid="approval-edit-email-to"
                value={editString("to")}
                onChange={(event) => updateEditParam("to", event.target.value)}
                className="text-[12px]"
              />
            </FormField>
            <FormField label={t("Subject")} htmlFor="approval-edit-email-subject">
              <Input
                id="approval-edit-email-subject"
                data-testid="approval-edit-email-subject"
                value={editString("subject")}
                onChange={(event) =>
                  updateEditParam("subject", event.target.value)
                }
                className="text-[12px]"
              />
            </FormField>
          </div>
          <FormField label={t("Body")} htmlFor="approval-edit-email-body">
            <Textarea
              id="approval-edit-email-body"
              data-testid="approval-edit-email-body"
              rows={4}
              value={editString("body")}
              onChange={(event) => updateEditParam("body", event.target.value)}
              className="min-h-0 text-[12px] leading-5"
            />
          </FormField>
        </div>
      ) : null}
      {isCalendarEdit ? (
        <div
          data-testid="approval-calendar-editor"
          className="flex flex-col gap-2 rounded-xl border border-fill-divider bg-fill-secondary p-3"
        >
          <p className="text-[11px] font-semibold uppercase tracking-[0.12em] text-text-tertiary">
            {t("Edit calendar event before approving")}
          </p>
          <FormField
            label={t("Title")}
            htmlFor="approval-edit-calendar-summary"
          >
            <Input
              id="approval-edit-calendar-summary"
              data-testid="approval-edit-calendar-summary"
              value={editString("summary")}
              onChange={(event) => updateEditParam("summary", event.target.value)}
              className="text-[12px]"
            />
          </FormField>
          <div className="grid gap-2 sm:grid-cols-2">
            <FormField
              label={t("Start time")}
              htmlFor="approval-edit-calendar-start"
            >
              <Input
                id="approval-edit-calendar-start"
                type="datetime-local"
                data-testid="approval-edit-calendar-start"
                value={toDateTimeLocalValue(editParams.start)}
                onChange={(event) => {
                  const iso = fromDateTimeLocalValue(event.target.value);
                  if (iso) updateEditParam("start", iso);
                }}
                className="text-[12px]"
              />
            </FormField>
            <FormField
              label={t("End time")}
              htmlFor="approval-edit-calendar-end"
            >
              <Input
                id="approval-edit-calendar-end"
                type="datetime-local"
                data-testid="approval-edit-calendar-end"
                value={toDateTimeLocalValue(editParams.end)}
                onChange={(event) => {
                  const iso = fromDateTimeLocalValue(event.target.value);
                  if (iso) updateEditParam("end", iso);
                }}
                className="text-[12px]"
              />
            </FormField>
          </div>
        </div>
      ) : null}
      <FormField
        label={t("Modified parameters (JSON)")}
        htmlFor={`approval-edit-${approval.id}`}
      >
        <Textarea
          id={`approval-edit-${approval.id}`}
          data-testid="approval-edit-params"
          rows={5}
          value={editText}
          onChange={(event) => setEditText(event.target.value)}
          className="min-h-0 font-mono text-[11.5px] leading-5"
        />
      </FormField>
      <div className="flex flex-wrap gap-2">
        <Button
          type="button"
          size="sm"
          data-testid="approval-edit-submit"
          disabled={pending}
          onClick={onApproveEdited}
          className="h-8 rounded-lg"
        >
          <Check data-icon="inline-start" />
          {t("Approve edited")}
        </Button>
        <Button
          type="button"
          variant="ghost"
          size="sm"
          disabled={pending}
          onClick={onCancel}
          className="h-8 rounded-lg"
        >
          {t("Cancel")}
        </Button>
      </div>
    </div>
  );
}
