import { useEffect, useRef, useState } from "react";
import { api } from "../lib/api";
import { errorMessage } from "../lib/errors";
import { translateError, useI18n } from "../lib/i18n";
import { useSentinelApprovals } from "./use-sentinel-approvals";
import { useSentinelAudit } from "./use-sentinel-audit";
import {
  useSentinelPolicies,
  type SentinelNotice,
} from "./use-sentinel-policies";

export {
  EMPTY_POLICY_FORM,
  policyToForm,
  type PolicyFormState,
} from "./use-sentinel-policies";

export function useSentinel() {
  const { t } = useI18n();
  const mountedRef = useRef(true);
  const [loading, setLoading] = useState(true);
  const [notice, setNotice] = useState<SentinelNotice | null>(null);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  const policyState = useSentinelPolicies({ mountedRef, setNotice, t });
  const auditState = useSentinelAudit({ mountedRef, setNotice, t });
  const approvalState = useSentinelApprovals({
    mountedRef,
    setNotice,
    loadAudit: auditState.loadAudit,
    loadPolicies: policyState.loadPolicies,
    t,
  });
  const { beginPolicyRequest, applyInitialPolicies } = policyState;
  const { beginAuditRequest, applyInitialAudit } = auditState;
  const { beginApprovalRequest, applyInitialApprovals } = approvalState;

  useEffect(() => {
    let cancelled = false;
    const initialPolicySeq = beginPolicyRequest();
    const initialAuditSeq = beginAuditRequest();
    const initialApprovalSeq = beginApprovalRequest();
    const load = async () => {
      try {
        const [policyResult, auditResult, approvalResult] = await Promise.all([
          api.sentinelPolicies(),
          api.sentinelAudit(),
          api.approvals({ status: "all" }),
        ]);
        if (cancelled || !mountedRef.current) return;
        applyInitialPolicies(initialPolicySeq, policyResult.policies);
        applyInitialAudit(initialAuditSeq, auditResult);
        applyInitialApprovals(initialApprovalSeq, approvalResult.approvals);
      } catch (error) {
        if (cancelled || !mountedRef.current) return;
        setNotice({ kind: "error", text: translateError(errorMessage(error)) });
      } finally {
        if (!cancelled && mountedRef.current) setLoading(false);
      }
    };
    void load();
    return () => {
      cancelled = true;
    };
  }, [
    applyInitialApprovals,
    applyInitialAudit,
    applyInitialPolicies,
    beginApprovalRequest,
    beginAuditRequest,
    beginPolicyRequest,
  ]);

  return {
    policies: policyState.policies,
    audit: auditState.audit,
    pendingApprovals: approvalState.pendingApprovals,
    approvalHistory: approvalState.approvalHistory,
    approvalPendingId: approvalState.approvalPendingId,
    revokingApprovalId: approvalState.revokingApprovalId,
    denyAllBusy: approvalState.denyAllBusy,
    loading,
    notice,
    setNotice,
    form: policyState.form,
    setForm: policyState.setForm,
    editingId: policyState.editingId,
    setEditingId: policyState.setEditingId,
    busy: policyState.busy,
    filters: auditState.filters,
    appliedFilters: auditState.appliedFilters,
    exportingFormat: auditState.exportingFormat,
    setFilters: auditState.setFilters,
    loadAudit: auditState.loadAudit,
    loadPolicies: policyState.loadPolicies,
    loadApprovals: approvalState.loadApprovals,
    resetForm: policyState.resetForm,
    handleSubmit: policyState.handleSubmit,
    handleDelete: policyState.handleDelete,
    handleMove: policyState.handleMove,
    handleToggleEnabled: policyState.handleToggleEnabled,
    handleApplyFilters: auditState.handleApplyFilters,
    handleQuickFilterSource: auditState.handleQuickFilterSource,
    handleResetFilters: auditState.handleResetFilters,
    handleFilterAuditByRun: auditState.handleFilterAuditByRun,
    handleExportAudit: auditState.handleExportAudit,
    handleDecideApproval: approvalState.handleDecideApproval,
    handleRevokeApproval: approvalState.handleRevokeApproval,
    denyAllPending: approvalState.denyAllPending,
  };
}
