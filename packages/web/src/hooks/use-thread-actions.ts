import {
  useCallback,
  useRef,
  useState,
  type Dispatch,
  type SetStateAction,
} from "react";
import type {
  ApprovalDecisionRequest,
  MainChatStateResponse,
  ThreadSessionCommand,
} from "@muse/shared";
import { api } from "../lib/api";
import { errorMessage } from "../lib/errors";
import {
  applyHttpRunUpdate,
  upsertApproval,
  upsertMessage,
} from "../lib/thread-chat-reducer";

export interface ThreadChatActions {
  sending: boolean;
  commandBusy: boolean;
  actionPending: "pause" | "cancel" | "relax" | null;
  approvalPendingId: string | null;
  sendMessage: (
    content: string,
    attachmentIds?: string[],
    replyToMessageId?: number | null,
  ) => Promise<boolean>;
  sendThreadCommand: (
    command: ThreadSessionCommand,
    usageDisplay?: boolean,
  ) => Promise<boolean>;
  answerQuickOption: (messageId: number, option: string) => Promise<boolean>;
  toggleReaction: (messageId: number, emoji: string) => Promise<boolean>;
  deleteMessage: (messageId: number) => Promise<boolean>;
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
  const [sending, setSending] = useState(false);
  const [commandBusy, setCommandBusy] = useState(false);
  const [actionPending, setActionPending] = useState<
    "pause" | "cancel" | "relax" | null
  >(null);
  const [approvalPendingId, setApprovalPendingId] = useState<string | null>(
    null,
  );
  const stateRef = useRef(state);
  stateRef.current = state;
  const optionPendingRef = useRef<number | null>(null);
  const reactionPendingRef = useRef<Set<string>>(new Set());
  const deletePendingRef = useRef<Set<number>>(new Set());

  const sendMessage = useCallback(
    async (
      content: string,
      attachmentIds?: string[],
      replyToMessageId?: number | null,
    ): Promise<boolean> => {
      const trimmed = content.trim();
      if (!trimmed) return false;
      setSending(true);
      setError(null);
      try {
        const response = await api.sendThreadMessage(
          threadId,
          trimmed,
          attachmentIds,
          replyToMessageId,
        );
        setState((current) => {
          if (!current) return current;
          const withMessage = {
            ...current,
            messages: upsertMessage(current.messages, response.message),
          };
          return applyHttpRunUpdate(withMessage, response.run);
        });
        return true;
      } catch (caught) {
        setError(errorMessage(caught, "Unable to send message"));
        return false;
      } finally {
        setSending(false);
      }
    },
    [setError, setState, threadId],
  );

  const sendThreadCommand = useCallback(
    async (
      command: ThreadSessionCommand,
      usageDisplay?: boolean,
    ): Promise<boolean> => {
      if (commandBusy) return false;
      setCommandBusy(true);
      setError(null);
      try {
        const response = await api.threadCommand(threadId, {
          command,
          ...(usageDisplay !== undefined ? { usageDisplay } : {}),
        });
        setState((current) => {
          if (!current) return current;
          let messages = current.messages;
          for (const message of response.messages) {
            messages = upsertMessage(messages, message);
          }
          return { ...current, messages };
        });
        return true;
      } catch (caught) {
        setError(errorMessage(caught, "Unable to run the command"));
        return false;
      } finally {
        setCommandBusy(false);
      }
    },
    [commandBusy, setError, setState, threadId],
  );

  const answerQuickOption = useCallback(
    async (messageId: number, option: string): Promise<boolean> => {
      const current = stateRef.current;
      const target = current?.messages.find((message) => message.id === messageId);
      if (!target || target.options.length === 0) return false;
      if (target.selectedOption) return false;
      if (optionPendingRef.current !== null) return false;
      optionPendingRef.current = messageId;
      setError(null);
      setState((value) =>
        value
          ? {
              ...value,
              messages: value.messages.map((message) =>
                message.id === messageId
                  ? { ...message, selectedOption: option }
                  : message,
              ),
            }
          : value,
      );
      try {
        const response = await api.selectThreadOption(threadId, messageId, option);
        setState((value) =>
          value
            ? {
                ...value,
                messages: upsertMessage(value.messages, response.message),
              }
            : value,
        );
        if (!response.selected) return false;
        return await sendMessage(option);
      } catch (caught) {
        setError(errorMessage(caught, "Unable to select the quick option"));
        setState((value) =>
          value
            ? {
                ...value,
                messages: value.messages.map((message) =>
                  message.id === messageId ? target : message,
                ),
              }
            : value,
        );
        return false;
      } finally {
        optionPendingRef.current = null;
      }
    },
    [sendMessage, setError, setState, threadId],
  );

