import { useCallback, useEffect, useMemo, useState } from "react";
import type {
  ApprovalDecisionRequest,
  ApprovalDto,
} from "@muse/shared";
import { api } from "../lib/api";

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

  const refresh = useCallback(async () => {
    try {
      const result = await api.approvals({ status: "all" });
      setApprovals(sortPendingFirst(result.approvals));
      setError(null);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Unable to load approvals");
    } finally {
      setLoading(false);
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
      setApprovals((current) =>
        sortPendingFirst(
          current.some((item) => item.id === approvalId)
            ? current.map((item) => (item.id === approvalId ? result.approval : item))
            : [...current, result.approval],
        ),
      );
      return true;
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Unable to decide approval");
      return false;
    }
  }, []);

  const revoke = useCallback(async (approvalId: string): Promise<boolean> => {
    try {
      const result = await api.revokeApproval(approvalId);
      setApprovals((current) =>
        current.map((item) =>
          item.id === approvalId ? result.approval : item,
        ),
      );
      return true;
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Unable to revoke approval");
      return false;
    }
  }, []);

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
