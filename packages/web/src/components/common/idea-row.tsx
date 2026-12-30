import type { ComponentType, MouseEvent } from "react";
import { MessageCircle, MoreHorizontal, Sparkles } from "lucide-react";
import { cn } from "../../lib/utils";

export interface IdeaRowProps {
  id: string;
  title: string;
  description: string;
  icon?: ComponentType<{ className?: string; strokeWidth?: number }>;
  iconPaletteClass?: string;
  onStart: () => void;
  onDiscuss?: () => void;
  discussLabel?: string;
  onMore: (event: MouseEvent<HTMLButtonElement>) => void;
  moreLabel?: string;
  className?: string;
}

/**
 * Curated Idea row matching real Meta Muse:
 * Colorful category icon badge + crisp title/description + trailing "..."
 * menu (Discuss control reveals softly on row hover/focus to keep resting rows clean).
 */
export function IdeaRow({
  id,
  title,
  description,
  icon: Icon = Sparkles,
  iconPaletteClass = "idea-icon-sparkles",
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
        className={cn(
          "mt-0.5 inline-flex size-10 shrink-0 items-center justify-center rounded-full",
          iconPaletteClass,
        )}
      >
        <Icon className="size-5" strokeWidth={1.7} />
      </span>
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
        <span className="mt-0.5 block text-subheadline text-text-secondary">
          {description}
        </span>
      </button>
      {onDiscuss ? (
        <button
          type="button"
          data-testid="idea-discuss"
          aria-label={discussLabel}
          title={discussLabel}
          onClick={onDiscuss}
          className="mt-0.5 inline-flex size-7 shrink-0 items-center justify-center rounded-full text-text-secondary transition-opacity duration-150 hover:bg-fill-secondary-elevated hover:text-text-primary focus-visible:opacity-100 md:opacity-0 md:group-hover:opacity-100"
        >
          <MessageCircle className="size-4" strokeWidth={1.7} aria-hidden />
        </button>
      ) : null}
      <button
        type="button"
        data-testid="idea-more"
        aria-label={moreLabel ?? title}
        title={moreLabel}
        onClick={(event) => onMore(event)}
        className="mt-0.5 inline-flex size-7 shrink-0 items-center justify-center rounded-full text-text-secondary transition-colors duration-150 hover:bg-fill-secondary-elevated hover:text-text-primary"
      >
        <MoreHorizontal className="size-4" />
      </button>
    </div>
  );
}
