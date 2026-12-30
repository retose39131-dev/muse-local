import { useCallback, useRef, useState, type MutableRefObject } from "react";
import type { ApprovalDecisionRequest, ApprovalDto } from "@muse/shared";
import { api } from "../lib/api";
import { errorMessage } from "../lib/errors";
import { translateError, type Translate } from "../lib/i18n";
import { useRealtimeEvents } from "./use-realtime-events";
import type { SentinelNotice } from "./use-sentinel-policies";

function compareApprovalRecency(a: ApprovalDto, b: ApprovalDto): number {
  const aTime = a.decidedAt ?? a.createdAt;
  const bTime = b.decidedAt ?? b.createdAt;
  return aTime < bTime ? 1 : aTime > bTime ? -1 : 0;
}

function splitApprovals(approvals: ApprovalDto[]): {
  pending: ApprovalDto[];
  history: ApprovalDto[];
} {
  const pending = approvals.filter((approval) => approval.status === "pending");
  const history = approvals
    .filter((approval) => approval.status !== "pending")
    .sort(compareApprovalRecency);
  return { pending, history };
}

function sortApprovalHistory(approvals: ApprovalDto[]): ApprovalDto[] {
  return [...approvals].sort(compareApprovalRecency);
}

export function useSentinelApprovals({
  mountedRef,
  setNotice,
  loadAudit,
  loadPolicies,
  t,
}: {
  mountedRef: MutableRefObject<boolean>;
  setNotice: (notice: SentinelNotice | null) => void;
  loadAudit: () => Promise<void>;
  loadPolicies?: () => Promise<void>;
  t: Translate;
}) {
  const approvalSeqRef = useRef(0);
  const approvalPendingRef = useRef<string | null>(null);
  const revokingApprovalRef = useRef<string | null>(null);
  const denyAllBusyRef = useRef(false);
  const [pendingApprovals, setPendingApprovals] = useState<ApprovalDto[]>([]);
  const [approvalHistory, setApprovalHistory] = useState<ApprovalDto[]>([]);
  const [revokingApprovalId, setRevokingApprovalId] = useState<string | null>(null);
  const [approvalPendingId, setApprovalPendingId] = useState<string | null>(null);
  const [denyAllBusy, setDenyAllBusy] = useState(false);

  const beginApprovalRequest = useCallback(() => ++approvalSeqRef.current, []);

  const applyInitialApprovals = useCallback(
    (requestId: number, approvals: ApprovalDto[]) => {
      if (requestId !== approvalSeqRef.current) return;
      const { pending, history } = splitApprovals(approvals);
      setPendingApprovals(pending);
      setApprovalHistory(history);
    },
    [],
  );

  const loadApprovals = useCallback(async () => {
    const requestId = ++approvalSeqRef.current;
    try {
      const result = await api.approvals({ status: "all" });
      if (!mountedRef.current || requestId !== approvalSeqRef.current) return;
      const { pending, history } = splitApprovals(result.approvals);
      setPendingApprovals(pending);
      setApprovalHistory(history);
    } catch (error) {
      if (!mountedRef.current || requestId !== approvalSeqRef.current) return;
      setNotice({ kind: "error", text: translateError(errorMessage(error)) });
    }
  }, [mountedRef, setNotice]);

  useRealtimeEvents(["approval.created", "approval.updated"], () => {
    void loadApprovals();
  });

  const handleDecideApproval = useCallback(
    async (
      approvalId: string,
      request: ApprovalDecisionRequest,
    ): Promise<boolean> => {
      if (approvalPendingRef.current) return false;
      approvalPendingRef.current = approvalId;
      setApprovalPendingId(approvalId);
      setNotice(null);
      try {
        const result = await api.decideApproval(approvalId, request);
        if (!mountedRef.current) return false;
        approvalSeqRef.current += 1;
        setPendingApprovals((current) =>
          current.filter((a) => a.id !== approvalId),
        );
        if (result.approval.status !== "pending") {
          setApprovalHistory((current) =>
            sortApprovalHistory([
              result.approval,
              ...current.filter((a) => a.id !== approvalId),
            ]),
          );
        }
        const broadScope =
          request.action !== "deny" &&
          (request.remember === true ||
            request.scope === "site" ||
            request.scope === "always" ||
            request.scope === "task");
        setNotice({
          kind: "ok",
          text: t("Approval {status} for {target}.", {
            status: t(result.approval.status),
            target: result.approval.target,
          }),
        });
        await Promise.all([
          loadAudit(),
          ...(broadScope
            ? [loadApprovals(), ...(loadPolicies ? [loadPolicies()] : [])]
            : []),
        ]);
        return true;
      } catch (error) {
        if (mountedRef.current) {
          setNotice({ kind: "error", text: translateError(errorMessage(error)) });
        }
        return false;
      } finally {
        approvalPendingRef.current = null;
        if (mountedRef.current) setApprovalPendingId(null);
      }
    },
    [loadApprovals, loadAudit, loadPolicies, mountedRef, setNotice, t],
  );

  const handleRevokeApproval = useCallback(
    async (approvalId: string): Promise<boolean> => {
      if (revokingApprovalRef.current) return false;
      revokingApprovalRef.current = approvalId;
      setRevokingApprovalId(approvalId);
      setNotice(null);
      try {
        const result = await api.revokeApproval(approvalId);
        if (!mountedRef.current) return false;
        approvalSeqRef.current += 1;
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
        await Promise.all([
          loadAudit(),
          loadApprovals(),
          ...(loadPolicies ? [loadPolicies()] : []),
        ]);
        return true;
      } catch (error) {
        if (mountedRef.current) {
          setNotice({ kind: "error", text: translateError(errorMessage(error)) });
        }
        return false;
      } finally {
        revokingApprovalRef.current = null;
        if (mountedRef.current) setRevokingApprovalId(null);
      }
    },
    [loadApprovals, loadAudit, loadPolicies, mountedRef, setNotice, t],
  );

  const denyAllPending = useCallback(async (): Promise<boolean> => {
    if (denyAllBusyRef.current) return false;
    denyAllBusyRef.current = true;
    setDenyAllBusy(true);
    setNotice(null);
    try {
      const result = await api.denyAllApprovals();
      if (!mountedRef.current) return false;
      await Promise.all([loadApprovals(), loadAudit()]);
      if (!mountedRef.current) return false;
      setNotice({
        kind: "ok",
        text:
          result.count > 0
            ? t("Denied {count} pending approvals.", { count: result.count })
            : t("Denied all pending approvals."),
      });
      return true;
    } catch (error) {
      if (mountedRef.current) {
        setNotice({ kind: "error", text: translateError(errorMessage(error)) });
      }
      return false;
    } finally {
      denyAllBusyRef.current = false;
      if (mountedRef.current) setDenyAllBusy(false);
    }
  }, [loadApprovals, loadAudit, mountedRef, setNotice, t]);

  return {
    pendingApprovals,
    approvalHistory,
    approvalPendingId,
    revokingApprovalId,
    denyAllBusy,
    beginApprovalRequest,
    applyInitialApprovals,
    loadApprovals,
    handleDecideApproval,
    handleRevokeApproval,
    denyAllPending,
  };
}
