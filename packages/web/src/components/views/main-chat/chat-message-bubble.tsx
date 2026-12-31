import { useRef, useState, type MouseEvent } from "react";
import { AlertCircle } from "lucide-react";
import type {
  ArtifactDto,
  ChatMessageDto,
  ChatWidgetDto,
  ReplyPreviewDto,
} from "@muse/shared";
import { selectedTextWithin } from "../../../lib/dom-selection";
import { formatCompactTokens } from "../../../lib/format";
import { useI18n } from "../../../lib/i18n";
import { cn } from "../../../lib/utils";
import { RichMessageContent } from "../../rich-cards";
import { AttachmentGallery } from "../../common/attachment-gallery";
import { ChatBubble, type BubbleGroupPosition } from "../../common/chat-bubble";
import {
  MessageReactionPills,
  MessageReplyQuote,
} from "../../common/message-meta";
import { QuickOptionList } from "../../common/quick-option-list";
import {
  ChatMessageActions,
  type ExternalMessageContextMenu,
} from "./chat-message-actions";
import { ChatMessageMedia } from "./chat-message-media";

export interface ChatMessageBubbleProps {
  message: ChatMessageDto;
  groupPosition: BubbleGroupPosition;
  sending: boolean;
  copied: boolean;
  highlighted: boolean;
  showUsage: boolean;
  onQuickOption: (messageId: number, sendText: string) => void;
  artifacts?: ArtifactDto[];
  widgets?: ChatWidgetDto[];
  deletingWidgetIds?: ReadonlySet<string>;
  onOpenArtifact?: (artifact: ArtifactDto) => void;
  onDeleteArtifact?: (artifact: ArtifactDto) => void;
  onDeleteWidget?: (widget: ChatWidgetDto) => void;
  onReply: (message: ChatMessageDto) => void;
  onCopy: (message: ChatMessageDto, selectedText?: string) => void;
  onShare?: (message: ChatMessageDto) => void;
  onViewSources?: (message: ChatMessageDto) => void;
  onToggleReaction: (messageId: number, emoji: string) => void;
  onDeleteMessage: (messageId: number) => void;
  onJumpToMessage: (messageId: number) => void;
}

export function ChatMessageBubble(props: ChatMessageBubbleProps) {
  const {
    message,
    groupPosition,
    sending,
    copied,
    highlighted,
    showUsage,
    onQuickOption,
    artifacts = [],
    widgets = [],
    deletingWidgetIds,
    onOpenArtifact,
    onDeleteArtifact,
    onDeleteWidget,
  } = props;
  const { t } = useI18n();
  const bubbleRef = useRef<HTMLDivElement | null>(null);
  const [contextMenu, setContextMenu] =
    useState<ExternalMessageContextMenu | null>(null);
  const isOwner = message.role === "owner";
  if (!isOwner && message.status === "failed" && message.content.length === 0) {
    return null;
  }
  const attachments = message.attachments ?? [];
  const options = message.options ?? [];
  const replyTo: ReplyPreviewDto | null = message.replyTo;
  const handleBubbleContextMenu = (event: MouseEvent<HTMLDivElement>) => {
    event.preventDefault();
    setContextMenu({
      x: event.clientX,
      y: event.clientY,
      selectedText: selectedTextWithin(event.currentTarget),
    });
  };
  const actions = (
    <ChatMessageActions
      message={message}
      isOwner={isOwner}
      copied={copied}
      externalMenu={contextMenu}
      onCloseExternalMenu={() => setContextMenu(null)}
      getSelectedText={() => selectedTextWithin(bubbleRef.current)}
      onReply={props.onReply}
      onCopy={props.onCopy}
      onShare={props.onShare}
      onViewSources={props.onViewSources}
      onToggleReaction={props.onToggleReaction}
      onDeleteMessage={props.onDeleteMessage}
    />
  );

  return (
    <div
      data-testid="chat-message"
      data-message-id={message.id}
      data-role={message.role}
      data-status={message.status}
      data-highlighted={highlighted ? "true" : "false"}
      className={cn(
        "group animate-fade-up flex gap-1 rounded-16 transition-shadow",
        isOwner ? "flex-row items-start justify-end" : "items-start justify-start",
        highlighted && "ring-2 ring-accent/40",
      )}
    >
      {isOwner ? actions : null}
      <div className={cn("flex min-w-0 flex-col", isOwner ? "items-end" : "w-full items-start")}>
        {message.content || attachments.length > 0 || (!isOwner && options.length > 0) ? (
          <ChatBubble
            ref={bubbleRef}
            role={isOwner ? "owner" : "assistant"}
            groupPosition={groupPosition}
            onContextMenu={handleBubbleContextMenu}
          >
            {replyTo ? (
              <MessageReplyQuote
                replyTo={replyTo}
                isOwner={isOwner}
                onJump={props.onJumpToMessage}
              />
            ) : null}
            <RichMessageContent
              content={message.content}
              streaming={message.status === "streaming"}
              allowStatusCard={!isOwner && message.runId === null}
            />
            {attachments.length > 0 ? <AttachmentGallery attachments={attachments} /> : null}
            {!isOwner && options.length > 0 ? (
              <div className={cn(message.content || attachments.length > 0 ? "mt-3" : "")}>
                <QuickOptionList
                  options={options}
                  selectedValue={message.selectedOption}
                  onSelect={(sendText) => onQuickOption(message.id, sendText)}
                  disabled={sending || Boolean(message.selectedOption)}
                />
              </div>
            ) : null}
            {!isOwner && message.status === "failed" && message.content ? (
              <p className="mt-1.5 flex items-center gap-1.5 text-caption-1 text-text-destructive">
                <AlertCircle className="size-3" aria-hidden="true" />
                {t("Response interrupted")}
              </p>
            ) : null}
          </ChatBubble>
        ) : null}
        {!isOwner && showUsage && (message.inputTokens > 0 || message.outputTokens > 0) ? (
          <span
            data-testid="message-token-stats"
            className="mt-1 px-1 text-caption-2 tabular-nums text-text-tertiary"
          >
            {formatCompactTokens(message.inputTokens)} in /{" "}
            {formatCompactTokens(message.outputTokens)} out
          </span>
        ) : null}
        <MessageReactionPills
          reactions={message.reactions ?? []}
          alignEnd={isOwner}
          onToggle={(emoji) => props.onToggleReaction(message.id, emoji)}
        />
        {!isOwner ? (
          <ChatMessageMedia
            artifacts={artifacts}
            widgets={widgets}
            deletingWidgetIds={deletingWidgetIds}
            onOpenArtifact={onOpenArtifact}
            onDeleteArtifact={onDeleteArtifact}
            onDeleteWidget={onDeleteWidget}
          />
        ) : null}
      </div>
      {!isOwner ? actions : null}
    </div>
  );
}
