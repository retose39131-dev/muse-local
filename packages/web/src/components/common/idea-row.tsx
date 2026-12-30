import type { ComponentType, MouseEvent } from "react";
import { MessageCircle, MoreHorizontal, Sparkles } from "lucide-react";
import { cn } from "../../lib/utils";
import { IconButton } from "../ui/icon-button";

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
 * 40px neutral circle icon badge + crisp title/clamped description + trailing
 * 24px "..." IconButton (Discuss control reveals softly on row hover/focus).
 */
export function IdeaRow({
  id,
  title,
  description,
  icon: Icon = Sparkles,
  onStart,
  onDiscuss,
  discussLabel = "Discuss",
  onMore,
  moreLabel,
  className,
}: IdeaRowProps) {
  return (
    <div
      data-testid="idea-row"
      className={cn(
        "group flex items-start gap-3.5 rounded-16 px-2 py-3 transition-colors duration-150 hover:bg-fill-secondary",
        className,
      )}
    >
      <span
        aria-hidden="true"
        className="mt-0.5 inline-flex size-10 shrink-0 items-center justify-center rounded-full bg-fill-secondary text-text-secondary"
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
        <span className="mt-0.5 line-clamp-4 block text-pretty text-subheadline text-text-secondary">
          {description}
        </span>
      </button>
      {onDiscuss ? (
        <IconButton
          icon={MessageCircle}
          label={discussLabel}
          size={28}
          variant="plain"
          testId="idea-discuss"
          onClick={onDiscuss}
          className="mt-0.5 transition-opacity focus-visible:opacity-100 md:opacity-0 md:group-hover:opacity-100"
        />
      ) : null}
      <IconButton
        icon={MoreHorizontal}
        label={moreLabel ?? title}
        title={moreLabel}
        size={24}
        variant="plain"
        testId="idea-more"
        onClick={(event) => onMore(event)}
        className="mt-0.5"
      />
    </div>
  );
}
