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
 * Cardless Muse Feed article: 40px avatar, 18/26 title, 16/24 body,
 * 40px action buttons and 64px horizontal inset on the 768 column.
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
      className="flex items-start gap-3.5 px-0 py-2"
    >
      <span
        aria-hidden
        className="mt-0.5 inline-flex size-10 shrink-0 items-center justify-center rounded-full bg-fill-secondary"
      />
      <div className="min-w-0 flex-1">
        <div className="flex items-start gap-2">
          <h2 className="min-w-0 flex-1 text-title-3-medium text-text-primary">
            {title}
          </h2>
          {timeLabel ? (
            <span className="mt-1 shrink-0 text-footnote text-text-secondary">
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
              className="inline-flex size-9 shrink-0 items-center justify-center rounded-full text-text-secondary transition-colors duration-150 hover:bg-fill-secondary-elevated hover:text-text-primary"
            >
              <MoreHorizontal className="size-[18px]" />
            </button>
          ) : null}
        </div>
        <div className="mt-1 min-w-0 text-body-muse text-text-primary">
          {body}
        </div>
        {meta ? (
          <div className="mt-2 flex flex-wrap items-center gap-1.5">{meta}</div>
        ) : null}
        {media ? <div className="mt-2.5">{media}</div> : null}
        {authorHandle ? (
          <p className="mt-1 px-1 text-caption-2 text-text-secondary">
            {authorHandle}
          </p>
        ) : null}
        <div className="mt-1.5 flex items-center gap-1">
          <button
            type="button"
            data-testid="feed-post-like"
            aria-label={likeLabel}
            aria-pressed={liked}
            onClick={onLike}
            className="inline-flex size-10 items-center justify-center rounded-full text-text-primary transition-colors duration-150 hover:bg-fill-secondary-elevated"
          >
            <Heart
              className={cn(
                "size-6",
                liked && "fill-text-destructive text-text-destructive",
              )}
              strokeWidth={1.7}
            />
          </button>
          <button
            type="button"
            data-testid="feed-discuss"
            onClick={onDiscuss}
            className="inline-flex h-10 items-center gap-1.5 rounded-full py-2 pl-2 pr-3 text-footnote-medium leading-5 text-text-primary transition-colors duration-150 hover:bg-fill-secondary-elevated"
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
