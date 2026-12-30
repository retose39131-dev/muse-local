import type { MouseEvent, ReactNode } from "react";
import { Heart, MessageCircle, MoreHorizontal } from "lucide-react";
import { cn } from "../../lib/utils";
import { IconButton } from "../ui/icon-button";

export interface FeedPostProps {
  testId: string;
  title: string;
  body: ReactNode;
  timeLabel?: string;
  authorHandle?: string;
  meta?: ReactNode;
  media?: ReactNode;
  liked?: boolean;
  likeLabel: string;
  discussLabel: string;
  moreLabel?: string;
  menu?: ReactNode;
  onLike?: () => void;
  onDiscuss: () => void;
  onMore?: (event: MouseEvent<HTMLButtonElement>) => void;
}

/**
 * Borderless Meta Muse Feed post:
 * - 40px circular avatar outdented to the left on desktop so titles align flush
 *   with the Feed H1 heading.
 * - Relative timestamp horizontally centered with the 36px "..." IconButton.
 * - 40px heart & discuss action targets and optional caption-2 author handle.
 */
export function FeedPost({
  testId,
  title,
  body,
  timeLabel,
  authorHandle,
  meta,
  media,
  liked = false,
  likeLabel,
  discussLabel,
  moreLabel = "More options",
  menu,
  onLike,
  onDiscuss,
  onMore,
}: FeedPostProps) {
  return (
    <article
      data-testid={testId}
      className="relative flex items-start gap-3 py-3 md:block"
    >
      <span
        aria-hidden="true"
        className="mt-0.5 inline-flex size-10 shrink-0 items-center justify-center rounded-full bg-fill-secondary md:absolute md:-left-[52px] md:top-3.5"
      />
      <div className="min-w-0 flex-1">
        <div className="flex items-center gap-2">
          <h2 className="min-w-0 flex-1 text-title-3-medium text-text-primary">
            {title}
          </h2>
          {timeLabel ? (
            <span className="shrink-0 text-footnote text-text-secondary">
              {timeLabel}
            </span>
          ) : null}
          {onMore ? (
            <IconButton
              icon={MoreHorizontal}
              label={moreLabel}
              size={36}
              variant="plain"
              testId="feed-post-more"
              onClick={(event) => onMore(event)}
            />
          ) : null}
        </div>
        <div className="mt-1.5 min-w-0 text-body-muse leading-6! text-text-primary">
          {body}
        </div>
        {meta ? (
          <div className="mt-2 flex flex-wrap items-center gap-1.5">{meta}</div>
        ) : null}
        {media ? <div className="mt-2.5">{media}</div> : null}
        {authorHandle ? (
          <p
            data-testid="feed-post-author"
            className="mt-1.5 px-1 text-caption-2 text-text-secondary"
          >
            {authorHandle}
          </p>
        ) : null}
        <div className="mt-2 -ml-2 flex items-center gap-1">
          <button
            type="button"
            data-testid="feed-post-like"
            aria-label={likeLabel}
            aria-pressed={liked}
            onClick={onLike}
            className="inline-flex size-10 items-center justify-center rounded-full text-text-primary transition-colors duration-150 hover:bg-fill-secondary-elevated focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/50"
          >
            <Heart
              aria-hidden="true"
              className={cn(
                "size-5",
                liked && "fill-text-destructive text-text-destructive",
              )}
              strokeWidth={1.7}
            />
          </button>
          <button
            type="button"
            data-testid="feed-discuss"
            onClick={onDiscuss}
            className="inline-flex h-10 items-center gap-1.5 rounded-full px-3 text-footnote-medium leading-5 text-text-primary transition-colors duration-150 hover:bg-fill-secondary-elevated focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/50"
          >
            <MessageCircle
              aria-hidden="true"
              className="size-[18px]"
              strokeWidth={1.7}
            />
            {discussLabel}
          </button>
          {menu}
        </div>
      </div>
    </article>
  );
}
