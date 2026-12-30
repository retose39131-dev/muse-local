import type { ApprovalDecisionRequest, PolicyDto } from "@muse/shared";
import type { ApprovalHistoryController } from "../../hooks/use-approval-history";
import { useI18n } from "../../lib/i18n";
import { ApprovalCard } from "../approval-card";
import { ApprovalBatchBar } from "../common/approval-batch-bar";
import { ApprovalHistoryItem } from "../common/approval-history-item";
import { AlertBanner } from "../ui/alert-banner";
import { EmptyState } from "../ui/empty-state";
import { Skeleton } from "../ui/skeleton";

export interface DrawerSentinelTabProps {
  approvalHistory: Pick<
    ApprovalHistoryController,
    "pending" | "history" | "loading" | "error"
  >;
  approvalBusyId: string | null;
  revokingId: string | null;
  denyAllBusy?: boolean;
  /** @deprecated No longer rendered; kept optional for legacy callers. */
  policies?: PolicyDto[];
  decideApproval: (
    approvalId: string,
    request: ApprovalDecisionRequest,
  ) => Promise<boolean>;
  revokeApproval: (approvalId: string) => void | Promise<void>;
  onDenyAll?: () => void | Promise<boolean | void>;
  onOpenSettings?: (tab?: "permissions") => void;
}

/**
 * Drawer Tab 1 ("Approvals") matching real Meta Muse:
 * Compact ApprovalCard pending reviews + shared ApprovalBatchBar on top and
 * clean Approval history timeline below.
 */
export function DrawerSentinelTab({
  approvalHistory,
  approvalBusyId,
  revokingId,
  denyAllBusy = false,
  decideApproval,
  revokeApproval,
  onDenyAll,
  onOpenSettings,
}: DrawerSentinelTabProps) {
  const { t } = useI18n();
  const pendingCount = approvalHistory.pending.length;
  const summaryLabel =
    pendingCount === 1
      ? t("{count} pending approval", { count: 1 })
      : t("{count} pending approvals", { count: pendingCount });

  return (
    <div data-testid="assistant-sentinel-panel" className="flex flex-col gap-5">
      {pendingCount > 0 ? (
        <section className="flex flex-col gap-2.5">
          <h3 className="text-body-medium-muse text-text-primary">
            {t("Pending approval")}
          </h3>
          <ApprovalBatchBar
            pendingCount={pendingCount}
            busy={denyAllBusy}
            summaryLabel={summaryLabel}
            denyAllLabel={t("Deny all")}
            consoleLabel={t("Manage permissions")}
            testId="drawer-approval-batch-bar"
            onOpenConsole={
              onOpenSettings ? () => onOpenSettings("permissions") : undefined
            }
            onDenyAll={
              pendingCount >= 2 && onDenyAll
                ? () => void onDenyAll()
                : undefined
            }
          />
          <div className="flex flex-col gap-3">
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
          <div
            data-testid="drawer-approval-history-loading"
            role="status"
            aria-busy="true"
            aria-label={t("Loading…")}
            className="flex flex-col gap-2"
          >
            <Skeleton className="h-14 rounded-12" />
            <Skeleton className="h-14 rounded-12" />
          </div>
        ) : approvalHistory.history.length === 0 ? (
          <EmptyState
            variant="subtle"
            testId="drawer-approval-history-empty"
            description={t("No approval history yet")}
            className="rounded-12 bg-fill-secondary px-3 py-4"
          />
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
