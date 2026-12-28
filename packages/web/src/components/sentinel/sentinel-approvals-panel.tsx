import { useState } from "react";
import type { ApprovalDecisionRequest, ApprovalDto } from "@muse/shared";
import { useI18n } from "../../lib/i18n";
import { ApprovalCard } from "../approval-card";
import { ApprovalHistoryItem } from "../common/approval-history-item";
import { Button } from "../ui/button";
import { Card } from "../ui/card";
import { EmptyState } from "../ui/empty-state";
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
  pendingApprovals,
  approvalHistory,
  approvalPendingId,
  revokingApprovalId,
  onDecide,
  onRevoke,
  onViewAuditRun,
}: {
  pendingApprovals: ApprovalDto[];
  approvalHistory: ApprovalDto[];
  approvalPendingId: string | null;
  revokingApprovalId: string | null;
  onDecide: (
    approvalId: string,
    request: ApprovalDecisionRequest,
  ) => Promise<boolean>;
  onRevoke: (approvalId: string) => void;
  onViewAuditRun?: (runId: string) => void;
}) {
  const { t } = useI18n();
  const [activeFilter, setActiveFilter] =
    useState<ApprovalHistoryFilterTab>("all");
  const counts = countApprovalHistory(approvalHistory);
  const filteredHistory = filterApprovalHistory(approvalHistory, activeFilter);
  return (
    <>
      {pendingApprovals.length > 0 ? (
        <section
          aria-labelledby="pending-approvals-heading"
          data-testid="sentinel-pending-approvals"
          className="mt-6"
        >
          <h2
            id="pending-approvals-heading"
            className="text-[13px] font-semibold uppercase tracking-[0.14em] text-text-secondary"
          >
            {t("Pending approvals")}
          </h2>
          <div className="mt-3 grid gap-3 lg:grid-cols-2">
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
        className="mt-6"
      >
        <h2
          id="approval-history-heading"
          className="text-[13px] font-semibold uppercase tracking-[0.14em] text-text-secondary"
        >
          {t("Approval history")}
        </h2>
        <div className="mt-2 flex flex-wrap items-center gap-1.5">
          {APPROVAL_HISTORY_FILTER_TABS.map((tab) => {
            const active = tab === activeFilter;
            return (
              <Button
                key={tab}
                type="button"
                variant={active ? "default" : "outline"}
                size="sm"
                data-testid={`approval-history-filter-${tab}`}
                aria-pressed={active}
                onClick={() => setActiveFilter(tab)}
              >
                {t(APPROVAL_HISTORY_FILTER_LABELS[tab])} {counts[tab]}
              </Button>
            );
          })}
        </div>
        {approvalHistory.length === 0 ? (
          <EmptyState
            testId="sentinel-approval-history-empty"
            description={t("No approval history yet")}
            className="mt-3 rounded-2xl border border-dashed border-fill-divider py-5"
          />
        ) : filteredHistory.length === 0 ? (
          <EmptyState
            testId="sentinel-approval-history-filtered-empty"
            description={t("No approval history matches this filter.")}
            className="mt-3 rounded-2xl border border-dashed border-fill-divider py-5"
          />
        ) : (
          <Card
            variant="glass"
            className="mt-3 flex flex-col gap-1 p-3 shadow-sm"
          >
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
