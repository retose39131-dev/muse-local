import type { MessageReactionDto, ReplyPreviewDto } from "@muse/shared";
import { useI18n } from "../../lib/i18n";
import { cn } from "../../lib/utils";

export interface MessageReplyQuoteProps {
  replyTo: ReplyPreviewDto;
  isOwner: boolean;
  onJump: (messageId: number) => void;
}

/**
 * Pure presentational quoted-reply chip rendered inside a chat bubble.
 */
export function MessageReplyQuote({
  replyTo,
  isOwner,
  onJump,
}: MessageReplyQuoteProps) {
  const { t, locale } = useI18n();
  return (
    <button
      type="button"
      data-testid="message-reply-quote"
      data-reply-to-id={replyTo.id}
      onClick={() => onJump(replyTo.id)}
      className={cn(
        "mb-1.5 flex w-full max-w-full items-center gap-1.5 rounded-8 border-l-2 px-2 py-1 text-left text-caption-1 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/40",
        isOwner
          ? "border-chat-user-text/20 bg-chat-user-text/10 text-chat-user-text/70"
          : "border-fill-divider bg-fill-secondary text-text-secondary",
      )}
    >
      <span className="min-w-0 truncate">
        <span className="font-medium">
          {replyTo.role === "owner" ? t("You") : "Muse"}
          {locale === "zh-CN" ? "：" : ": "}
        </span>
        {replyTo.content}
      </span>
    </button>
  );
}

export interface MessageReactionPillsProps {
  reactions: readonly MessageReactionDto[];
  alignEnd: boolean;
  onToggle: (emoji: string) => void;
}

/**
 * Pure presentational row of emoji reaction pills rendered under a chat bubble.
 */
export function MessageReactionPills({
  reactions,
  alignEnd,
  onToggle,
}: MessageReactionPillsProps) {
  const { t } = useI18n();
  if (reactions.length === 0) return null;
  return (
    <div
      data-testid="message-reactions"
      className={cn(
        "mt-1 flex flex-wrap gap-1",
        alignEnd ? "justify-end" : "justify-start",
      )}
    >
      {reactions.map((reaction) => (
        <button
          key={reaction.emoji}
          type="button"
          data-testid="message-reaction-pill"
          data-emoji={reaction.emoji}
          aria-label={t("Remove reaction {emoji}", { emoji: reaction.emoji })}
          onClick={() => onToggle(reaction.emoji)}
          className="inline-flex h-6 items-center gap-1 rounded-full border border-fill-divider bg-fill-secondary px-2 text-caption-1 text-text-secondary transition-colors duration-150 hover:bg-fill-secondary-elevated focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/40"
        >
          <span>{reaction.emoji}</span>
        </button>
      ))}
    </div>
  );
}
