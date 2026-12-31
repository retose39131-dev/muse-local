import { Fragment, type ReactNode, type RefObject } from "react";
import type { ArtifactDto, ChatMessageDto, ChatWidgetDto } from "@muse/shared";
import { useI18n } from "../../../lib/i18n";
import { formatDateSeparator } from "../../../lib/time";
import type { BubbleGroupPosition } from "../../common/chat-bubble";
import { DateSeparator } from "../../common/date-separator";
import { Spinner } from "../../ui/spinner";
import { ChatMessageBubble } from "./chat-message-bubble";
import { ChatMessageMedia } from "./chat-message-media";

export interface ChatMessageListProps {
  messages: ChatMessageDto[];
  sending: boolean;
  copiedMessageId: number | null;
  highlightMessageId: number | null;
  showUsage: boolean;
  isRunning: boolean;
  artifactsForMessages: Map<number, ArtifactDto[]>;
  widgetsForMessages?: Map<number, ChatWidgetDto[]>;
  orphanWidgets?: ChatWidgetDto[];
  deletingWidgetIds?: ReadonlySet<string>;
  browserAnchorMessageId?: number | null;
  browserCard?: ReactNode;
  bottomRef: RefObject<HTMLDivElement | null>;
  onQuickOption: (messageId: number, sendText: string) => void;
  onReply: (message: ChatMessageDto) => void;
  onCopy: (message: ChatMessageDto, selectedText?: string) => void;
  onShare?: (message: ChatMessageDto) => void;
  onViewSources?: (message: ChatMessageDto) => void;
  onToggleReaction: (messageId: number, emoji: string) => void;
  onDeleteMessage: (messageId: number) => void;
  onJumpToMessage: (messageId: number) => void;
  onOpenArtifact: (artifact: ArtifactDto) => void;
  onDeleteArtifact: (artifact: ArtifactDto) => void;
  onDeleteWidget?: (widget: ChatWidgetDto) => void;
}

export function ChatMessageList({
  messages,
  sending,
  copiedMessageId,
  highlightMessageId,
  showUsage,
  isRunning,
  artifactsForMessages,
  widgetsForMessages,
  orphanWidgets = [],
  deletingWidgetIds,
  browserAnchorMessageId = null,
  browserCard = null,
  bottomRef,
  onQuickOption,
  onReply,
  onCopy,
  onShare,
  onViewSources,
  onToggleReaction,
  onDeleteMessage,
  onJumpToMessage,
  onOpenArtifact,
  onDeleteArtifact,
  onDeleteWidget,
}: ChatMessageListProps) {
  const { t, locale } = useI18n();
  if (messages.length === 0 && orphanWidgets.length === 0) return null;
  const lastMessage = messages[messages.length - 1];
  return (
    <div
      data-testid="chat-messages"
      className="mt-7 flex flex-col gap-5 pb-4"
    >
      {messages.map((message, index) => {
        const prev = messages[index - 1];
        const next = messages[index + 1];
        const dayKey = (value: string) => new Date(value).toDateString();
        const currentDay = dayKey(message.createdAt);
        const samePrevDay = prev ? dayKey(prev.createdAt) === currentDay : false;
        const sameNextDay = next ? dayKey(next.createdAt) === currentDay : false;
        const samePrev = samePrevDay && prev?.role === message.role;
        const sameNext = sameNextDay && next?.role === message.role;
        const groupPosition: BubbleGroupPosition =
          samePrev && sameNext
            ? "middle"
            : samePrev
              ? "last"
              : sameNext
                ? "first"
                : "single";
        const showDate = index === 0 || !samePrevDay;
        const bubble = (
          <ChatMessageBubble
            message={message}
            groupPosition={groupPosition}
            sending={sending}
            copied={copiedMessageId === message.id}
            highlighted={highlightMessageId === message.id}
            showUsage={showUsage}
            onQuickOption={onQuickOption}
            onReply={onReply}
            onCopy={onCopy}
            onShare={onShare}
            onViewSources={onViewSources}
            onToggleReaction={onToggleReaction}
            onDeleteMessage={onDeleteMessage}
            onJumpToMessage={onJumpToMessage}
            artifacts={artifactsForMessages.get(message.id)}
            widgets={widgetsForMessages?.get(message.id)}
            deletingWidgetIds={deletingWidgetIds}
            onOpenArtifact={onOpenArtifact}
            onDeleteArtifact={onDeleteArtifact}
            onDeleteWidget={onDeleteWidget}
          />
        );
        const showInlineBrowser =
          browserAnchorMessageId === message.id && browserCard !== null;
        return (
          <Fragment key={message.id}>
            {showDate ? (
              <DateSeparator
                label={formatDateSeparator(
                  message.createdAt,
                  new Date(),
                  locale,
                )}
              />
            ) : null}
            {showInlineBrowser ? (
              <div className="flex flex-col gap-3">
                {bubble}
                <div
                  data-testid="inline-browser-task-card"
                  data-anchor-message-id={message.id}
                  className="flex w-full flex-col items-start"
                >
                  {browserCard}
                </div>
              </div>
            ) : (
              bubble
            )}
          </Fragment>
        );
      })}
      {orphanWidgets.length > 0 ? (
        <div
          data-testid="orphan-widgets"
          className="flex w-full flex-col items-start"
        >
          <ChatMessageMedia
            widgets={orphanWidgets}
            deletingWidgetIds={deletingWidgetIds}
            onDeleteWidget={onDeleteWidget}
          />
        </div>
      ) : null}
      {isRunning &&
      (lastMessage?.role !== "assistant" ||
        lastMessage.status !== "streaming") ? (
        <div className="flex items-center gap-2 text-xs text-text-tertiary">
          <Spinner className="size-3.5" />
          {t("Muse is thinking…")}
        </div>
      ) : null}
      <div ref={bottomRef} className="scroll-mb-36" />
    </div>
  );
}
