import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type Dispatch,
  type SetStateAction,
} from "react";
import type {
  ApprovalDecisionRequest,
  MainChatStateResponse,
} from "@muse/shared";
import { api } from "../lib/api";
import { errorMessage } from "../lib/errors";
import {
  applyHttpRunUpdate,
  upsertApproval,
} from "../lib/thread-chat-reducer";
import {
  useThreadMessageActions,
  type ThreadMessageActions,
} from "./use-thread-message-actions";

export type { ThreadMessageActions };

export interface ThreadChatActions extends ThreadMessageActions {
  actionPending: "pause" | "cancel" | "relax" | null;
  approvalPendingId: string | null;
  pauseActiveRun: () => Promise<void>;
  cancelActiveRun: () => Promise<void>;
  stopRun: (runId: string, action: "pause" | "cancel") => Promise<void>;
  relaxRunBudget: (runId: string) => Promise<void>;
  decideApproval: (
    approvalId: string,
    request: ApprovalDecisionRequest,
  ) => Promise<boolean>;
  deleteArtifact: (artifactId: string) => Promise<boolean>;
}

export function useThreadChatActions({
  threadId,
  state,
  setState,
  setError,
}: {
  threadId: string;
  state: MainChatStateResponse | null;
  setState: Dispatch<SetStateAction<MainChatStateResponse | null>>;
  setError: Dispatch<SetStateAction<string | null>>;
}): ThreadChatActions {
  const [actionPending, setActionPending] = useState<
    "pause" | "cancel" | "relax" | null
  >(null);
  const [approvalPendingId, setApprovalPendingId] = useState<string | null>(
    null,
  );
  const mountedRef = useRef(true);
  const actionPendingRef = useRef<"pause" | "cancel" | "relax" | null>(null);
  const approvalPendingRef = useRef<string | null>(null);
  const deleteArtifactPendingRef = useRef<Set<string>>(new Set());

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  const messageActions = useThreadMessageActions({
    threadId,
    state,
    setState,
    setError,
  });

  const stopRun = useCallback(
    async (runId: string, action: "pause" | "cancel") => {
      if (actionPendingRef.current) return;
      actionPendingRef.current = action;
      setActionPending(action);
      setError(null);
      try {
        const updated =
          action === "pause"
            ? await api.pauseRun(runId)
            : await api.cancelRun(runId);
        if (!mountedRef.current) return;
        setState((current) =>
          current ? applyHttpRunUpdate(current, updated) : current,
        );
      } catch (caught) {
        if (mountedRef.current) {
          setError(
            errorMessage(
              caught,
              action === "pause"
                ? "Unable to pause the Run"
                : "Unable to cancel the Run",
            ),
          );
        }
      } finally {
        actionPendingRef.current = null;
        if (mountedRef.current) setActionPending(null);
      }
    },
    [setError, setState],
  );

  const relaxRunBudget = useCallback(
    async (runId: string) => {
      if (actionPendingRef.current) return;
      actionPendingRef.current = "relax";
      setActionPending("relax");
      setError(null);
      try {
        const updated = await api.relaxRunBudget(runId);
        if (!mountedRef.current) return;
        setState((current) =>
          current ? applyHttpRunUpdate(current, updated, true) : current,
        );
      } catch (caught) {
        if (mountedRef.current) {
          setError(errorMessage(caught, "Unable to raise the Run budget"));
        }
      } finally {
        actionPendingRef.current = null;
        if (mountedRef.current) setActionPending(null);
      }
    },
    [setError, setState],
  );

  const pauseActiveRun = useCallback(async () => {
    const run = state?.activeRun;
    if (!run) return;
    await stopRun(run.id, "pause");
  }, [state?.activeRun, stopRun]);

  const cancelActiveRun = useCallback(async () => {
    const run = state?.activeRun;
    if (!run) return;
    await stopRun(run.id, "cancel");
  }, [state?.activeRun, stopRun]);

  const decideApproval = useCallback(
    async (
      approvalId: string,
      request: ApprovalDecisionRequest,
    ): Promise<boolean> => {
      if (approvalPendingRef.current) return false;
      approvalPendingRef.current = approvalId;
      setApprovalPendingId(approvalId);
      setError(null);
      try {
        const response = await api.decideApproval(approvalId, request);
        if (!mountedRef.current) return false;
        setState((current) =>
          current
            ? {
                ...current,
                approvals: upsertApproval(
                  current.approvals ?? [],
                  response.approval,
                ),
              }
            : current,
        );
        return true;
      } catch (caught) {
        if (mountedRef.current) {
          setError(errorMessage(caught, "Unable to record approval decision"));
        }
        return false;
      } finally {
        approvalPendingRef.current = null;
        if (mountedRef.current) setApprovalPendingId(null);
      }
    },
    [setError, setState],
  );

  const deleteArtifact = useCallback(
    async (artifactId: string): Promise<boolean> => {
      if (deleteArtifactPendingRef.current.has(artifactId)) return false;
      deleteArtifactPendingRef.current.add(artifactId);
      try {
        await api.deleteArtifact(artifactId);
        if (!mountedRef.current) return false;
        setState((current) =>
          current
            ? {
                ...current,
                artifacts: (current.artifacts ?? []).filter(
                  (item) => item.id !== artifactId,
                ),
              }
            : current,
        );
        return true;
      } catch (caught) {
        if (mountedRef.current) {
          setError(errorMessage(caught, "Unable to delete Artifact"));
        }
        return false;
      } finally {
        deleteArtifactPendingRef.current.delete(artifactId);
      }
    },
    [setError, setState],
  );

  return {
    ...messageActions,
    actionPending,
    approvalPendingId,
    pauseActiveRun,
    cancelActiveRun,
    stopRun,
    relaxRunBudget,
    decideApproval,
    deleteArtifact,
  };
}
