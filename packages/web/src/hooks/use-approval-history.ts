import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type {
  ApprovalDecisionRequest,
  ApprovalDto,
} from "@muse/shared";
import { api } from "../lib/api";
import { errorMessage } from "../lib/errors";

function sortPendingFirst(approvals: ApprovalDto[]): ApprovalDto[] {
  const rank = (item: ApprovalDto): number => {
    if (item.status === "pending") return 0;
    return 1;
  };
  return [...approvals].sort((a, b) => {
    if (rank(a) !== rank(b)) return rank(a) - rank(b);
    const aTime = a.decidedAt ?? a.createdAt;
    const bTime = b.decidedAt ?? b.createdAt;
    return aTime < bTime ? 1 : aTime > bTime ? -1 : 0;
  });
}

export interface ApprovalHistoryController {
  approvals: ApprovalDto[];
  pending: ApprovalDto[];
  history: ApprovalDto[];
  loading: boolean;
  error: string | null;
  refresh: () => Promise<void>;
  decide: (
    approvalId: string,
    request: ApprovalDecisionRequest,
  ) => Promise<boolean>;
  revoke: (approvalId: string) => Promise<boolean>;
}

export function useApprovalHistory(): ApprovalHistoryController {
  const [approvals, setApprovals] = useState<ApprovalDto[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const mountedRef = useRef(true);
  const refreshSeqRef = useRef(0);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      refreshSeqRef.current += 1;
    };
  }, []);

  const refresh = useCallback(async () => {
    const seq = ++refreshSeqRef.current;
    try {
      const result = await api.approvals({ status: "all" });
      if (!mountedRef.current || seq !== refreshSeqRef.current) return;
      setApprovals(sortPendingFirst(result.approvals));
      setError(null);
    } catch (caught) {
      if (!mountedRef.current || seq !== refreshSeqRef.current) return;
      setError(errorMessage(caught, "Unable to load approvals"));
    } finally {
      if (mountedRef.current && seq === refreshSeqRef.current) setLoading(false);
    }
  }, []);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  const decide = useCallback(async (
    approvalId: string,
    request: ApprovalDecisionRequest,
  ): Promise<boolean> => {
    try {
      const result = await api.decideApproval(approvalId, request);
      if (!mountedRef.current) return true;
      refreshSeqRef.current += 1;
      setApprovals((current) =>
        sortPendingFirst(
          current.some((item) => item.id === approvalId)
            ? current.map((item) => (item.id === approvalId ? result.approval : item))
            : [...current, result.approval],
        ),
      );
      const broadScope =
        request.action !== "deny" &&
        (request.remember === true ||
          request.scope === "site" ||
          request.scope === "always" ||
          request.scope === "task");
      if (broadScope) void refresh();
      return true;
    } catch (caught) {
      if (!mountedRef.current) return false;
      setError(errorMessage(caught, "Unable to decide approval"));
      return false;
    }
  }, [refresh]);

  const revoke = useCallback(async (approvalId: string): Promise<boolean> => {
    try {
      const result = await api.revokeApproval(approvalId);
      if (!mountedRef.current) return true;
      refreshSeqRef.current += 1;
      setApprovals((current) =>
        current.map((item) =>
          item.id === approvalId ? result.approval : item,
        ),
      );
      void refresh();
      return true;
    } catch (caught) {
      if (!mountedRef.current) return false;
      setError(errorMessage(caught, "Unable to revoke approval"));
      return false;
    }
  }, [refresh]);

  const pending = useMemo(
    () => approvals.filter((item) => item.status === "pending"),
    [approvals],
  );
  const history = useMemo(
    () => approvals.filter((item) => item.status !== "pending"),
    [approvals],
  );

  return { approvals, pending, history, loading, error, refresh, decide, revoke };
}
