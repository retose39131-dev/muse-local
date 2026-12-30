import { Globe, Pencil } from "lucide-react";
import type { ApprovalDto } from "@muse/shared";
import type { Translate } from "../../lib/approval-display";
import { Button } from "../ui/button";

export function AdvancedActions({
  approval,
  pending,
  canAlwaysAllow,
  onApproveTask,
  onApproveSite,
  onApproveAlways,
  onEdit,
  t,
}: {
  approval: ApprovalDto;
  pending: boolean;
  canAlwaysAllow: boolean;
  onApproveTask: () => void;
  onApproveSite: () => void;
  onApproveAlways: () => void;
  onEdit: () => void;
  t: Translate;
}) {
  return (
    <div className="flex flex-wrap items-center gap-2">
      {approval.runId ? (
        <Button
          type="button"
          variant="outline"
          size="sm"
          data-testid="approval-allow-task"
          disabled={pending}
          onClick={onApproveTask}
          className="text-[11.5px]"
        >
          {t("Allow for this task")}
        </Button>
      ) : null}
      {approval.site && canAlwaysAllow ? (
        <Button
          type="button"
          variant="outline"
          size="sm"
          data-testid="approval-allow-site"
          disabled={pending}
          onClick={onApproveSite}
          className="text-[11.5px]"
        >
          <Globe data-icon="inline-start" />
          {t("Allow for this site")}
        </Button>
      ) : null}
      {canAlwaysAllow ? (
        <Button
          type="button"
          variant="outline"
          size="sm"
          data-testid="approval-allow-always"
          disabled={pending}
          onClick={onApproveAlways}
          className="text-[11.5px]"
        >
          {t("Always allow")}
        </Button>
      ) : (
        <span
          data-testid="approval-always-disabled-note"
          className="text-[10.5px] text-text-destructive"
        >
          {t("Sensitive Write cannot be set to Always allow")}
        </span>
      )}
      <Button
        type="button"
        variant="ghost"
        size="sm"
        data-testid="approval-edit-toggle"
        disabled={pending}
        onClick={onEdit}
        className="ml-auto text-[11.5px]"
      >
        <Pencil data-icon="inline-start" />
        {t("Edit & Approve")}
      </Button>
    </div>
  );
}
