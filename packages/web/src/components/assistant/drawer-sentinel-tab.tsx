import { useState } from "react";
import { ChevronDown } from "lucide-react";
import type { ApprovalDto, PolicyDto } from "@muse/shared";
import type { ApprovalHistoryController } from "../../hooks/use-approval-history";
import { useI18n } from "../../lib/i18n";
import { cn } from "../../lib/utils";
import { AlertBanner } from "../ui/alert-banner";
import { ApprovalHistoryItem } from "../common/approval-history-item";
import { Button } from "../ui/button";
import { CodeBlock } from "../ui/code-block";

export interface DrawerSentinelTabProps {
  approvalHistory: Pick<
    ApprovalHistoryController,
    "pending" | "history" | "loading" | "error"
  >;
  approvalBusyId: string | null;
  revokingId: string | null;
  policies: PolicyDto[];
  decideApproval: (
    approval: ApprovalDto,
    action: "approve" | "always" | "deny",
  ) => void | Promise<void>;
  revokeApproval: (approvalId: string) => void | Promise<void>;
  onOpenSettings?: (tab?: "permissions") => void;
}

function PendingApprovalDrawerCard({
  approval,
  busy,
  onDecide,
}: {
  approval: ApprovalDto;
  busy: boolean;
  onDecide: (action: "approve" | "always" | "deny") => void;
}) {
  const { t } = useI18n();
  const [detailsOpen, setDetailsOpen] = useState(false);
  const detailText = `${approval.actionKind}:${approval.method}${approval.path ?? ""} ${approval.target}\n${JSON.stringify(approval.params ?? {}, null, 2)}`;

  return (
    <div
      data-testid="drawer-approval-item"
      className="flex flex-col gap-2.5 rounded-[20px] bg-fill-secondary p-4"
    >
      <div className="min-w-0">
        <p className="text-subheadline-medium text-text-primary">
          {approval.humanTitle}
        </p>
        <p className="mt-0.5 text-footnote leading-5 text-text-secondary">
          {approval.humanDescription}
        </p>
      </div>

      <button
        type="button"
        aria-expanded={detailsOpen}
        onClick={() => setDetailsOpen((open) => !open)}
        className="flex w-full items-center justify-between gap-2 rounded-12 bg-fill-secondary-elevated px-3 py-2 text-left text-footnote-medium text-text-secondary transition-colors duration-150 hover:text-text-primary"
      >
        <span className="truncate">{t("View details")}</span>
        <ChevronDown
          className={cn(
            "size-4 shrink-0 transition-transform duration-150",
            detailsOpen && "rotate-180",
          )}
        />
      </button>

      {detailsOpen ? (
        <CodeBlock
          code={detailText}
          className="max-h-36 whitespace-pre break-normal"
        />
      ) : null}

      <div className="flex flex-wrap items-center gap-2 pt-0.5">
        <Button
          type="button"
          size="sm"
          data-testid="drawer-approval-approve"
          disabled={busy}
          onClick={() => onDecide("approve")}
          className="h-8 px-4 text-footnote-medium"
        >
          {t("Allow")}
        </Button>
        <Button
          type="button"
          variant="secondary"
          size="sm"
          data-testid="drawer-approval-deny"
          disabled={busy}
          onClick={() => onDecide("deny")}
          className="h-8 px-4 text-footnote-medium"
        >
          {t("Deny")}
        </Button>
        {approval.canAlwaysAllow ? (
          <Button
            type="button"
            variant="ghost"
            size="sm"
            data-testid="drawer-approval-always"
            disabled={busy}
            onClick={() => onDecide("always")}
            className="h-8 px-2.5 text-caption-1 text-text-secondary hover:text-text-primary"
          >
            {approval.actionKind === "http" && approval.site
              ? t("Allow for this site")
              : t("Always allow")}
          </Button>
        ) : null}
      </div>
    </div>
  );
}

/**
 * Drawer Tab 1 ("Approvals") matching real Meta Muse:
 * Pending review cards on top + clean Approval history timeline below,
 * without redundant Sentinel shortcut button or policy counter pills.
 */
export function DrawerSentinelTab({
  approvalHistory,
  approvalBusyId,
  revokingId,
  decideApproval,
  revokeApproval,
}: DrawerSentinelTabProps) {
  const { t } = useI18n();
  return (
    <div data-testid="assistant-sentinel-panel" className="flex flex-col gap-5">
      {approvalHistory.pending.length > 0 ? (
        <section>
          <h3 className="text-body-medium-muse text-text-primary">
            {t("Pending approval")}
          </h3>
          <div className="mt-2.5 flex flex-col gap-3">
            {approvalHistory.pending.map((approval) => (
              <PendingApprovalDrawerCard
                key={approval.id}
                approval={approval}
                busy={approvalBusyId === approval.id}
                onDecide={(action) => void decideApproval(approval, action)}
              />
            ))}
          </div>
        </section>
      ) : null}

      <section>
        <h3 className="mb-1.5 text-body-medium-muse text-text-primary">
          {t("Approval history")}
        </h3>
        {approvalHistory.error ? (
          <AlertBanner tone="error" className="mb-2">
            {t(approvalHistory.error)}
          </AlertBanner>
        ) : null}
        {approvalHistory.loading && approvalHistory.history.length === 0 ? (
          <p className="rounded-12 bg-fill-secondary px-3 py-4 text-footnote text-text-secondary">
            {t("Loading…")}
          </p>
        ) : approvalHistory.history.length === 0 ? (
          <p className="rounded-12 bg-fill-secondary px-3 py-4 text-footnote text-text-secondary">
            {t("No approval history yet")}
          </p>
        ) : (
          <div data-testid="approval-history-list" className="flex flex-col">
            {approvalHistory.history.map((approval) => (
              <ApprovalHistoryItem
                key={approval.id}
                approval={approval}
                revoking={revokingId === approval.id}
                onRevoke={(approvalId) => void revokeApproval(approvalId)}
              />
            ))}
          </div>
        )}
      </section>
    </div>
  );
}
