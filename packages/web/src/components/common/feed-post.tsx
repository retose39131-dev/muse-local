import type { MouseEvent, ReactNode } from "react";
import { Heart, MessageCircle, MoreHorizontal } from "lucide-react";
import { cn } from "../../lib/utils";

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
 * - 36px circular avatar outdented to the left on desktop so titles align flush
 *   with the Feed H1 heading.
 * - Relative timestamp horizontally centered with the "..." button.
 * - Compact 18px heart & discuss action bar, zero "@muse" byline clutter.
 */
export function FeedPost({
  testId,
  title,
  body,
  timeLabel,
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
        aria-hidden
        className="mt-0.5 inline-flex size-9 shrink-0 items-center justify-center rounded-full bg-fill-secondary md:absolute md:-left-12 md:top-3.5"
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
            <button
              type="button"
              data-testid="feed-post-more"
              aria-label={moreLabel}
              title={moreLabel}
              onClick={(event) => onMore(event)}
              className="inline-flex size-8 shrink-0 items-center justify-center rounded-full text-text-secondary transition-colors duration-150 hover:bg-fill-secondary-elevated hover:text-text-primary"
            >
              <MoreHorizontal className="size-[18px]" />
            </button>
          ) : null}
        </div>
        <div className="mt-1.5 min-w-0 text-body-muse text-text-primary">
          {body}
        </div>
        {meta ? (
          <div className="mt-2 flex flex-wrap items-center gap-1.5">{meta}</div>
        ) : null}
        {media ? <div className="mt-2.5">{media}</div> : null}
        <div className="mt-2 -ml-2 flex items-center gap-1">
          <button
            type="button"
            data-testid="feed-post-like"
            aria-label={likeLabel}
            aria-pressed={liked}
            onClick={onLike}
            className="inline-flex size-9 items-center justify-center rounded-full text-text-primary transition-colors duration-150 hover:bg-fill-secondary-elevated"
          >
            <Heart
              className={cn(
                "size-[18px]",
                liked && "fill-text-destructive text-text-destructive",
              )}
              strokeWidth={1.7}
            />
          </button>
          <button
            type="button"
            data-testid="feed-discuss"
            onClick={onDiscuss}
            className="inline-flex h-9 items-center gap-1.5 rounded-full px-2.5 text-footnote-medium leading-5 text-text-primary transition-colors duration-150 hover:bg-fill-secondary-elevated"
          >
            <MessageCircle className="size-[18px]" strokeWidth={1.7} />
            {discussLabel}
          </button>
          {menu}
        </div>
      </div>
    </article>
  );
}
