import { X } from "lucide-react";
import type { ApprovalDto } from "@muse/shared";
import type { Translate } from "../../lib/approval-display";
import { Button } from "../ui/button";
import { Field, FieldLabel } from "../ui/form-field";
import { Textarea } from "../ui/textarea";

export function DenyApprovalPanel({
  approval,
  pending,
  feedback,
  setFeedback,
  onDeny,
  onCancel,
  t,
}: {
  approval: ApprovalDto;
  pending: boolean;
  feedback: string;
  setFeedback: (value: string) => void;
  onDeny: () => void;
  onCancel: () => void;
  t: Translate;
}) {
  return (
    <div className="flex flex-col gap-2">
      <Field>
        <FieldLabel htmlFor={`approval-deny-${approval.id}`}>
          {t("Feedback for Muse (optional)")}
        </FieldLabel>
        <Textarea
          id={`approval-deny-${approval.id}`}
          data-testid="approval-deny-feedback"
          rows={2}
          value={feedback}
          onChange={(event) => setFeedback(event.target.value)}
          placeholder={t("Explain why this action should not run…")}
          className="min-h-0 text-[12.5px] leading-5"
        />
      </Field>
      <div className="flex flex-wrap gap-2">
        <Button
          type="button"
          size="sm"
          variant="danger"
          data-testid="approval-deny-submit"
          disabled={pending}
          onClick={onDeny}
        >
          <X data-icon="inline-start" />
          {t("Deny with feedback")}
        </Button>
        <Button
          type="button"
          variant="ghost"
          size="sm"
          disabled={pending}
          onClick={onCancel}
        >
          {t("Cancel")}
        </Button>
      </div>
    </div>
  );
}
