import { useRef } from "react";
import { RefreshCw, ShieldCheck } from "lucide-react";
import type { AuditLogEntryDto, PolicyDto } from "@muse/shared";
import { focusSentinelPolicyForm, useSentinelPolicyPrefill, type SentinelPolicyPrefill } from "../../hooks/use-sentinel-policy-prefill";
import { EMPTY_POLICY_FORM, policyToForm, useSentinel } from "../../hooks/use-sentinel";
import { useSentinelSimulator } from "../../hooks/use-sentinel-simulator";
import { useI18n } from "../../lib/i18n";
import { cn } from "../../lib/utils";
import { AlertBanner } from "../ui/alert-banner";
import { Button } from "../ui/button";
import { SentinelApprovalsPanel } from "../sentinel/sentinel-approvals-panel";
import { SentinelAuditPanel } from "../sentinel/sentinel-audit-panel";
import { SentinelPoliciesPanel } from "../sentinel/sentinel-policies-panel";
import { SentinelSimulatorPanel } from "../sentinel/sentinel-simulator-panel";
import { auditEntryToPolicyDraft, auditEntryToSimulatorDraft } from "../sentinel/sentinel-view-model";

export type { SentinelPolicyPrefill };

export function SentinelView({ prefill = null, embedded = false }: {
  prefill?: SentinelPolicyPrefill | null;
  embedded?: boolean;
} = {}) {
  const { t } = useI18n();
  const sentinel = useSentinel();
  const { notice } = sentinel;
  const simulator = useSentinelSimulator();
  const policyFormRef = useRef<HTMLFormElement | null>(null);
  const simulatorRef = useRef<HTMLDivElement | null>(null);
  const auditSectionRef = useRef<HTMLDivElement | null>(null);

  useSentinelPolicyPrefill(prefill, sentinel, policyFormRef);

  const editPolicy = (policy: PolicyDto) => {
    sentinel.setEditingId(policy.id);
    sentinel.setForm(policyToForm(policy));
    sentinel.setNotice(null);
  };
  const simulateAuditEntry = (entry: AuditLogEntryDto) => {
    void simulator.simulateDraft(auditEntryToSimulatorDraft(entry));
    simulatorRef.current?.scrollIntoView?.({ behavior: "smooth", block: "start" });
  };
  const createPolicyFromAuditEntry = (entry: AuditLogEntryDto) => {
    sentinel.setEditingId(null);
    sentinel.setForm({ ...EMPTY_POLICY_FORM, ...auditEntryToPolicyDraft(entry) });
    sentinel.setNotice(null);
    focusSentinelPolicyForm(policyFormRef);
  };
  const refreshAll = () => {
    void sentinel.loadPolicies();
    void sentinel.loadAudit();
    void sentinel.loadApprovals();
  };

  return (
    <div className={cn("relative", !embedded && "min-h-full")}>
      {!embedded ? (
        <div aria-hidden="true" className="pointer-events-none absolute inset-x-0 top-0 h-[300px] overflow-hidden">
          <div className="absolute left-1/2 top-[-260px] h-[460px] w-[700px] -translate-x-1/2 rounded-full bg-accent-soft blur-3xl" />
        </div>
      ) : null}

      <div className={cn("relative flex flex-col gap-5", !embedded && "animate-fade-up mx-auto w-full max-w-5xl px-5 pb-16 pt-10 sm:px-8 sm:pt-14")}>
        <div className="flex flex-wrap items-center gap-3">
          {!embedded ? (
            <span className="inline-flex size-11 items-center justify-center rounded-16 border border-fill-divider bg-fill-primary text-text-secondary">
              <ShieldCheck className="size-5" strokeWidth={1.9} aria-hidden="true" />
            </span>
          ) : null}
          <div className="min-w-0 flex-1">
            {!embedded ? <p className="text-caption-1-emphasized text-text-tertiary">{t("Security authority")}</p> : null}
            <h1 className={cn("text-text-primary", embedded ? "text-title-3-emphasized" : "text-page-title")}>
              {t("Sentinel")}
            </h1>
          </div>
          <Button type="button" variant="outline" size="sm" onClick={refreshAll}>
            <RefreshCw data-icon="inline-start" />
            {t("Refresh")}
          </Button>
        </div>
        <p className="max-w-2xl text-subheadline text-text-secondary">
          {t("Policy rules and the immutable outbound audit stream. Explicit Deny beats Allow/Ask; the most specific rule wins before layered defaults.")}
        </p>

        {notice ? <AlertBanner tone={notice.kind} testId="sentinel-notice">{notice.text}</AlertBanner> : null}

        <div ref={simulatorRef}>
          <SentinelSimulatorPanel
            draft={simulator.draft}
            busy={simulator.busy}
            error={simulator.error}
            result={simulator.result}
            onDraftChange={simulator.patchDraft}
            onSimulate={() => void simulator.handleSimulate()}
            onReset={simulator.resetSimulator}
          />
        </div>

        <SentinelApprovalsPanel
          embedded={embedded} pendingApprovals={sentinel.pendingApprovals}
          approvalHistory={sentinel.approvalHistory} approvalPendingId={sentinel.approvalPendingId}
          revokingApprovalId={sentinel.revokingApprovalId} denyAllBusy={sentinel.denyAllBusy}
          onDecide={sentinel.handleDecideApproval}
          onRevoke={(approvalId) => void sentinel.handleRevokeApproval(approvalId)}
          onDenyAll={() => void sentinel.denyAllPending()}
          onViewAuditRun={(runId) => {
            sentinel.handleFilterAuditByRun(runId);
            auditSectionRef.current?.scrollIntoView?.({ behavior: "smooth", block: "start" });
          }}
        />

        <div className={cn(embedded ? "flex flex-col gap-6" : "mt-3 grid gap-8 lg:grid-cols-[1.1fr_0.9fr]")}>
          <SentinelPoliciesPanel
            policies={sentinel.policies}
            loading={sentinel.loading}
            form={sentinel.form}
            editingId={sentinel.editingId}
            busy={sentinel.busy}
            formRef={policyFormRef}
            onFormPatch={(patch) => sentinel.setForm((current) => ({ ...current, ...patch }))}
            onSubmit={sentinel.handleSubmit}
            onResetForm={sentinel.resetForm}
            onEdit={editPolicy}
            onDelete={(policy) => void sentinel.handleDelete(policy)}
            onMove={(index, direction) => void sentinel.handleMove(index, direction)}
            onToggleEnabled={(policy) => void sentinel.handleToggleEnabled(policy)}
          />

          <div ref={auditSectionRef}>
            <SentinelAuditPanel
              audit={sentinel.audit}
              filters={sentinel.filters}
              appliedFilters={sentinel.appliedFilters}
              exportingFormat={sentinel.exportingFormat}
              onFiltersChange={(next) => sentinel.setFilters(next)}
              onApplyFilters={sentinel.handleApplyFilters}
              onQuickFilterSource={sentinel.handleQuickFilterSource}
              onResetFilters={sentinel.handleResetFilters}
              onExportAudit={(format) => void sentinel.handleExportAudit(format)}
              onSimulateEntry={simulateAuditEntry}
              onCreatePolicyFromEntry={createPolicyFromAuditEntry}
            />
          </div>
        </div>
      </div>
    </div>
  );
}
