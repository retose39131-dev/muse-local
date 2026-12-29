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
  const [actionPending, setActionPending] = useState<"pause" | "cancel" | "relax" | null>(null);
  const [approvalPendingId, setApprovalPendingId] = useState<string | null>(null);
  const mountedRef = useRef(true);
  const threadIdRef = useRef(threadId);
  threadIdRef.current = threadId;
  const actionPendingByThreadRef = useRef<Map<string, "pause" | "cancel" | "relax">>(new Map());
  const approvalPendingByThreadRef = useRef<Map<string, string>>(new Map());
  const deleteArtifactPendingRef = useRef<Set<string>>(new Set());

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  useEffect(() => {
    setActionPending(actionPendingByThreadRef.current.get(threadId) ?? null);
    setApprovalPendingId(approvalPendingByThreadRef.current.get(threadId) ?? null);
  }, [threadId]);

  const isCurrentThread = useCallback(
    (activeThreadId: string) => mountedRef.current && threadIdRef.current === activeThreadId,
    [],
  );

  const messageActions = useThreadMessageActions({ threadId, state, setState, setError });

  const runLifecycleAction = useCallback(
    async (
      action: "pause" | "cancel" | "relax",
      request: () => Promise<Awaited<ReturnType<typeof api.pauseRun>>>,
    ) => {
      const activeThreadId = threadId;
      if (actionPendingByThreadRef.current.has(activeThreadId)) return;
      actionPendingByThreadRef.current.set(activeThreadId, action);
      setActionPending(action);
      setError(null);
      try {
        const updated = await request();
        if (!isCurrentThread(activeThreadId)) return;
        setState((current) =>
          current && current.thread.id === activeThreadId
            ? applyHttpRunUpdate(current, updated, action === "relax")
            : current,
        );
      } catch (caught) {
        if (isCurrentThread(activeThreadId)) {
          setError(
            errorMessage(
              caught,
              action === "pause"
                ? "Unable to pause the Run"
                : action === "cancel"
                  ? "Unable to cancel the Run"
                  : "Unable to raise the Run budget",
            ),
          );
        }
      } finally {
        actionPendingByThreadRef.current.delete(activeThreadId);
        if (isCurrentThread(activeThreadId)) setActionPending(null);
      }
    },
    [isCurrentThread, setError, setState, threadId],
  );

  const stopRun = useCallback(
    async (runId: string, action: "pause" | "cancel") =>
      runLifecycleAction(action, () =>
        action === "pause" ? api.pauseRun(runId) : api.cancelRun(runId),
      ),
    [runLifecycleAction],
  );

  const relaxRunBudget = useCallback(
    async (runId: string) =>
      runLifecycleAction("relax", () => api.relaxRunBudget(runId)),
    [runLifecycleAction],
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
    async (approvalId: string, request: ApprovalDecisionRequest): Promise<boolean> => {
      const activeThreadId = threadId;
      if (approvalPendingByThreadRef.current.has(activeThreadId)) return false;
      approvalPendingByThreadRef.current.set(activeThreadId, approvalId);
      setApprovalPendingId(approvalId);
      setError(null);
      try {
        const response = await api.decideApproval(approvalId, request);
        if (!isCurrentThread(activeThreadId)) return false;
        setState((current) =>
          current && current.thread.id === activeThreadId
            ? { ...current, approvals: upsertApproval(current.approvals ?? [], response.approval) }
            : current,
        );
        return true;
      } catch (caught) {
        if (isCurrentThread(activeThreadId)) {
          setError(errorMessage(caught, "Unable to record approval decision"));
        }
        return false;
      } finally {
        approvalPendingByThreadRef.current.delete(activeThreadId);
        if (isCurrentThread(activeThreadId)) setApprovalPendingId(null);
      }
    },
    [isCurrentThread, setError, setState, threadId],
  );

  const deleteArtifact = useCallback(
    async (artifactId: string): Promise<boolean> => {
      const activeThreadId = threadId;
      const key = `${activeThreadId}:${artifactId}`;
      if (deleteArtifactPendingRef.current.has(key)) return false;
      deleteArtifactPendingRef.current.add(key);
      try {
        await api.deleteArtifact(artifactId);
        if (!isCurrentThread(activeThreadId)) return false;
        setState((current) =>
          current && current.thread.id === activeThreadId
            ? {
                ...current,
                artifacts: (current.artifacts ?? []).filter((item) => item.id !== artifactId),
              }
            : current,
        );
        return true;
      } catch (caught) {
        if (isCurrentThread(activeThreadId)) {
          setError(errorMessage(caught, "Unable to delete Artifact"));
        }
        return false;
      } finally {
        deleteArtifactPendingRef.current.delete(key);
      }
    },
    [isCurrentThread, setError, setState, threadId],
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
