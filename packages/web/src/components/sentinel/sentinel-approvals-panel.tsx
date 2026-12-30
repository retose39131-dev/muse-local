import { useState } from "react";
import type { ApprovalDecisionRequest, ApprovalDto } from "@muse/shared";
import { useI18n } from "../../lib/i18n";
import { cn } from "../../lib/utils";
import { ApprovalCard } from "../approval-card";
import { ApprovalBatchBar } from "../common/approval-batch-bar";
import { ApprovalHistoryItem } from "../common/approval-history-item";
import { Card } from "../ui/card";
import { EmptyState } from "../ui/empty-state";
import { SegmentedControl } from "../ui/segmented-control";
import {
  APPROVAL_HISTORY_FILTER_TABS,
  countApprovalHistory,
  filterApprovalHistory,
  type ApprovalHistoryFilterTab,
} from "./sentinel-view-model";

const APPROVAL_HISTORY_FILTER_LABELS: Record<
  ApprovalHistoryFilterTab,
  string
> = {
  all: "All",
  approved: "Approved",
  denied: "Denied & expired",
  revocable: "Revocable",
};

export function SentinelApprovalsPanel({
  embedded = false,
  pendingApprovals,
  approvalHistory,
  approvalPendingId,
  revokingApprovalId,
  denyAllBusy = false,
  onDecide,
  onRevoke,
  onDenyAll,
  onViewAuditRun,
}: {
  embedded?: boolean;
  pendingApprovals: ApprovalDto[];
  approvalHistory: ApprovalDto[];
  approvalPendingId: string | null;
  revokingApprovalId: string | null;
  denyAllBusy?: boolean;
  onDecide: (
    approvalId: string,
    request: ApprovalDecisionRequest,
  ) => Promise<boolean>;
  onRevoke: (approvalId: string) => void;
  onDenyAll?: () => void;
  onViewAuditRun?: (runId: string) => void;
}) {
  const { t } = useI18n();
  const [activeFilter, setActiveFilter] =
    useState<ApprovalHistoryFilterTab>("all");
  const counts = countApprovalHistory(approvalHistory);
  const filteredHistory = filterApprovalHistory(approvalHistory, activeFilter);
  const pendingCount = pendingApprovals.length;
  const summaryLabel =
    pendingCount === 1
      ? t("{count} pending approval", { count: 1 })
      : t("{count} pending approvals", { count: pendingCount });
  return (
    <>
      {pendingCount > 0 ? (
        <section
          aria-labelledby="pending-approvals-heading"
          data-testid="sentinel-pending-approvals"
          className="flex flex-col gap-2"
        >
          <h2
            id="pending-approvals-heading"
            className="text-subheadline-emphasized text-text-secondary"
          >
            {t("Pending approvals")}
          </h2>
          <ApprovalBatchBar
            pendingCount={pendingCount}
            busy={denyAllBusy}
            summaryLabel={summaryLabel}
            denyAllLabel={t("Deny all")}
            testId="sentinel-approval-batch-bar"
            onDenyAll={pendingCount >= 2 && onDenyAll ? onDenyAll : undefined}
          />
          <div className={cn("grid gap-3", !embedded && "lg:grid-cols-2")}>
            {pendingApprovals.map((approval) => (
              <ApprovalCard
                key={approval.id}
                approval={approval}
                pending={approvalPendingId === approval.id}
                onDecide={onDecide}
              />
            ))}
          </div>
        </section>
      ) : null}

      <section
        aria-labelledby="approval-history-heading"
        data-testid="sentinel-approval-history"
        className="flex flex-col gap-2"
      >
        <h2
          id="approval-history-heading"
          className="text-subheadline-emphasized text-text-secondary"
        >
          {t("Approval history")}
        </h2>
        <SegmentedControl
          size="sm"
          ariaLabel={t("Approval history")}
          value={activeFilter}
          onChange={setActiveFilter}
          className="inline-flex w-fit max-w-full"
          options={APPROVAL_HISTORY_FILTER_TABS.map((tab) => ({
            id: tab,
            testId: `approval-history-filter-${tab}`,
            label: `${t(APPROVAL_HISTORY_FILTER_LABELS[tab])} ${counts[tab]}`,
          }))}
        />
        {approvalHistory.length === 0 ? (
          <EmptyState
            variant="dashed"
            testId="sentinel-approval-history-empty"
            description={t("No approval history yet")}
            className="py-5"
          />
        ) : filteredHistory.length === 0 ? (
          <EmptyState
            variant="dashed"
            testId="sentinel-approval-history-filtered-empty"
            description={t("No approval history matches this filter.")}
            className="py-5"
          />
        ) : (
          <Card variant="grouped" className="flex flex-col gap-1 p-3">
            {filteredHistory.map((approval) => (
              <ApprovalHistoryItem
                key={approval.id}
                approval={approval}
                revoking={revokingApprovalId === approval.id}
                onRevoke={onRevoke}
                onViewAuditRun={onViewAuditRun}
              />
            ))}
          </Card>
        )}
      </section>
    </>
  );
}
