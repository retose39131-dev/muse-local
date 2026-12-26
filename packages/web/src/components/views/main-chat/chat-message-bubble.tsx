import { useState } from "react";
import {
  AlertCircle,
  Check,
  Copy,
  MoreHorizontal,
  Reply,
  Smile,
  Trash2,
} from "lucide-react";
import type { ArtifactDto, ChatMessageDto, ReplyPreviewDto } from "@muse/shared";
import { formatCompactTokens } from "../../../lib/format";
import { useI18n } from "../../../lib/i18n";
import { cn } from "../../../lib/utils";
import { ArtifactCard } from "../../artifact-preview";
import { RichMessageContent } from "../../rich-cards";
import { AttachmentGallery } from "../../common/attachment-gallery";
import { ChatBubble, type BubbleGroupPosition } from "../../common/chat-bubble";
import { MessageActions } from "../../common/message-actions";
import { QuickOptionList } from "../../common/quick-option-list";
import { EmojiPicker } from "../../ui/emoji-picker";
import { FloatingMenu, type FloatingMenuItem } from "../../ui/floating-menu";

export interface ChatMessageBubbleProps {
  message: ChatMessageDto;
  groupPosition: BubbleGroupPosition;
  sending: boolean;
  copied: boolean;
  highlighted: boolean;
  showUsage: boolean;
  onQuickOption: (messageId: number, sendText: string) => void;
  artifacts?: ArtifactDto[];
  onOpenArtifact?: (artifact: ArtifactDto) => void;
  onDeleteArtifact?: (artifact: ArtifactDto) => void;
  onReply: (message: ChatMessageDto) => void;
  onCopy: (message: ChatMessageDto) => void;
  onToggleReaction: (messageId: number, emoji: string) => void;
  onDeleteMessage: (messageId: number) => void;
  onJumpToMessage: (messageId: number) => void;
}

