import { Check } from "lucide-react";
import type { ApprovalDto } from "@muse/shared";
import type { Translate } from "../../lib/approval-display";
import {
  fromDateTimeLocalValue,
  toDateTimeLocalValue,
} from "../../lib/approval-form";
import { Button } from "../ui/button";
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
            <label className="block text-[11.5px] font-medium text-text-secondary">
              {t("To")}
              <input
                data-testid="approval-edit-email-to"
                value={editString("to")}
                onChange={(event) => updateEditParam("to", event.target.value)}
                className="mt-1 block h-9 w-full rounded-lg border border-fill-divider bg-fill-primary px-2.5 text-[12px] text-text-primary outline-none focus:border-accent focus:ring-4 focus:ring-[color-mix(in_srgb,var(--accent)_12%,transparent)]"
              />
            </label>
            <label className="block text-[11.5px] font-medium text-text-secondary">
              {t("Subject")}
              <input
                data-testid="approval-edit-email-subject"
                value={editString("subject")}
                onChange={(event) => updateEditParam("subject", event.target.value)}
                className="mt-1 block h-9 w-full rounded-lg border border-fill-divider bg-fill-primary px-2.5 text-[12px] text-text-primary outline-none focus:border-accent focus:ring-4 focus:ring-[color-mix(in_srgb,var(--accent)_12%,transparent)]"
              />
            </label>
          </div>
          <label className="block text-[11.5px] font-medium text-text-secondary">
            {t("Body")}
            <Textarea
              data-testid="approval-edit-email-body"
              rows={4}
              value={editString("body")}
              onChange={(event) => updateEditParam("body", event.target.value)}
              className="muse-scrollbar mt-1 block w-full rounded-lg border border-fill-divider bg-fill-primary p-2.5 text-[12px] leading-5 text-text-primary outline-none focus:border-accent focus:ring-4 focus:ring-[color-mix(in_srgb,var(--accent)_12%,transparent)]"
            />
          </label>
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
          <label className="block text-[11.5px] font-medium text-text-secondary">
            {t("Title")}
            <input
              data-testid="approval-edit-calendar-summary"
              value={editString("summary")}
              onChange={(event) => updateEditParam("summary", event.target.value)}
              className="mt-1 block h-9 w-full rounded-lg border border-fill-divider bg-fill-primary px-2.5 text-[12px] text-text-primary outline-none focus:border-accent focus:ring-4 focus:ring-[color-mix(in_srgb,var(--accent)_12%,transparent)]"
            />
          </label>
          <div className="grid gap-2 sm:grid-cols-2">
            <label className="block text-[11.5px] font-medium text-text-secondary">
              {t("Start time")}
              <input
                type="datetime-local"
                data-testid="approval-edit-calendar-start"
                value={toDateTimeLocalValue(editParams.start)}
                onChange={(event) => {
                  const iso = fromDateTimeLocalValue(event.target.value);
                  if (iso) updateEditParam("start", iso);
                }}
                className="mt-1 block h-9 w-full rounded-lg border border-fill-divider bg-fill-primary px-2.5 text-[12px] text-text-primary outline-none focus:border-accent focus:ring-4 focus:ring-[color-mix(in_srgb,var(--accent)_12%,transparent)]"
              />
            </label>
            <label className="block text-[11.5px] font-medium text-text-secondary">
              {t("End time")}
              <input
                type="datetime-local"
                data-testid="approval-edit-calendar-end"
                value={toDateTimeLocalValue(editParams.end)}
                onChange={(event) => {
                  const iso = fromDateTimeLocalValue(event.target.value);
                  if (iso) updateEditParam("end", iso);
                }}
                className="mt-1 block h-9 w-full rounded-lg border border-fill-divider bg-fill-primary px-2.5 text-[12px] text-text-primary outline-none focus:border-accent focus:ring-4 focus:ring-[color-mix(in_srgb,var(--accent)_12%,transparent)]"
              />
            </label>
          </div>
        </div>
      ) : null}
      <label
        htmlFor={`approval-edit-${approval.id}`}
        className="block text-[11.5px] font-medium text-text-secondary"
      >
        {t("Modified parameters (JSON)")}
      </label>
      <Textarea
        id={`approval-edit-${approval.id}`}
        data-testid="approval-edit-params"
        rows={5}
        value={editText}
        onChange={(event) => setEditText(event.target.value)}
        className="muse-scrollbar block w-full rounded-xl border border-fill-divider bg-fill-primary p-2.5 font-mono text-[11.5px] leading-5 text-text-primary outline-none focus:border-accent focus:ring-4 focus:ring-[color-mix(in_srgb,var(--accent)_12%,transparent)]"
      />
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
