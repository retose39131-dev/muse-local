import type { ComponentType, ReactNode } from "react";
import { cn } from "../../lib/utils";

interface FloatingPillProps {
  testId?: string;
  icon?: ComponentType<{ className?: string }>;
  thumbnail?: ReactNode;
  title: string;
  subtitle: string;
  actionLabel?: string;
  onOpen: () => void;
  onAction?: () => void;
  className?: string;
}

export function FloatingPill({
  testId = "floating-pill",
  icon: Icon,
  thumbnail,
  title,
  subtitle,
  actionLabel,
  onOpen,
  onAction,
  className,
}: FloatingPillProps) {
  return (
    <div
      data-testid={testId}
      className={cn(
        "flex items-center gap-2 rounded-full bg-fill-blur-thick py-1.5 pl-1.5 pr-1.5 text-text-primary shadow-elevation-1 backdrop-blur-[36px]",
        className,
      )}
    >
      <button
        type="button"
        data-testid={`${testId}-open`}
        onClick={onOpen}
        className="flex min-w-0 items-center gap-2.5 rounded-full pr-2 text-left transition-colors duration-150 hover:bg-fill-secondary-elevated"
      >
        <span
          data-testid={`${testId}-thumbnail`}
          className="flex size-11 shrink-0 items-center justify-center overflow-hidden rounded-12 bg-fill-secondary"
        >
          {thumbnail ?? (Icon ? <Icon className="size-5 text-text-secondary" /> : null)}
        </span>
        <span className="flex min-w-0 flex-col">
          <span className="truncate text-caption-1 font-semibold leading-4 text-text-primary">
            {title}
          </span>
          <span className="max-w-[180px] truncate text-caption-2 leading-4 text-text-secondary">
            {subtitle}
          </span>
        </span>
      </button>
      {actionLabel && onAction ? (
        <button
          type="button"
          data-testid={`${testId}-stop`}
          onClick={(event) => {
            event.stopPropagation();
            onAction();
          }}
          className="shrink-0 rounded-full bg-fill-secondary-elevated px-3 py-1.5 text-caption-1 font-medium text-text-destructive transition-colors duration-150 hover:bg-fill-secondary-elevated-hover"
        >
          {actionLabel}
        </button>
      ) : null}
    </div>
  );
}
