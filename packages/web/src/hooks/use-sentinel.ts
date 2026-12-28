import { useCallback, useEffect, useRef, useState } from "react";
import type { ApprovalDecisionRequest, ApprovalDto } from "@muse/shared";
import { api } from "../lib/api";
import { errorMessage } from "../lib/errors";
import { useI18n } from "../lib/i18n";
import { useRealtimeEvents } from "./use-realtime-events";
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

function compareApprovalRecency(a: ApprovalDto, b: ApprovalDto): number {
  const aTime = a.decidedAt ?? a.createdAt;
  const bTime = b.decidedAt ?? b.createdAt;
  return aTime < bTime ? 1 : aTime > bTime ? -1 : 0;
}

function splitApprovals(approvals: ApprovalDto[]): {
  pending: ApprovalDto[];
  history: ApprovalDto[];
} {
  const pending = approvals.filter(
    (approval) => approval.status === "pending",
  );
  const history = approvals
    .filter((approval) => approval.status !== "pending")
    .sort(compareApprovalRecency);
  return { pending, history };
}

function sortApprovalHistory(approvals: ApprovalDto[]): ApprovalDto[] {
  return [...approvals].sort(compareApprovalRecency);
}

export function useSentinel() {
  const { t } = useI18n();
  const mountedRef = useRef(true);
  const [pendingApprovals, setPendingApprovals] = useState<ApprovalDto[]>([]);
  const [approvalHistory, setApprovalHistory] = useState<ApprovalDto[]>([]);
  const [revokingApprovalId, setRevokingApprovalId] = useState<string | null>(
    null,
  );
  const [approvalPendingId, setApprovalPendingId] = useState<string | null>(
    null,
  );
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
  const { setPolicies } = policyState;
  const { beginAuditRequest, applyInitialAudit, loadAudit } = auditState;

  const loadApprovals = useCallback(async () => {
    try {
      const result = await api.approvals({ status: "all" });
      if (!mountedRef.current) return;
      const { pending, history } = splitApprovals(result.approvals);
      setPendingApprovals(pending);
      setApprovalHistory(history);
    } catch (error) {
      if (mountedRef.current) {
        setNotice({ kind: "error", text: errorMessage(error) });
      }
    }
  }, []);

  useRealtimeEvents(["approval.created", "approval.updated"], () => {
    void loadApprovals();
  });

  useEffect(() => {
    let cancelled = false;
    const initialAuditSeq = beginAuditRequest();
    const load = async () => {
      try {
        const [policyResult, auditResult, approvalResult] = await Promise.all([
          api.sentinelPolicies(),
          api.sentinelAudit(),
          api.approvals({ status: "all" }),
        ]);
        if (cancelled || !mountedRef.current) return;
        setPolicies(policyResult.policies);
        applyInitialAudit(initialAuditSeq, auditResult);
        const { pending, history } = splitApprovals(approvalResult.approvals);
        setPendingApprovals(pending);
        setApprovalHistory(history);
      } catch (error) {
        if (cancelled || !mountedRef.current) return;
        setNotice({ kind: "error", text: errorMessage(error) });
      } finally {
        if (!cancelled && mountedRef.current) setLoading(false);
      }
    };
    void load();
    return () => {
      cancelled = true;
    };
  }, [applyInitialAudit, beginAuditRequest, setPolicies]);

  const handleDecideApproval = useCallback(
    async (
      approvalId: string,
      request: ApprovalDecisionRequest,
    ): Promise<boolean> => {
      if (approvalPendingId) return false;
      setApprovalPendingId(approvalId);
      setNotice(null);
      try {
        const result = await api.decideApproval(approvalId, request);
        if (!mountedRef.current) return false;
        setPendingApprovals((current) =>
          current.filter((a) => a.id !== approvalId),
        );
        if (result.approval.status !== "pending") {
          setApprovalHistory((current) =>
            sortApprovalHistory([
              result.approval,
              ...current.filter((approval) => approval.id !== approvalId),
            ]),
          );
        }
        setNotice({
          kind: "ok",
          text: t("Approval {status} for {target}.", {
            status: t(result.approval.status),
            target: result.approval.target,
          }),
        });
        await loadAudit();
        return true;
      } catch (error) {
        if (mountedRef.current) {
          setNotice({ kind: "error", text: errorMessage(error) });
        }
        return false;
      } finally {
        if (mountedRef.current) setApprovalPendingId(null);
      }
    },
    [approvalPendingId, loadAudit, t],
  );

  const handleRevokeApproval = useCallback(
    async (approvalId: string): Promise<boolean> => {
      if (revokingApprovalId) return false;
      setRevokingApprovalId(approvalId);
      setNotice(null);
      try {
        const result = await api.revokeApproval(approvalId);
        if (!mountedRef.current) return false;
        setApprovalHistory((current) =>
          current.map((approval) =>
            approval.id === approvalId ? result.approval : approval,
          ),
        );
        setNotice({
          kind: "ok",
          text: t("Revoked persistent allow Policy for {target}.", {
            target: result.approval.target,
          }),
        });
        await loadAudit();
        return true;
      } catch (error) {
        if (mountedRef.current) {
          setNotice({ kind: "error", text: errorMessage(error) });
        }
        return false;
      } finally {
        if (mountedRef.current) setRevokingApprovalId(null);
      }
    },
    [loadAudit, revokingApprovalId, t],
  );

  return {
    policies: policyState.policies,
    audit: auditState.audit,
    pendingApprovals,
    approvalHistory,
    approvalPendingId,
    revokingApprovalId,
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
    loadAudit,
    loadPolicies: policyState.loadPolicies,
    loadApprovals,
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
    handleDecideApproval,
    handleRevokeApproval,
  };
}
