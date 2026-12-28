import { useCallback, useEffect, useRef, useState, type FormEvent } from "react";
import type {
  ApprovalDecisionRequest,
  ApprovalDto,
  AuditLogListResponse,
  PolicyDto,
  PolicyEffect,
} from "@muse/shared";
import { api } from "../lib/api";
import type { SentinelAuditExportFormat } from "../lib/api/sentinel";
import { downloadTextFile } from "../lib/download";
import { errorMessage } from "../lib/errors";
import { useI18n } from "../lib/i18n";
import { useRealtimeEvents } from "./use-realtime-events";

const EMPTY_AUDIT_FILTERS = { decision: "", source: "", reasonCode: "", target: "", runId: "", from: "", to: "" };

export interface PolicyFormState {
  name: string;
  effect: PolicyEffect;
  target: string;
  connector: string;
  action: string;
  host: string;
  method: string;
  path: string;
  description: string;
  enabled: boolean;
}

export const EMPTY_POLICY_FORM: PolicyFormState = {
  name: "",
  effect: "ask",
  target: "",
  connector: "",
  action: "",
  host: "",
  method: "",
  path: "",
  description: "",
  enabled: true,
};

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

export function policyToForm(policy: PolicyDto): PolicyFormState {
  return {
    name: policy.name,
    effect: policy.effect,
    target: policy.target ?? "",
    connector: policy.connector ?? "",
    action: policy.action ?? "",
    host: policy.host ?? "",
    method: policy.method ?? "",
    path: policy.path ?? "",
    description: policy.description ?? "",
    enabled: policy.enabled,
  };
}

