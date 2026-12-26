import { useCallback, useEffect, useRef, useState } from "react";
import type { ChatMessageDto } from "@muse/shared";
import { api } from "../lib/api";
import { errorMessage } from "../lib/errors";
import { tr } from "../lib/i18n";
import { useRealtimeEvents } from "./use-realtime-events";

export interface DockedDiscussionTarget {
  key: string;
  title: string;
  summary?: string | null;
  threadId?: string | null;
}

export interface UseDockedDiscussionOptions {
  onThreadLinked?: (
    target: DockedDiscussionTarget,
    threadId: string,
  ) => Promise<void> | void;
}

export interface DockedDiscussionController {
  target: DockedDiscussionTarget | null;
  threadId: string | null;
  messages: ChatMessageDto[];
  loading: boolean;
  sending: boolean;
  error: string | null;
  open: (target: DockedDiscussionTarget) => Promise<void>;
  close: () => void;
  send: (content: string) => Promise<void>;
}

/**
 * Shared docked-discussion controller used by Feed, Ideas and Goals.
 * Owns the side Thread lifecycle, message loading/streaming and error state;
 * views only render the returned state through pure presentation components.
 */
export function useDockedDiscussion(
  options: UseDockedDiscussionOptions = {},
): DockedDiscussionController {
  const { onThreadLinked } = options;
  const onThreadLinkedRef = useRef(onThreadLinked);
  onThreadLinkedRef.current = onThreadLinked;

  const [target, setTarget] = useState<DockedDiscussionTarget | null>(null);
  const [threadId, setThreadId] = useState<string | null>(null);
  const [messages, setMessages] = useState<ChatMessageDto[]>([]);
  const [loading, setLoading] = useState(false);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const threadIdRef = useRef<string | null>(null);
  const requestRef = useRef(0);
  const threadsByKeyRef = useRef(new Map<string, string>());

  useEffect(() => {
    return () => {
      requestRef.current += 1;
      threadIdRef.current = null;
    };
  }, []);

  const open = useCallback(async (next: DockedDiscussionTarget) => {
    const token = ++requestRef.current;
    const existingThreadId =
      next.threadId?.trim() ||
      threadsByKeyRef.current.get(next.key) ||
      null;
    threadIdRef.current = existingThreadId;
    setTarget(next);
    setThreadId(existingThreadId);
    setMessages([]);
    setLoading(true);
    setSending(false);
    setError(null);

    let resolvedThreadId = existingThreadId;
    if (resolvedThreadId) {
      try {
        const state = await api.threadState(resolvedThreadId);
        if (requestRef.current !== token) return;
        setMessages(state.messages);
        setLoading(false);
        return;
      } catch {
        if (requestRef.current !== token) return;
        resolvedThreadId = null;
        threadIdRef.current = null;
        setThreadId(null);
      }
    }

    try {
      const title = tr("Discuss: {title}", { title: next.title }).slice(0, 120);
      const created = await api.createThread(title);
      if (requestRef.current !== token) return;
      resolvedThreadId = created.thread.id;
      threadIdRef.current = resolvedThreadId;
      threadsByKeyRef.current.set(next.key, resolvedThreadId);
      setThreadId(resolvedThreadId);
      setTarget((current) =>
        current && current.key === next.key
          ? { ...current, threadId: resolvedThreadId }
          : current,
      );
      await onThreadLinkedRef.current?.(next, resolvedThreadId);
      if (requestRef.current !== token) return;
      setLoading(false);
    } catch (caught) {
      if (requestRef.current !== token) return;
      setLoading(false);
      setError(errorMessage(caught));
    }
  }, []);

  const close = useCallback(() => {
    requestRef.current += 1;
    threadIdRef.current = null;
    setTarget(null);
    setThreadId(null);
    setMessages([]);
    setLoading(false);
    setSending(false);
    setError(null);
  }, []);

  const send = useCallback(async (content: string) => {
    const text = content.trim();
    if (!text) return;
    const currentThreadId = threadIdRef.current;
    if (!currentThreadId) {
      setError(tr("Discussion is not ready yet"));
      return;
    }
    setSending(true);
    setError(null);
    try {
      const sent = await api.sendThreadMessage(currentThreadId, text);
      if (threadIdRef.current !== currentThreadId) return;
      setMessages((current) =>
        current.some((message) => message.id === sent.message.id)
          ? current
          : [...current, sent.message],
      );
    } catch (caught) {
      if (threadIdRef.current === currentThreadId) {
        setError(errorMessage(caught));
      }
    } finally {
      if (threadIdRef.current === currentThreadId) {
        setSending(false);
      }
    }
  }, []);

  useRealtimeEvents(
    [
      "thread.message.created",
      "thread.message.delta",
      "thread.message.updated",
    ],
    (event) => {
      const eventThreadId =
        typeof event.threadId === "string" ? event.threadId : null;
      if (!eventThreadId || eventThreadId !== threadIdRef.current) return;
      if (event.type === "thread.message.delta") {
        const messageId =
          typeof event.messageId === "number" ? event.messageId : null;
        const delta = typeof event.delta === "string" ? event.delta : "";
        if (messageId === null || !delta) return;
        setMessages((current) =>
          current.map((message) =>
            message.id === messageId
              ? { ...message, content: message.content + delta }
              : message,
          ),
        );
        return;
      }
      void api
        .threadState(eventThreadId)
        .then((state) => {
          if (threadIdRef.current === eventThreadId) {
            setMessages(state.messages);
          }
        })
        .catch(() => undefined);
    },
  );

  return {
    target,
    threadId,
    messages,
    loading,
    sending,
    error,
    open,
    close,
    send,
  };
}
