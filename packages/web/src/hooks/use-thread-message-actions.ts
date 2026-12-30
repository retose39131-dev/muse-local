import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type Dispatch,
  type SetStateAction,
} from "react";
import type {
  MainChatStateResponse,
  ThreadSessionCommand,
} from "@muse/shared";
import { api } from "../lib/api";
import { errorMessage } from "../lib/errors";
import {
  applyHttpRunUpdate,
  upsertMessage,
} from "../lib/thread-chat-reducer";
import {
  useThreadMessageMutations,
  type ThreadMessageMutationActions,
} from "./use-thread-message-mutations";

export interface ThreadMessageActions extends ThreadMessageMutationActions {
  sending: boolean;
  commandBusy: boolean;
  sendMessage: (
    content: string,
    attachmentIds?: string[],
    replyToMessageId?: number | null,
  ) => Promise<boolean>;
  sendThreadCommand: (
    command: ThreadSessionCommand,
    usageDisplay?: boolean,
  ) => Promise<boolean>;
}

export interface UseThreadMessageActionsOptions {
  threadId: string;
  state: MainChatStateResponse | null;
  setState: Dispatch<SetStateAction<MainChatStateResponse | null>>;
  setError: Dispatch<SetStateAction<string | null>>;
}

export function useThreadMessageActions({
  threadId,
  state,
  setState,
  setError,
}: UseThreadMessageActionsOptions): ThreadMessageActions {
  const [sending, setSending] = useState(false);
  const [commandBusy, setCommandBusy] = useState(false);
  const mountedRef = useRef(true);
  const threadIdRef = useRef(threadId);
  threadIdRef.current = threadId;
  const stateRef = useRef(state);
  stateRef.current = state;
  const sendingCountByThreadRef = useRef<Map<string, number>>(new Map());
  const commandBusyThreadsRef = useRef<Set<string>>(new Set());

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  useEffect(() => {
    setSending((sendingCountByThreadRef.current.get(threadId) ?? 0) > 0);
    setCommandBusy(commandBusyThreadsRef.current.has(threadId));
  }, [threadId]);

  const isCurrentThread = useCallback(
    (activeThreadId: string) =>
      mountedRef.current && threadIdRef.current === activeThreadId,
    [],
  );

  const sendMessage = useCallback(
    async (
      content: string,
      attachmentIds?: string[],
      replyToMessageId?: number | null,
    ): Promise<boolean> => {
      const trimmed = content.trim();
      if (!trimmed) return false;
      const activeThreadId = threadId;
      const nextCount =
        (sendingCountByThreadRef.current.get(activeThreadId) ?? 0) + 1;
      sendingCountByThreadRef.current.set(activeThreadId, nextCount);
      setSending(true);
      setError(null);
      try {
        const response = await api.sendThreadMessage(
          activeThreadId,
          trimmed,
          attachmentIds,
          replyToMessageId,
        );
        if (!isCurrentThread(activeThreadId)) return false;
        setState((current) => {
          if (!current || current.thread.id !== activeThreadId) return current;
          const withMessage = {
            ...current,
            messages: upsertMessage(current.messages, response.message),
          };
          return applyHttpRunUpdate(withMessage, response.run);
        });
        return true;
      } catch (caught) {
        if (isCurrentThread(activeThreadId)) {
          setError(errorMessage(caught, "Unable to send message"));
        }
        return false;
      } finally {
        const remaining = Math.max(
          0,
          (sendingCountByThreadRef.current.get(activeThreadId) ?? 1) - 1,
        );
        if (remaining === 0) {
          sendingCountByThreadRef.current.delete(activeThreadId);
        } else {
          sendingCountByThreadRef.current.set(activeThreadId, remaining);
        }
        if (isCurrentThread(activeThreadId)) {
          setSending(remaining > 0);
        }
      }
    },
    [isCurrentThread, setError, setState, threadId],
  );

  const sendThreadCommand = useCallback(
    async (
      command: ThreadSessionCommand,
      usageDisplay?: boolean,
    ): Promise<boolean> => {
      const activeThreadId = threadId;
      if (commandBusyThreadsRef.current.has(activeThreadId)) return false;
      commandBusyThreadsRef.current.add(activeThreadId);
      setCommandBusy(true);
      setError(null);
      try {
        const response = await api.threadCommand(activeThreadId, {
          command,
          ...(usageDisplay !== undefined ? { usageDisplay } : {}),
        });
        if (!isCurrentThread(activeThreadId)) return false;
        setState((current) => {
          if (!current || current.thread.id !== activeThreadId) return current;
          let messages = current.messages;
          for (const message of response.messages) {
            messages = upsertMessage(messages, message);
          }
          return { ...current, messages };
        });
        return true;
      } catch (caught) {
        if (isCurrentThread(activeThreadId)) {
          setError(errorMessage(caught, "Unable to run the command"));
        }
        return false;
      } finally {
        commandBusyThreadsRef.current.delete(activeThreadId);
        if (isCurrentThread(activeThreadId)) setCommandBusy(false);
      }
    },
    [isCurrentThread, setError, setState, threadId],
  );

  const { answerQuickOption, toggleReaction, deleteMessage } =
    useThreadMessageMutations({
      threadId,
      stateRef,
      isCurrentThread,
      setState,
      setError,
      sendMessage,
    });

  return {
    sending,
    commandBusy,
    sendMessage,
    sendThreadCommand,
    answerQuickOption,
    toggleReaction,
    deleteMessage,
  };
}
