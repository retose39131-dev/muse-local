import {
  useCallback,
  useRef,
  type Dispatch,
  type MutableRefObject,
  type SetStateAction,
} from "react";
import type { MainChatStateResponse } from "@muse/shared";
import { api } from "../lib/api";
import { errorMessage } from "../lib/errors";
import { upsertMessage } from "../lib/thread-chat-reducer";

export interface ThreadMessageMutationActions {
  answerQuickOption: (messageId: number, option: string) => Promise<boolean>;
  toggleReaction: (messageId: number, emoji: string) => Promise<boolean>;
  deleteMessage: (messageId: number) => Promise<boolean>;
}

export interface UseThreadMessageMutationsOptions {
  threadId: string;
  stateRef: MutableRefObject<MainChatStateResponse | null>;
  isCurrentThread: (activeThreadId: string) => boolean;
  setState: Dispatch<SetStateAction<MainChatStateResponse | null>>;
  setError: Dispatch<SetStateAction<string | null>>;
  sendMessage: (
    content: string,
    attachmentIds?: string[],
    replyToMessageId?: number | null,
  ) => Promise<boolean>;
}

export function useThreadMessageMutations({
  threadId,
  stateRef,
  isCurrentThread,
  setState,
  setError,
  sendMessage,
}: UseThreadMessageMutationsOptions): ThreadMessageMutationActions {
  const optionPendingByThreadRef = useRef<Map<string, number>>(new Map());
  const reactionPendingRef = useRef<Set<string>>(new Set());
  const deletePendingRef = useRef<Set<string>>(new Set());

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
    [isCurrentThread, sendMessage, setError, setState, stateRef, threadId],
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
          value && value.thread.id === activeThreadId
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
    [isCurrentThread, setError, setState, stateRef, threadId],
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
          value && value.thread.id === activeThreadId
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

  return { answerQuickOption, toggleReaction, deleteMessage };
}
