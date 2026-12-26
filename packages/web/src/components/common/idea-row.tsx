import type { MouseEvent } from "react";
import { MessageCircle, MoreHorizontal } from "lucide-react";
import { cn } from "../../lib/utils";

export interface IdeaRowProps {
  id: string;
  title: string;
  description: string;
  onStart: () => void;
  onDiscuss?: () => void;
  discussLabel?: string;
  onMore: (event: MouseEvent<HTMLButtonElement>) => void;
  moreLabel?: string;
  className?: string;
}

export function IdeaRow({
  id,
  title,
  description,
  onStart,
  onDiscuss,
  discussLabel = "Discuss",
  onMore,
  moreLabel,
  className,
}: IdeaRowProps) {
  return (
    <div
      className={cn(
        "group flex items-start gap-3.5 rounded-16 px-2 py-3 transition-colors duration-150 hover:bg-fill-secondary",
        className,
      )}
    >
      <span
        aria-hidden
        className="mt-0.5 inline-flex size-10 shrink-0 items-center justify-center rounded-full bg-fill-secondary"
      />
      <button
        type="button"
        data-testid="idea-card"
        data-idea-id={id}
        onClick={onStart}
        className="min-w-0 flex-1 text-left"
      >
        <span className="block text-title-3-medium text-text-primary">
          {title}
        </span>
        <span className="mt-1 block text-subheadline text-text-secondary">
          {description}
        </span>
      </button>
      {onDiscuss ? (
        <button
          type="button"
          data-testid="idea-discuss"
          onClick={onDiscuss}
          className="mt-0.5 inline-flex h-8 shrink-0 items-center gap-1 rounded-full px-2 text-footnote-medium text-text-secondary transition-colors duration-150 hover:bg-fill-secondary-elevated hover:text-text-primary"
        >
          <MessageCircle className="size-4" strokeWidth={1.7} aria-hidden />
          {discussLabel}
        </button>
      ) : null}
      <button
        type="button"
        data-testid="idea-more"
        aria-label={moreLabel ?? title}
        title={moreLabel}
        onClick={(event) => onMore(event)}
        className="mt-0.5 inline-flex size-6 shrink-0 items-center justify-center rounded-full text-text-secondary transition-colors duration-150 hover:bg-fill-secondary-elevated hover:text-text-primary"
      >
        <MoreHorizontal className="size-4" />
      </button>
    </div>
  );
}
