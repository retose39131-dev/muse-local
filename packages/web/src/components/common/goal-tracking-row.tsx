import type { ReactNode } from "react";
import { MessageCircle } from "lucide-react";
import { cn } from "../../lib/utils";
import { Checkbox } from "../ui/checkbox";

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
        <button
          type="button"
          data-testid="goal-discuss"
          onClick={onDiscuss}
          className="mt-0.5 inline-flex h-8 shrink-0 items-center gap-1 rounded-full px-2 text-footnote-medium text-text-secondary transition-colors duration-150 hover:bg-fill-secondary-elevated hover:text-text-primary"
        >
          <MessageCircle className="size-4" strokeWidth={1.7} aria-hidden />
          {discussLabel}
        </button>
      ) : null}
      {actions ? (
        <div className="flex shrink-0 items-center gap-0.5 opacity-80 transition-opacity duration-150 group-hover:opacity-100">
          {actions}
        </div>
      ) : null}
    </article>
  );
}
