import type { MouseEvent, ReactNode } from "react";
import { MessageCircle, MoreHorizontal } from "lucide-react";
import { cn } from "../../lib/utils";
import { Checkbox } from "../ui/checkbox";
import { IconButton } from "../ui/icon-button";

export interface GoalTrackingRowProps {
  id: string;
  kind: "tracking" | "goal";
  status: string;
  title: string;
  description?: string | null;
  meta?: ReactNode;
  checked: boolean;
  toggleLabel: string;
  busy?: boolean;
  actions?: ReactNode;
  onDiscuss?: () => void;
  discussLabel?: string;
  onMore?: (event: MouseEvent<HTMLButtonElement>) => void;
  moreLabel?: string;
  onToggle: () => void;
  onOpen?: () => void;
}

export function GoalTrackingRow({
  id,
  kind,
  status,
  title,
  description,
  meta,
  checked,
  toggleLabel,
  busy = false,
  actions,
  onDiscuss,
  discussLabel = "Discuss",
  onMore,
  moreLabel = "More options",
  onToggle,
  onOpen,
}: GoalTrackingRowProps) {
  return (
    <article
      data-testid="goal-item"
      data-goal-id={id}
      data-kind={kind}
      data-status={status}
      className="group -mx-2 flex min-h-[68px] items-start gap-3 rounded-12 p-2.5 transition-colors duration-150 hover:bg-fill-secondary"
    >
      <Checkbox
        checked={checked}
        onCheckedChange={() => onToggle()}
        ariaLabel={toggleLabel}
        disabled={busy}
        testId="goal-toggle"
        className="mt-0.5"
      />
      <button
        type="button"
        onClick={onOpen}
        className="min-w-0 flex-1 text-left"
      >
        <span
          className={cn(
            "block text-body-medium-muse leading-[22px] text-text-primary",
            checked && "line-through opacity-55",
          )}
        >
          {title}
        </span>
        {description ? (
          <span className="mt-0.5 line-clamp-2 block text-subheadline text-text-secondary">
            {description}
          </span>
        ) : null}
        {meta ? (
          <span className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-caption-1 text-text-tertiary">
            {meta}
          </span>
        ) : null}
      </button>
      {onDiscuss ? (
        <IconButton
          icon={MessageCircle}
          label={discussLabel}
          size={28}
          variant="plain"
          testId="goal-discuss"
          onClick={onDiscuss}
          className="mt-0.5 transition-opacity focus-visible:opacity-100 md:opacity-0 md:group-hover:opacity-100"
        />
      ) : null}
      {actions ? (
        <div className="flex shrink-0 items-center gap-0.5 transition-opacity duration-150 focus-within:opacity-100 md:opacity-0 md:group-hover:opacity-100">
          {actions}
        </div>
      ) : onMore ? (
        <IconButton
          icon={MoreHorizontal}
          label={moreLabel}
          size={24}
          variant="plain"
          testId="goal-more"
          onClick={(event) => onMore(event)}
          className="mt-0.5 transition-opacity focus-visible:opacity-100 md:opacity-0 md:group-hover:opacity-100"
        />
      ) : null}
    </article>
  );
}
