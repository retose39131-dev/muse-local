import { useState, type ComponentType } from "react";
import {
  CalendarDays,
  ChevronDown,
  Globe,
  Mail,
  Plug,
  Terminal,
  Wrench,
} from "lucide-react";
import type { ApprovalDto, ApprovalIconKind } from "@muse/shared";
import {
  resolveApprovalDescription,
  resolveApprovalTitle,
} from "../../lib/approval-display";
import { isRevocableApproval } from "../../lib/approval-history";
import { useI18n } from "../../lib/i18n";
import { formatRelativeTime } from "../../lib/time";
import { cn } from "../../lib/utils";
import { Button } from "../ui/button";
import { CodeBlock } from "../ui/code-block";
import { Spinner } from "../ui/spinner";

function iconForApproval(
  kind: ApprovalIconKind,
): ComponentType<{ className?: string }> {
  switch (kind) {
    case "gmail":
      return Mail;
    case "calendar":
      return CalendarDays;
    case "mcp":
      return Plug;
    case "shell":
      return Terminal;
    case "tool":
      return Wrench;
    default:
      return Globe;
  }
}

function decisionLabel(approval: ApprovalDto): string {
  switch (approval.decisionKind) {
    case "approved_once":
      return "Allowed once";
    case "approved_task":
      return "Allowed for this task";
    case "approved_site":
      return "Allowed for this site";
    case "approved_always":
      return "Always allow this site";
    case "denied":
      return "Denied";
    case "expired":
      return "Expired";
    case "cancelled":
      return "Cancelled";
    default:
      return "Pending approval";
  }
}

interface ApprovalHistoryItemProps {
  approval: ApprovalDto;
  now?: Date;
  onRevoke?: (approvalId: string) => void;
  onViewAuditRun?: (runId: string) => void;
  revoking?: boolean;
}

export function ApprovalHistoryItem({
  approval,
  now,
  onRevoke,
  onViewAuditRun,
  revoking = false,
}: ApprovalHistoryItemProps) {
  const { t, locale } = useI18n();
  const [expanded, setExpanded] = useState(false);
  const Icon = iconForApproval(approval.iconKind);
  const timestamp = approval.decidedAt ?? approval.createdAt;
  const relative = formatRelativeTime(timestamp, now, locale);
  const canRevoke = isRevocableApproval(approval);
  const viewAuditRunId = approval.runId;
  const details =
    approval.status === "edited" && approval.editedParams
      ? approval.editedParams
      : approval.params;
  const detailText = `${approval.actionKind}:${approval.method}${approval.path ?? ""} ${approval.target}\n${JSON.stringify(details, null, 2)}`;

  return (
    <article
      data-testid="approval-history-item"
      data-approval-id={approval.id}
      data-decision={approval.decisionKind}
      className="-mx-2 flex flex-col rounded-10 text-text-primary transition-colors duration-150"
    >
      <button
        type="button"
        data-testid="approval-history-toggle"
        aria-expanded={expanded}
        onClick={() => setExpanded((value) => !value)}
        className="flex w-full items-start gap-2.5 rounded-10 p-2 text-left transition-colors duration-150 hover:bg-fill-secondary"
      >
        <span
          aria-hidden="true"
          className="inline-flex size-8 shrink-0 items-center justify-center rounded-8 bg-fill-secondary text-text-primary"
        >
          <Icon className="size-[18px]" />
        </span>
        <span className="min-w-0 flex-1">
          <span className="block text-subheadline-medium leading-5 text-text-primary">
            {resolveApprovalTitle(approval, true, t, locale)}
          </span>
          <span className="mt-0.5 line-clamp-2 block text-subheadline leading-5 text-text-secondary">
            {resolveApprovalDescription(approval, t, locale)}
          </span>
          <span className="mt-1 block text-footnote text-text-secondary">
            {t(decisionLabel(approval))}
            {approval.policyRevoked ? ` · ${t("Revoked")}` : ""}
            {relative ? ` · ${relative}` : ""}
          </span>
        </span>
        <ChevronDown
          className={cn(
            "mt-1 size-4 shrink-0 text-text-secondary transition-transform duration-150",
            expanded && "rotate-180",
          )}
        />
      </button>
      {expanded ? (
        <div className="flex flex-col gap-1.5 px-2 pb-2">
          <div className="flex items-center gap-3">
            <Button
              type="button"
              variant="link"
              size="sm"
              className="px-0"
              onClick={() => setExpanded((value) => !value)}
            >
              {t("Hide approval details")}
            </Button>
            {viewAuditRunId && onViewAuditRun ? (
              <Button
                type="button"
                variant="ghost"
                size="sm"
                data-testid="approval-history-view-audit"
                onClick={(event) => {
                  event.stopPropagation();
                  onViewAuditRun(viewAuditRunId);
                }}
              >
                {t("View Run audit")}
              </Button>
            ) : null}
            {canRevoke && onRevoke ? (
              <Button
                type="button"
                variant="secondary"
                size="sm"
                data-testid="approval-history-revoke"
                aria-busy={revoking}
                disabled={revoking}
                onClick={(event) => {
                  event.stopPropagation();
                  onRevoke(approval.id);
                }}
              >
                {revoking ? <Spinner data-icon="inline-start" /> : null}
                {t("Revoke")}
              </Button>
            ) : null}
          </div>
          <CodeBlock
            code={detailText}
            testId="approval-history-details"
            className="max-h-44 whitespace-pre break-normal"
          />
        </div>
      ) : null}
    </article>
  );
}