export function ChatMessageBubble({
  message,
  groupPosition,
  sending,
  copied,
  highlighted,
  onQuickOption,
  artifacts = [],
  onOpenArtifact,
  onDeleteArtifact,
  onReply,
  onCopy,
  onToggleReaction,
  onDeleteMessage,
  onJumpToMessage,
  showUsage,
}: ChatMessageBubbleProps) {
  const { t } = useI18n();
  const [emojiPosition, setEmojiPosition] = useState<{ x: number; y: number } | null>(
    null,
  );
  const [menuPosition, setMenuPosition] = useState<{ x: number; y: number } | null>(
    null,
  );
  const isOwner = message.role === "owner";
  if (!isOwner && message.status === "failed" && message.content.length === 0) {
    return null;
  }
  const attachments = message.attachments ?? [];
  const options = message.options ?? [];
  const replyTo: ReplyPreviewDto | null = message.replyTo;
  const openEmojiPicker = (event: React.MouseEvent<HTMLButtonElement>) => {
    const rect = event.currentTarget.getBoundingClientRect();
    setEmojiPosition({
      x: rect.left - 190,
      y: rect.bottom + 6,
    });
  };
  const openMoreMenu = (event: React.MouseEvent<HTMLButtonElement>) => {
    const rect = event.currentTarget.getBoundingClientRect();
    setMenuPosition({
      x: rect.right - 224,
      y: rect.bottom + 4,
    });
  };
  const menuItems: FloatingMenuItem[] = [
    {
      id: "copy",
      label: copied ? t("Copied") : t("Copy"),
      icon: Copy,
      testId: "message-menu-copy",
    },
    {
      id: "reply",
      label: t("Reply"),
      icon: Reply,
      testId: "message-menu-reply",
    },
    {
      id: "delete",
      label: t("Delete message"),
      icon: Trash2,
      danger: true,
      disabled: message.status === "streaming",
      testId: "message-menu-delete",
    },
  ];
  const actions = (
    <div className="mt-0.5 flex shrink-0 flex-col items-start gap-0.5">
      <MessageActions
        visible={false}
        items={
          isOwner
            ? [
                {
                  id: "reply",
                  label: t("Reply"),
                  icon: Reply,
                  onClick: () => onReply(message),
                },
                {
                  id: "more",
                  label: t("More options"),
                  icon: MoreHorizontal,
                  onClick: openMoreMenu,
                },
              ]
            : [
                {
                  id: "mood",
                  label: t("Leave a reaction"),
                  icon: Smile,
                  onClick: openEmojiPicker,
                },
                {
                  id: "reply",
                  label: t("Reply"),
                  icon: Reply,
                  onClick: () => onReply(message),
                },
                {
                  id: "more",
                  label: t("More options"),
                  icon: MoreHorizontal,
                  onClick: openMoreMenu,
                },
              ]
        }
        className="mt-0.5 shrink-0"
      />
      {copied ? (
        <span
          data-testid="copy-feedback"
          role="status"
          className="inline-flex items-center gap-1 rounded-full bg-text-primary px-2 py-0.5 text-caption-2 text-fill-primary"
        >
          <Check className="size-3" />
          {t("Copied")}
        </span>
      ) : null}
    </div>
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
      <div
        className={cn(
          "flex min-w-0 flex-col",
          isOwner ? "items-end" : "w-full items-start",
        )}
      >
        {message.content || attachments.length > 0 ? (
          <ChatBubble role={isOwner ? "owner" : "assistant"} groupPosition={groupPosition}>
            {replyTo ? (
              <button
                type="button"
                data-testid="message-reply-quote"
                data-reply-to-id={replyTo.id}
                onClick={() => onJumpToMessage(replyTo.id)}
                className={cn(
                  "mb-1.5 flex w-full max-w-full items-center gap-1.5 rounded-8 border-l-2 px-2 py-1 text-left text-caption-1",
                  isOwner
                    ? "border-chat-user-text/20 bg-chat-user-text/10 text-chat-user-text/70"
                    : "border-fill-divider bg-fill-secondary text-text-secondary",
                )}
              >
                <span className="min-w-0 truncate">
                  <span className="font-medium">
                    {replyTo.role === "owner" ? t("You") : "Muse"}：
                  </span>
                  {replyTo.content}
                </span>
              </button>
            ) : null}
            <RichMessageContent
              content={message.content}
              streaming={message.status === "streaming"}
            />
            {attachments.length > 0 ? (
              <AttachmentGallery attachments={attachments} />
            ) : null}
            {!isOwner && message.status === "failed" && message.content ? (
              <p className="mt-1.5 flex items-center gap-1.5 text-caption-1 text-text-destructive">
                <AlertCircle className="size-3" />
                {t("Response interrupted")}
              </p>
            ) : null}
          </ChatBubble>
        ) : null}

        {!isOwner &&
        showUsage &&
        (message.inputTokens > 0 || message.outputTokens > 0) ? (
          <span
            data-testid="message-token-stats"
            className="mt-1 px-1 text-caption-2 tabular-nums text-text-tertiary"
          >
            {formatCompactTokens(message.inputTokens)} in /{" "}
            {formatCompactTokens(message.outputTokens)} out
          </span>
        ) : null}

        {message.reactions && message.reactions.length > 0 ? (
          <div
            data-testid="message-reactions"
            className={cn(
              "mt-1 flex flex-wrap gap-1",
              isOwner ? "justify-end" : "justify-start",
            )}
          >
            {message.reactions.map((reaction) => (
              <button
                key={reaction.emoji}
                type="button"
                data-testid="message-reaction-pill"
                data-emoji={reaction.emoji}
                aria-label={t("Remove reaction {emoji}", { emoji: reaction.emoji })}
                onClick={() => onToggleReaction(message.id, reaction.emoji)}
                className="inline-flex h-6 items-center gap-1 rounded-full border border-fill-divider bg-fill-secondary px-2 text-caption-1 text-text-secondary transition-colors duration-150 hover:bg-fill-secondary-elevated"
              >
                <span>{reaction.emoji}</span>
              </button>
            ))}
          </div>
        ) : null}

        {!isOwner && artifacts.length > 0 ? (
          <div
            data-testid="message-artifacts"
            className="mt-2 flex w-full max-w-[720px] flex-col gap-2"
          >
            {artifacts.map((artifact) => (
              <ArtifactCard
                key={artifact.id}
                artifact={artifact}
                testId="chat-artifact-card"
                onOpen={() => onOpenArtifact?.(artifact)}
                onDelete={
                  onDeleteArtifact ? () => onDeleteArtifact(artifact) : undefined
                }
              />
            ))}
          </div>
        ) : null}

        {!isOwner && options.length > 0 ? (
          <div className="mt-3 w-full max-w-[720px]">
            <QuickOptionList
              options={options}
              selectedValue={message.selectedOption}
              onSelect={(sendText) => onQuickOption(message.id, sendText)}
              disabled={sending || Boolean(message.selectedOption)}
            />
          </div>
        ) : null}
      </div>
      {!isOwner ? actions : null}
      <EmojiPicker
        position={emojiPosition}
        ariaLabel={t("Reactions")}
        onClose={() => setEmojiPosition(null)}
        onSelect={(emoji) => {
          setEmojiPosition(null);
          onToggleReaction(message.id, emoji);
        }}
      />
      <FloatingMenu
        position={menuPosition}
        testId="message-more-menu"
        items={menuItems}
        onClose={() => setMenuPosition(null)}
        onSelect={(id) => {
          setMenuPosition(null);
          if (id === "copy") onCopy(message);
          else if (id === "reply") onReply(message);
          else if (id === "delete") onDeleteMessage(message.id);
        }}
      />
    </div>
  );
}