  const toggleReaction = useCallback(
    async (messageId: number, emoji: string): Promise<boolean> => {
      const key = `${messageId}:${emoji}`;
      if (reactionPendingRef.current.has(key)) return false;
      reactionPendingRef.current.add(key);
      setError(null);
      try {
        const message = stateRef.current?.messages.find(
          (item) => item.id === messageId,
        );
        const active =
          message?.reactions.some((reaction) => reaction.emoji === emoji) ?? false;
        const response = active
          ? await api.removeMessageReaction(threadId, messageId, emoji)
          : await api.addMessageReaction(threadId, messageId, emoji);
        setState((value) =>
          value
            ? {
                ...value,
                messages: upsertMessage(value.messages, response.message),
              }
            : value,
        );
        return true;
      } catch (caught) {
        setError(errorMessage(caught, "Unable to update reaction"));
        return false;
      } finally {
        reactionPendingRef.current.delete(key);
      }
    },
    [setError, setState, threadId],
  );

  const deleteMessage = useCallback(
    async (messageId: number): Promise<boolean> => {
      if (deletePendingRef.current.has(messageId)) return false;
      deletePendingRef.current.add(messageId);
      setError(null);
      try {
        await api.deleteThreadMessage(threadId, messageId);
        setState((value) =>
          value
            ? {
                ...value,
                messages: value.messages.filter(
                  (message) => message.id !== messageId,
                ),
              }
            : value,
        );
        return true;
      } catch (caught) {
        setError(errorMessage(caught, "Unable to delete message"));
        return false;
      } finally {
        deletePendingRef.current.delete(messageId);
      }
    },
    [setError, setState, threadId],
  );

  const stopRun = useCallback(
    async (runId: string, action: "pause" | "cancel") => {
      if (actionPending) return;
      setActionPending(action);
      setError(null);
      try {
        const updated =
          action === "pause"
            ? await api.pauseRun(runId)
            : await api.cancelRun(runId);
        setState((current) =>
          current ? applyHttpRunUpdate(current, updated) : current,
        );
      } catch (caught) {
        setError(
          errorMessage(
            caught,
            action === "pause"
              ? "Unable to pause the Run"
              : "Unable to cancel the Run",
          ),
        );
      } finally {
        setActionPending(null);
      }
    },
    [actionPending, setError, setState],
  );

  const relaxRunBudget = useCallback(
    async (runId: string) => {
      if (actionPending) return;
      setActionPending("relax");
      setError(null);
      try {
        const updated = await api.relaxRunBudget(runId);
        setState((current) =>
          current ? applyHttpRunUpdate(current, updated, true) : current,
        );
      } catch (caught) {
        setError(errorMessage(caught, "Unable to raise the Run budget"));
      } finally {
        setActionPending(null);
      }
    },
    [actionPending, setError, setState],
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
      if (approvalPendingId) return false;
      setApprovalPendingId(approvalId);
      setError(null);
      try {
        const response = await api.decideApproval(approvalId, request);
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
        setError(errorMessage(caught, "Unable to record approval decision"));
        return false;
      } finally {
        setApprovalPendingId(null);
      }
    },
    [approvalPendingId, setError, setState],
  );

  const deleteArtifact = useCallback(
    async (artifactId: string): Promise<boolean> => {
      try {
        await api.deleteArtifact(artifactId);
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
        setError(errorMessage(caught, "Unable to delete Artifact"));
        return false;
      }
    },
    [setError, setState],
  );

  return {
    sending,
    commandBusy,
    actionPending,
    approvalPendingId,
    sendMessage,
    sendThreadCommand,
    answerQuickOption,
    toggleReaction,
    deleteMessage,
    pauseActiveRun,
    cancelActiveRun,
    stopRun,
    relaxRunBudget,
    decideApproval,
    deleteArtifact,
  };
}
