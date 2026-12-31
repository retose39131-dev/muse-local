import { useCallback, useEffect, useRef, useState, type RefObject } from "react";
import type { ChatMessageDto } from "@muse/shared";
import { copyTextToClipboard } from "../lib/clipboard";
import type { ThreadChatController } from "./use-thread-chat";

export interface UseMainChatMessagesOptions {
  chat: ThreadChatController;
  bottomRef: RefObject<HTMLDivElement | null>;
}

export function useMainChatMessages({
  chat,
  bottomRef,
}: UseMainChatMessagesOptions) {
  const messages = chat.state?.messages ?? [];
  const lastMessage = messages[messages.length - 1];
  const [showScrollDown, setShowScrollDown] = useState(false);
  const [copiedMessageId, setCopiedMessageId] = useState<number | null>(null);
  const [highlightMessageId, setHighlightMessageId] = useState<number | null>(
    null,
  );
  const copyTimerRef = useRef<number | null>(null);
  const highlightTimerRef = useRef<number | null>(null);
  const mountedRef = useRef(true);

  const scrollToBottom = useCallback(
    (behavior: ScrollBehavior = "auto") => {
      bottomRef.current?.scrollIntoView?.({ behavior, block: "end" });
      setShowScrollDown(false);
    },
    [bottomRef],
  );

  useEffect(() => {
    if (messages.length === 0) return;
    bottomRef.current?.scrollIntoView?.({ block: "end" });
  }, [messages.length, lastMessage?.content, lastMessage?.status, bottomRef]);

  useEffect(() => {
    const scroller = document.querySelector<HTMLElement>('[data-testid="main-scroll"]');
    if (!scroller) return;
    const onScroll = () => {
      const distance =
        scroller.scrollHeight - scroller.scrollTop - scroller.clientHeight;
      setShowScrollDown(distance > 260 && messages.length > 0);
    };
    scroller.addEventListener("scroll", onScroll, { passive: true });
    onScroll();
    return () => scroller.removeEventListener("scroll", onScroll);
  }, [messages.length]);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      if (copyTimerRef.current !== null) window.clearTimeout(copyTimerRef.current);
      if (highlightTimerRef.current !== null) {
        window.clearTimeout(highlightTimerRef.current);
      }
    };
  }, []);

  const handleCopy = (message: ChatMessageDto, selectedText?: string) => {
    const text = selectedText?.trim() || message.content;
    void copyTextToClipboard(text)
      .then(() => {
        if (!mountedRef.current) return;
        setCopiedMessageId(message.id);
        if (copyTimerRef.current !== null) window.clearTimeout(copyTimerRef.current);
        copyTimerRef.current = window.setTimeout(() => {
          if (mountedRef.current) setCopiedMessageId(null);
          copyTimerRef.current = null;
        }, 1600);
      })
      .catch(() => undefined);
  };

  const handleDeleteMessage = (messageId: number) => {
    void chat.deleteMessage(messageId);
  };

  const handleJumpToMessage = (messageId: number) => {
    const element = document.querySelector(`[data-message-id="${messageId}"]`);
    if (element instanceof HTMLElement) {
      element.scrollIntoView?.({ block: "center" });
    }
    setHighlightMessageId(messageId);
    if (highlightTimerRef.current !== null) {
      window.clearTimeout(highlightTimerRef.current);
    }
    highlightTimerRef.current = window.setTimeout(() => {
      setHighlightMessageId(null);
      highlightTimerRef.current = null;
    }, 1600);
  };

  const handleQuickOption = (messageId: number, sendText: string) => {
    if (chat.sending || chat.connection !== "online") return;
    const target = chat.state?.messages.find((message) => message.id === messageId);
    if (target?.selectedOption) return;
    void chat.answerQuickOption(messageId, sendText);
  };

  const handleToggleReaction = (messageId: number, emoji: string) => {
    void chat.toggleReaction(messageId, emoji);
  };

  return {
    showScrollDown,
    scrollToBottom,
    copiedMessageId,
    highlightMessageId,
    handleCopy,
    handleDeleteMessage,
    handleJumpToMessage,
    handleQuickOption,
    handleToggleReaction,
  };
}
