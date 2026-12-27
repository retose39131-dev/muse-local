import { X } from "lucide-react";
import type { ApprovalDto } from "@muse/shared";
import type { Translate } from "../../lib/approval-display";
import { Button } from "../ui/button";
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
      <label
        htmlFor={`approval-deny-${approval.id}`}
        className="block text-[11.5px] font-medium text-text-secondary"
      >
        {t("Feedback for Muse")}
      </label>
      <Textarea
        id={`approval-deny-${approval.id}`}
        data-testid="approval-deny-feedback"
        rows={2}
        value={feedback}
        onChange={(event) => setFeedback(event.target.value)}
        placeholder={t("Explain why this action should not run…")}
        className="block w-full rounded-xl border border-fill-divider bg-fill-primary p-2.5 text-[12.5px] leading-5 text-text-primary outline-none focus:border-accent focus:ring-4 focus:ring-[color-mix(in_srgb,var(--accent)_12%,transparent)]"
      />
      <div className="flex flex-wrap gap-2">
        <Button
          type="button"
          size="sm"
          variant="outline"
          data-testid="approval-deny-submit"
          disabled={pending}
          onClick={onDeny}
          className="h-8 rounded-lg border-[color-mix(in_srgb,var(--text-destructive)_25%,transparent)] text-text-destructive"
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
          className="h-8 rounded-lg"
        >
          {t("Cancel")}
        </Button>
      </div>
    </div>
  );
}
