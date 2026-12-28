import { useEffect, useRef } from "react";
import { RefreshCw, ShieldCheck } from "lucide-react";
import type { PolicyDto } from "@muse/shared";
import { EMPTY_POLICY_FORM, policyToForm, useSentinel, type PolicyFormState } from "../../hooks/use-sentinel";
import { useSentinelSimulator } from "../../hooks/use-sentinel-simulator";
import { useI18n } from "../../lib/i18n";
import { AlertBanner } from "../ui/alert-banner";
import { Button } from "../ui/button";
import { SentinelApprovalsPanel } from "../sentinel/sentinel-approvals-panel";
import { SentinelAuditPanel } from "../sentinel/sentinel-audit-panel";
import { SentinelPoliciesPanel } from "../sentinel/sentinel-policies-panel";
import { SentinelSimulatorPanel } from "../sentinel/sentinel-simulator-panel";

export interface SentinelPolicyPrefill {
  nonce: number;
  mode: "edit" | "new";
  policyId?: string;
  draft?: Partial<PolicyFormState>;
}

export function SentinelView({
  prefill = null,
}: {
  prefill?: SentinelPolicyPrefill | null;
} = {}) {
  const { t } = useI18n();
  const sentinel = useSentinel();
  const { notice } = sentinel;
  const simulator = useSentinelSimulator();
  const policyFormRef = useRef<HTMLFormElement | null>(null);
  const appliedPrefillRef = useRef<number | null>(null);

  useEffect(() => {
    if (!prefill || appliedPrefillRef.current === prefill.nonce) return;
    const focusForm = () => {
      policyFormRef.current?.scrollIntoView?.({
        behavior: "smooth",
        block: "start",
      });
      policyFormRef.current
        ?.querySelector<HTMLInputElement>('[data-testid="policy-name-input"]')
        ?.focus();
    };
    if (prefill.mode === "edit") {
      if (!prefill.policyId) return;
      const policy = sentinel.policies.find((item) => item.id === prefill.policyId);
      if (!policy) return;
      sentinel.setEditingId(policy.id);
      sentinel.setForm(policyToForm(policy));
      sentinel.setNotice(null);
      appliedPrefillRef.current = prefill.nonce;
      focusForm();
      return;
    }
    sentinel.setEditingId(null);
    sentinel.setForm({ ...EMPTY_POLICY_FORM, ...prefill.draft });
    sentinel.setNotice(null);
    appliedPrefillRef.current = prefill.nonce;
    focusForm();
  }, [prefill, sentinel.policies, sentinel.setEditingId, sentinel.setForm, sentinel.setNotice]);
  const editPolicy = (policy: PolicyDto) => {
    sentinel.setEditingId(policy.id);
    sentinel.setForm(policyToForm(policy));
    sentinel.setNotice(null);
  };
  return (
    <div className="relative min-h-full">
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-x-0 top-0 h-[300px] overflow-hidden"
      >
        <div className="absolute left-1/2 top-[-260px] h-[460px] w-[700px] -translate-x-1/2 rounded-full bg-accent-soft blur-3xl" />
      </div>

      <div className="animate-fade-up relative mx-auto w-full max-w-5xl px-5 pb-16 pt-10 sm:px-8 sm:pt-14">
        <div className="flex flex-wrap items-center gap-3">
          <span className="inline-flex size-11 items-center justify-center rounded-2xl border border-fill-divider bg-fill-primary text-text-secondary shadow-sm">
            <ShieldCheck className="size-5" strokeWidth={1.9} />
          </span>
          <div>
            <p className="text-[11px] font-semibold uppercase tracking-[0.18em] text-text-tertiary">
              {t("Security authority")}
            </p>
            <h1 className="text-[28px] font-semibold tracking-[-0.035em] text-text-primary sm:text-[34px]">
              {t("Sentinel")}
            </h1>
          </div>
          <Button
            type="button"
            variant="outline"
            size="sm"
            className="ml-auto"
            onClick={() => {
              void sentinel.loadPolicies();
              void sentinel.loadAudit();
              void sentinel.loadApprovals();
            }}
          >
            <RefreshCw data-icon="inline-start" />
            {t("Refresh")}
          </Button>
        </div>
        <p className="mt-3 max-w-2xl text-[14px] leading-6 text-text-secondary">
          {t(
            "Policy rules and the immutable outbound audit stream. Explicit Deny beats Allow/Ask; the most specific rule wins before layered defaults.",
          )}
        </p>

        {notice ? (
          <AlertBanner tone={notice.kind} testId="sentinel-notice">
            {t(notice.text)}
          </AlertBanner>
        ) : null}

        <SentinelSimulatorPanel
          draft={simulator.draft} busy={simulator.busy} error={simulator.error} result={simulator.result}
          onDraftChange={simulator.patchDraft} onSimulate={() => void simulator.handleSimulate()} onReset={simulator.resetSimulator}
        />

        <SentinelApprovalsPanel
          pendingApprovals={sentinel.pendingApprovals}
          approvalHistory={sentinel.approvalHistory}
          approvalPendingId={sentinel.approvalPendingId}
          revokingApprovalId={sentinel.revokingApprovalId}
          onDecide={sentinel.handleDecideApproval}
          onRevoke={(approvalId) => void sentinel.handleRevokeApproval(approvalId)}
        />

        <div className="mt-8 grid gap-8 lg:grid-cols-[1.1fr_0.9fr]">
          <SentinelPoliciesPanel
            policies={sentinel.policies}
            loading={sentinel.loading}
            form={sentinel.form}
            editingId={sentinel.editingId}
            busy={sentinel.busy}
            formRef={policyFormRef}
            onFormPatch={(patch) =>
              sentinel.setForm((current) => ({ ...current, ...patch }))
            }
            onSubmit={sentinel.handleSubmit}
            onResetForm={sentinel.resetForm}
            onEdit={editPolicy}
            onDelete={(policy) => void sentinel.handleDelete(policy)}
            onMove={(index, direction) => void sentinel.handleMove(index, direction)}
            onToggleEnabled={(policy) => void sentinel.handleToggleEnabled(policy)}
          />

          <SentinelAuditPanel
            audit={sentinel.audit}
            filters={sentinel.filters}
            appliedFilters={sentinel.appliedFilters}
            onFiltersChange={(next) => sentinel.setFilters(next)}
            onApplyFilters={sentinel.handleApplyFilters}
            onQuickFilterSource={sentinel.handleQuickFilterSource}
            onResetFilters={sentinel.handleResetFilters}
          />
        </div>
      </div>
    </div>
  );
}
