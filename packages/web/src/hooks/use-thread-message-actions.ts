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

export interface ThreadMessageActions {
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
  answerQuickOption: (messageId: number, option: string) => Promise<boolean>;
  toggleReaction: (messageId: number, emoji: string) => Promise<boolean>;
  deleteMessage: (messageId: number) => Promise<boolean>;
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
  const optionPendingByThreadRef = useRef<Map<string, number>>(new Map());
  const reactionPendingRef = useRef<Set<string>>(new Set());
  const deletePendingRef = useRef<Set<string>>(new Set());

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
      const nextCount = (sendingCountByThreadRef.current.get(activeThreadId) ?? 0) + 1;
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

  const answerQuickOption = useCallback(
    async (messageId: number, option: string): Promise<boolean> => {
      const activeThreadId = threadId;
      const current = stateRef.current;
      const target = current?.messages.find(
        (message) => message.id === messageId,
      );
      if (!target || target.options.length === 0) return false;
      if (target.selectedOption) return false;
      if (optionPendingByThreadRef.current.has(activeThreadId)) return false;
      optionPendingByThreadRef.current.set(activeThreadId, messageId);
      setError(null);
      setState((value) =>
        value && value.thread.id === activeThreadId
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
        const response = await api.selectThreadOption(
          activeThreadId,
          messageId,
          option,
        );
        if (!isCurrentThread(activeThreadId)) return false;
        setState((value) =>
          value && value.thread.id === activeThreadId
            ? {
                ...value,
                messages: upsertMessage(value.messages, response.message),
              }
            : value,
        );
        if (!response.selected) return false;
        return await sendMessage(option);
      } catch (caught) {
        if (isCurrentThread(activeThreadId)) {
          setError(errorMessage(caught, "Unable to select the quick option"));
          setState((value) =>
            value && value.thread.id === activeThreadId
              ? {
                  ...value,
                  messages: value.messages.map((message) =>
                    message.id === messageId ? target : message,
                  ),
                }
              : value,
          );
        }
        return false;
      } finally {
        optionPendingByThreadRef.current.delete(activeThreadId);
      }
    },
    [isCurrentThread, sendMessage, setError, setState, threadId],
  );

  const toggleReaction = useCallback(
    async (messageId: number, emoji: string): Promise<boolean> => {
      const activeThreadId = threadId;
      const key = `${activeThreadId}:${messageId}:${emoji}`;
      if (reactionPendingRef.current.has(key)) return false;
      reactionPendingRef.current.add(key);
      setError(null);
      try {
        const message = stateRef.current?.messages.find(
          (item) => item.id === messageId,
        );
        const active =
          message?.reactions.some((reaction) => reaction.emoji === emoji) ??
          false;
        const response = active
          ? await api.removeMessageReaction(activeThreadId, messageId, emoji)
          : await api.addMessageReaction(activeThreadId, messageId, emoji);
        if (!isCurrentThread(activeThreadId)) return false;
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
        if (isCurrentThread(activeThreadId)) {
          setError(errorMessage(caught, "Unable to update reaction"));
        }
        return false;
      } finally {
        reactionPendingRef.current.delete(key);
      }
    },
    [isCurrentThread, setError, setState, threadId],
  );

  const deleteMessage = useCallback(
    async (messageId: number): Promise<boolean> => {
      const activeThreadId = threadId;
      const key = `${activeThreadId}:${messageId}`;
      if (deletePendingRef.current.has(key)) return false;
      deletePendingRef.current.add(key);
      setError(null);
      try {
        await api.deleteThreadMessage(activeThreadId, messageId);
        if (!isCurrentThread(activeThreadId)) return false;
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
        if (isCurrentThread(activeThreadId)) {
          setError(errorMessage(caught, "Unable to delete message"));
        }
        return false;
      } finally {
        deletePendingRef.current.delete(key);
      }
    },
    [isCurrentThread, setError, setState, threadId],
  );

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
