import { useEffect, useRef } from "react";
import { RefreshCw, ShieldCheck } from "lucide-react";
import type { PolicyDto } from "@muse/shared";
import {
  EMPTY_POLICY_FORM,
  policyToForm,
  useSentinel,
  type PolicyFormState,
} from "../../hooks/use-sentinel";
import { useI18n } from "../../lib/i18n";
import { AlertBanner } from "../ui/alert-banner";
import { Button } from "../ui/button";
import { SentinelApprovalsPanel } from "../sentinel/sentinel-approvals-panel";
import { SentinelAuditPanel } from "../sentinel/sentinel-audit-panel";
import { SentinelPoliciesPanel } from "../sentinel/sentinel-policies-panel";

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
  const {
    policies,
    audit,
    pendingApprovals,
    approvalHistory,
    approvalPendingId,
    revokingApprovalId,
    loading,
    notice,
    setNotice,
    form,
    setForm,
    editingId,
    setEditingId,
    busy,
    filters,
    setFilters,
    loadAudit,
    loadPolicies,
    loadApprovals,
    resetForm,
    handleSubmit,
    handleDelete,
    handleMove,
    handleToggleEnabled,
    handleApplyFilters,
    handleQuickFilterSource,
    handleResetFilters,
    handleDecideApproval,
    handleRevokeApproval,
  } = useSentinel();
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
      const policy = policies.find((item) => item.id === prefill.policyId);
      if (!policy) return;
      setEditingId(policy.id);
      setForm(policyToForm(policy));
      setNotice(null);
      appliedPrefillRef.current = prefill.nonce;
      focusForm();
      return;
    }
    setEditingId(null);
    setForm({ ...EMPTY_POLICY_FORM, ...prefill.draft });
    setNotice(null);
    appliedPrefillRef.current = prefill.nonce;
    focusForm();
  }, [prefill, policies, setEditingId, setForm, setNotice]);
  const editPolicy = (policy: PolicyDto) => {
    setEditingId(policy.id);
    setForm(policyToForm(policy));
    setNotice(null);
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
            className="ml-auto h-9 rounded-xl"
            onClick={() => {
              void loadPolicies();
              void loadAudit();
              void loadApprovals();
            }}
          >
            <RefreshCw className="size-3.5" />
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

        <SentinelApprovalsPanel
          pendingApprovals={pendingApprovals}
          approvalHistory={approvalHistory}
          approvalPendingId={approvalPendingId}
          revokingApprovalId={revokingApprovalId}
          onDecide={handleDecideApproval}
          onRevoke={(approvalId) => void handleRevokeApproval(approvalId)}
        />

        <div className="mt-8 grid gap-8 lg:grid-cols-[1.1fr_0.9fr]">
          <SentinelPoliciesPanel
            policies={policies}
            loading={loading}
            form={form}
            editingId={editingId}
            busy={busy}
            formRef={policyFormRef}
            onFormPatch={(patch) =>
              setForm((current) => ({ ...current, ...patch }))
            }
            onSubmit={handleSubmit}
            onResetForm={resetForm}
            onEdit={editPolicy}
            onDelete={(policy) => void handleDelete(policy)}
            onMove={(index, direction) => void handleMove(index, direction)}
            onToggleEnabled={(policy) => void handleToggleEnabled(policy)}
          />

          <SentinelAuditPanel
            audit={audit}
            filters={filters}
            onFiltersChange={(next) => setFilters(next)}
            onApplyFilters={handleApplyFilters}
            onQuickFilterSource={handleQuickFilterSource}
            onResetFilters={handleResetFilters}
          />
        </div>
      </div>
    </div>
  );
}
