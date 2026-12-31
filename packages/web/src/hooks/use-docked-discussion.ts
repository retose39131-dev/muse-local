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
  quoteDismissed: boolean;
  draft: string;
  open: (target: DockedDiscussionTarget) => Promise<void>;
  close: () => void;
  dismissQuote: () => void;
  setDraft: (value: string) => void;
  send: (content: string) => Promise<boolean>;
  submitDraft: () => Promise<void>;
}

function formatQuoteContext(
  target: DockedDiscussionTarget,
  text: string,
): string {
  const title = target.title.trim();
  const summary = (target.summary ?? "").replace(/\s+/g, " ").trim();
  const lines = [`[${tr("Quoted context")}]`];
  if (title) lines.push(`${tr("Title")}: ${title}`);
  if (summary) lines.push(`${tr("Summary")}: ${summary}`);
  if (lines.length === 1) return text;
  return `${lines.join("\n")}\n\n${text}`;
}

/**
 * Shared docked-discussion controller used by Feed, Ideas and Goals.
 * Owns the side Thread lifecycle, quote state, draft/composer submission,
 * message loading/streaming and error state; views only render the returned
 * state through pure presentation components.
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
  const [quoteDismissed, setQuoteDismissed] = useState(false);
  const [draft, setDraft] = useState("");

  const threadIdRef = useRef<string | null>(null);
  const targetRef = useRef<DockedDiscussionTarget | null>(null);
  const quoteDismissedRef = useRef(false);
  const quoteContextPendingRef = useRef(false);
  const lastQuotedByKeyRef = useRef(new Map<string, string>());
  const requestRef = useRef(0);
  const threadsByKeyRef = useRef(new Map<string, string>());

  useEffect(() => {
    return () => {
      requestRef.current += 1;
      threadIdRef.current = null;
      targetRef.current = null;
    };
  }, []);

  const open = useCallback(async (next: DockedDiscussionTarget) => {
    const token = ++requestRef.current;
    const existingThreadId =
      next.threadId?.trim() ||
      threadsByKeyRef.current.get(next.key) ||
      null;
    const previousQuote = lastQuotedByKeyRef.current.get(next.key);
    const nextQuote = (next.summary ?? "").trim();
    const quoteChanged =
      nextQuote.length > 0 && previousQuote !== undefined && previousQuote !== nextQuote;
    if (nextQuote.length > 0) {
      lastQuotedByKeyRef.current.set(next.key, nextQuote);
    }
    threadIdRef.current = existingThreadId;
    targetRef.current = next;
    quoteDismissedRef.current = false;
    quoteContextPendingRef.current = false;
    setQuoteDismissed(false);
    setDraft("");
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
        quoteContextPendingRef.current = state.messages.length === 0 || quoteChanged;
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
      quoteContextPendingRef.current = true;
      threadsByKeyRef.current.set(next.key, resolvedThreadId);
      setThreadId(resolvedThreadId);
      const linkedTarget = { ...next, threadId: resolvedThreadId };
      targetRef.current = linkedTarget;
      setTarget((current) =>
        current && current.key === next.key ? linkedTarget : current,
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
    targetRef.current = null;
    quoteDismissedRef.current = false;
    quoteContextPendingRef.current = false;
    setTarget(null);
    setThreadId(null);
    setMessages([]);
    setLoading(false);
    setSending(false);
    setError(null);
    setQuoteDismissed(false);
    setDraft("");
  }, []);

  const dismissQuote = useCallback(() => {
    quoteDismissedRef.current = true;
    setQuoteDismissed(true);
  }, []);

  const sendingRef = useRef(false);

  const send = useCallback(async (content: string): Promise<boolean> => {
    const text = content.trim();
    if (!text || sendingRef.current) return false;
    const currentThreadId = threadIdRef.current;
    if (!currentThreadId) {
      setError(tr("Discussion is not ready yet"));
      return false;
    }
    sendingRef.current = true;
    const currentTarget = targetRef.current;
    const shouldAttachQuote =
      quoteContextPendingRef.current &&
      !quoteDismissedRef.current &&
      currentTarget !== null;
    const outgoing =
      shouldAttachQuote && currentTarget
        ? formatQuoteContext(currentTarget, text)
        : text;
    setSending(true);
    setError(null);
    try {
      const sent = await api.sendThreadMessage(currentThreadId, outgoing);
      if (threadIdRef.current !== currentThreadId) return false;
      quoteContextPendingRef.current = false;
      setMessages((current) =>
        current.some((message) => message.id === sent.message.id)
          ? current
          : [...current, sent.message],
      );
      return true;
    } catch (caught) {
      if (threadIdRef.current === currentThreadId) {
        setError(errorMessage(caught));
      }
      return false;
    } finally {
      sendingRef.current = false;
      if (threadIdRef.current === currentThreadId) {
        setSending(false);
      }
    }
  }, []);

  const submitDraft = useCallback(async () => {
    const text = draft.trim();
    if (!text) return;
    const ok = await send(text);
    if (ok) setDraft("");
  }, [draft, send]);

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
    quoteDismissed,
    draft,
    open,
    close,
    dismissQuote,
    setDraft,
    send,
    submitDraft,
  };
}
