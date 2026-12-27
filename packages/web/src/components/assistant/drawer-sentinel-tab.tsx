import { ShieldCheck } from "lucide-react";
import type { ApprovalDto, PolicyDto } from "@muse/shared";
import type { ApprovalHistoryController } from "../../hooks/use-approval-history";
import { useI18n } from "../../lib/i18n";
import { cn } from "../../lib/utils";
import { AlertBanner } from "../ui/alert-banner";
import { ApprovalHistoryItem } from "../common/approval-history-item";
import { Button } from "../ui/button";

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
    action: "approve" | "deny",
  ) => void | Promise<void>;
  revokeApproval: (approvalId: string) => void | Promise<void>;
  onOpenSettings?: (tab?: "permissions") => void;
}

export function DrawerSentinelTab({
  approvalHistory,
  approvalBusyId,
  revokingId,
  policies,
  decideApproval,
  revokeApproval,
  onOpenSettings,
}: DrawerSentinelTabProps) {
  const { t } = useI18n();
  return (
          <div data-testid="assistant-sentinel-panel" className="flex flex-col gap-5">
            {approvalHistory.pending.length > 0 ? (
              <section>
                <div className="flex items-center gap-2">
                  <h3 className="text-body-medium-muse text-text-primary">
                    {t("Pending approval")}
                  </h3>
                  <span className="rounded-full bg-status-success-tint px-2 py-0.5 text-caption-2 font-medium text-text-warning">
                    {approvalHistory.pending.length}
                  </span>
                </div>
                <div className="mt-2 flex flex-col gap-2">
                  {approvalHistory.pending.map((approval) => (
                    <div
                      key={approval.id}
                      data-testid="drawer-approval-item"
                      className="rounded-16 bg-fill-secondary-elevated p-3"
                    >
                      <button
                        type="button"
                        onClick={() => onOpenSettings?.("permissions")}
                        className="block w-full text-left"
                      >
                        <span className="block truncate text-footnote-medium text-text-primary">
                          {approval.humanTitle}
                        </span>
                        <span className="mt-0.5 line-clamp-2 block text-caption-1 leading-4 text-text-secondary">
                          {approval.humanDescription}
                        </span>
                      </button>
                      <div className="mt-2 flex gap-1.5">
                        <button
                          type="button"
                          data-testid="drawer-approval-deny"
                          disabled={approvalBusyId === approval.id}
                          onClick={() => void decideApproval(approval, "deny")}
                          className="h-7 flex-1 rounded-full bg-fill-primary text-caption-1 font-medium text-text-primary shadow-elevation-1"
                        >
                          {t("Deny")}
                        </button>
                        <button
                          type="button"
                          data-testid="drawer-approval-approve"
                          disabled={approvalBusyId === approval.id}
                          onClick={() => void decideApproval(approval, "approve")}
                          className="h-7 flex-1 rounded-full bg-[var(--accent-action)] text-caption-1 font-semibold text-white"
                        >
                          {t("Allow")}
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              </section>
            ) : null}

            <section>
              <h3 className="mb-1 text-body-medium-muse text-text-primary">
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
                <div
                  data-testid="approval-history-list"
                  className="flex flex-col"
                >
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
              <Button
                type="button"
                size="sm"
                data-testid="drawer-open-sentinel"
                variant="secondary"
                onClick={() => onOpenSettings?.("permissions")}
                className="mt-3 h-9 w-full"
              >
                <ShieldCheck className="size-3.5" />
                {t("Open Sentinel")}
              </Button>
            </section>

            <section>
              <h3 className="text-body-medium-muse text-text-primary">
                {t("Policies")}
              </h3>
              <div className="mt-2 flex flex-wrap gap-2">
                {(["allow", "ask", "deny"] as const).map((effect) => {
                  const count = policies.filter(
                    (policy) => policy.effect === effect,
                  ).length;
                  return (
                    <span
                      key={effect}
                      className={cn(
                        "inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-caption-1 font-medium",
                        effect === "allow"
                          ? "bg-status-success-tint text-text-success"
                          : effect === "ask"
                            ? "bg-[color-mix(in_srgb,var(--text-warning)_10%,transparent)] text-text-warning"
                            : "bg-[color-mix(in_srgb,var(--text-destructive)_9%,transparent)] text-text-destructive",
                      )}
                    >
                      {t(
                        effect === "allow"
                          ? "Allow"
                          : effect === "ask"
                            ? "Ask"
                            : "Deny",
                      )}
                      <span className="font-mono">{count}</span>
                    </span>
                  );
                })}
              </div>
            </section>
          </div>
  );
}