export function useSentinel() {
  const { t } = useI18n();
  const [policies, setPolicies] = useState<PolicyDto[]>([]);
  const [audit, setAudit] = useState<AuditLogListResponse | null>(null);
  const [pendingApprovals, setPendingApprovals] = useState<ApprovalDto[]>([]);
  const [approvalHistory, setApprovalHistory] = useState<ApprovalDto[]>([]);
  const [revokingApprovalId, setRevokingApprovalId] = useState<string | null>(
    null,
  );
  const [approvalPendingId, setApprovalPendingId] = useState<string | null>(
    null,
  );
  const [loading, setLoading] = useState(true);
  const [notice, setNotice] = useState<{
    kind: "ok" | "error";
    text: string;
  } | null>(null);
  const [form, setForm] = useState<PolicyFormState>(EMPTY_POLICY_FORM);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [filters, setFilters] = useState({ ...EMPTY_AUDIT_FILTERS });
  const [appliedFilters, setAppliedFilters] = useState({
    ...EMPTY_AUDIT_FILTERS,
  });
  const [exportingFormat, setExportingFormat] =
    useState<SentinelAuditExportFormat | null>(null);
  const auditRequestSeqRef = useRef(0);
  const mountedRef = useRef(true);
  const exportingRef = useRef(false);
  const appliedFiltersRef = useRef(appliedFilters);
  appliedFiltersRef.current = appliedFilters;

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      auditRequestSeqRef.current += 1;
    };
  }, []);

  const loadAudit = useCallback(
    async (nextFilters = filters) => {
      const requestId = ++auditRequestSeqRef.current;
      const snapshot = { ...nextFilters };
      try {
        const result = await api.sentinelAudit({
          decision: snapshot.decision,
          source: snapshot.source,
          reasonCode: snapshot.reasonCode,
          target: snapshot.target.trim(),
          runId: snapshot.runId.trim(),
          from: snapshot.from.trim(),
          to: snapshot.to.trim(),
        });
        if (!mountedRef.current || requestId !== auditRequestSeqRef.current) return;
        setAudit(result);
        setAppliedFilters(snapshot);
      } catch (error) {
        if (!mountedRef.current || requestId !== auditRequestSeqRef.current) return;
        setNotice({ kind: "error", text: errorMessage(error) });
      }
    },
    [filters],
  );

  const loadPolicies = useCallback(async () => {
    try {
      const result = await api.sentinelPolicies();
      if (mountedRef.current) setPolicies(result.policies);
    } catch (error) {
      if (mountedRef.current) setNotice({ kind: "error", text: errorMessage(error) });
    }
  }, []);

  const loadApprovals = useCallback(async () => {
    try {
      const result = await api.approvals({ status: "all" });
      if (!mountedRef.current) return;
      const { pending, history } = splitApprovals(result.approvals);
      setPendingApprovals(pending);
      setApprovalHistory(history);
    } catch (error) {
      if (mountedRef.current) setNotice({ kind: "error", text: errorMessage(error) });
    }
  }, []);

  useRealtimeEvents(["approval.created", "approval.updated"], () => {
    void loadApprovals();
  });

  useEffect(() => {
    let cancelled = false;
    const initialAuditSeq = ++auditRequestSeqRef.current;
    const load = async () => {
      try {
        const [policyResult, auditResult, approvalResult] = await Promise.all([
          api.sentinelPolicies(),
          api.sentinelAudit(),
          api.approvals({ status: "all" }),
        ]);
        if (cancelled) return;
        setPolicies(policyResult.policies);
        if (initialAuditSeq === auditRequestSeqRef.current) {
          setAudit(auditResult);
          setAppliedFilters({ ...EMPTY_AUDIT_FILTERS });
        }
        const { pending, history } = splitApprovals(approvalResult.approvals);
        setPendingApprovals(pending);
        setApprovalHistory(history);
      } catch (error) {
        if (cancelled) return;
        setNotice({ kind: "error", text: errorMessage(error) });
      } finally {
        if (!cancelled) setLoading(false);
      }
    };
    void load();
    return () => {
      cancelled = true;
    };
  }, []);

  const resetForm = useCallback(() => {
    setForm(EMPTY_POLICY_FORM);
    setEditingId(null);
  }, []);

  const handleSubmit = useCallback(
    async (event: FormEvent<HTMLFormElement>) => {
      event.preventDefault();
      if (busy) return;
      setBusy(true);
      setNotice(null);
      const payload = {
        name: form.name.trim(),
        effect: form.effect,
        target: form.target.trim() || null,
        connector: form.connector.trim() || null,
        action: form.action.trim() || null,
        host: form.host.trim() || null,
        method: form.method.trim() || null,
        path: form.path.trim() || null,
        description: form.description.trim() || null,
        enabled: form.enabled,
      };
      try {
        if (editingId) {
          const result = await api.updatePolicy(editingId, payload);
          if (!mountedRef.current) return;
          setPolicies((current) =>
            current.map((policy) => (policy.id === editingId ? result.policy : policy)),
          );
          setNotice({
            kind: "ok",
            text: t('Policy "{name}" updated.', { name: result.policy.name }),
          });
        } else {
          const result = await api.createPolicy(payload);
          if (!mountedRef.current) return;
          setPolicies((current) => [...current, result.policy]);
          setNotice({
            kind: "ok",
            text: t('Policy "{name}" created.', { name: result.policy.name }),
          });
        }
        resetForm();
        await loadPolicies();
      } catch (error) {
        if (mountedRef.current) setNotice({ kind: "error", text: errorMessage(error) });
      } finally {
        if (mountedRef.current) setBusy(false);
      }
    },
    [busy, editingId, form, loadPolicies, resetForm, t],
  );

  const handleDelete = useCallback(
    async (policy: PolicyDto) => {
      if (busy) return;
      setBusy(true);
      setNotice(null);
      try {
        await api.deletePolicy(policy.id);
        if (!mountedRef.current) return;
        setPolicies((current) => current.filter((item) => item.id !== policy.id));
        if (editingId === policy.id) resetForm();
        setNotice({ kind: "ok", text: t('Policy "{name}" deleted.', { name: policy.name }) });
      } catch (error) {
        if (mountedRef.current) setNotice({ kind: "error", text: errorMessage(error) });
      } finally {
        if (mountedRef.current) setBusy(false);
      }
    },
    [busy, editingId, resetForm, t],
  );

  const handleMove = useCallback(
    async (index: number, direction: -1 | 1) => {
      const target = index + direction;
      if (target < 0 || target >= policies.length || busy) return;
      const next = [...policies];
      const moved = next[index];
      const swapped = next[target];
      if (!moved || !swapped) return;
      next[index] = swapped;
      next[target] = moved;
      setBusy(true);
      setNotice(null);
      try {
        const result = await api.reorderPolicies(next.map((policy) => policy.id));
        if (!mountedRef.current) return;
        setPolicies(result.policies);
        setNotice({ kind: "ok", text: t("Policy order updated.") });
      } catch (error) {
        if (mountedRef.current) setNotice({ kind: "error", text: errorMessage(error) });
      } finally {
        if (mountedRef.current) setBusy(false);
      }
    },
    [busy, policies, t],
  );

  const handleToggleEnabled = useCallback(
    async (policy: PolicyDto) => {
      if (busy) return;
      setBusy(true);
      setNotice(null);
      try {
        const result = await api.updatePolicy(policy.id, { enabled: !policy.enabled });
        if (!mountedRef.current) return;
        setPolicies((current) =>
          current.map((item) => (item.id === policy.id ? result.policy : item)),
        );
      } catch (error) {
        if (mountedRef.current) setNotice({ kind: "error", text: errorMessage(error) });
      } finally {
        if (mountedRef.current) setBusy(false);
      }
    },
    [busy],
  );

  const handleApplyFilters = useCallback(
    async (event: FormEvent<HTMLFormElement>) => {
      event.preventDefault();
      await loadAudit(filters);
    },
    [filters, loadAudit],
  );

  const handleQuickFilterSource = useCallback(
    (source: string) => {
      const nextFilters = { ...appliedFiltersRef.current, source };
      setFilters(nextFilters);
      void loadAudit(nextFilters);
    },
    [loadAudit],
  );

  const handleResetFilters = useCallback(() => {
    const nextFilters = { ...EMPTY_AUDIT_FILTERS };
    setFilters(nextFilters);
    void loadAudit(nextFilters);
  }, [loadAudit]);

  // Jump from a historical Approval into the Sentinel audit stream for that Run.
  const handleFilterAuditByRun = useCallback((runId: string) => {
    const nextFilters = { ...EMPTY_AUDIT_FILTERS, runId };
    setFilters(nextFilters);
    void loadAudit(nextFilters);
  }, [loadAudit]);

  const handleExportAudit = useCallback(
    async (format: SentinelAuditExportFormat) => {
      if (exportingRef.current) return;
      exportingRef.current = true;
      setExportingFormat(format);
      setNotice(null);
      try {
        const content = await api.exportSentinelAudit(
          {
            decision: appliedFilters.decision,
            source: appliedFilters.source,
            reasonCode: appliedFilters.reasonCode,
            target: appliedFilters.target.trim(),
            runId: appliedFilters.runId.trim(),
            from: appliedFilters.from.trim(),
            to: appliedFilters.to.trim(),
          },
          format,
        );
        if (!mountedRef.current) return;
        downloadTextFile(
          `sentinel-audit-export.${format}`,
          content,
          format === "csv"
            ? "text/csv;charset=utf-8"
            : "application/json;charset=utf-8",
        );
        setNotice({
          kind: "ok",
          text: t("Audit log exported as {format}.", { format: format.toUpperCase() }),
        });
      } catch (error) {
        if (!mountedRef.current) return;
        setNotice({
          kind: "error",
          text: t("Failed to export audit log: {error}", { error: errorMessage(error) }),
        });
      } finally {
        exportingRef.current = false;
        if (mountedRef.current) setExportingFormat(null);
      }
    },
    [appliedFilters, t],
  );

  const handleDecideApproval = useCallback(
    async (approvalId: string, request: ApprovalDecisionRequest): Promise<boolean> => {
      if (approvalPendingId) return false;
      setApprovalPendingId(approvalId);
      setNotice(null);
      try {
        const result = await api.decideApproval(approvalId, request);
        if (!mountedRef.current) return false;
        setPendingApprovals((current) => current.filter((a) => a.id !== approvalId));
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
        if (mountedRef.current) setNotice({ kind: "error", text: errorMessage(error) });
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
        if (mountedRef.current) setNotice({ kind: "error", text: errorMessage(error) });
        return false;
      } finally {
        if (mountedRef.current) setRevokingApprovalId(null);
      }
    },
    [loadAudit, revokingApprovalId, t],
  );

  return {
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
    appliedFilters,
    exportingFormat,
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
    handleFilterAuditByRun,
    handleExportAudit,
    handleDecideApproval,
    handleRevokeApproval,
  };
}
