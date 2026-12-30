import type { ApprovalDecisionRequest, PolicyDto } from "@muse/shared";
import type { ApprovalHistoryController } from "../../hooks/use-approval-history";
import { useI18n } from "../../lib/i18n";
import { ApprovalCard } from "../approval-card";
import { ApprovalHistoryItem } from "../common/approval-history-item";
import { AlertBanner } from "../ui/alert-banner";

export interface DrawerSentinelTabProps {
  approvalHistory: Pick<
    ApprovalHistoryController,
    "pending" | "history" | "loading" | "error"
  >;
  approvalBusyId: string | null;
  revokingId: string | null;
  policies: PolicyDto[];
  decideApproval: (
    approvalId: string,
    request: ApprovalDecisionRequest,
  ) => Promise<boolean>;
  revokeApproval: (approvalId: string) => void | Promise<void>;
  onOpenSettings?: (tab?: "permissions") => void;
}

/**
 * Drawer Tab 1 ("Approvals") matching real Meta Muse:
 * Full compact ApprovalCard pending reviews on top + clean Approval history timeline below,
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
              <div
                key={approval.id}
                data-testid="drawer-approval-item"
                className="min-w-0"
              >
                <ApprovalCard
                  approval={approval}
                  pending={approvalBusyId === approval.id}
                  onDecide={decideApproval}
                  density="compact"
                />
              </div>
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
