import type { ComponentType, MouseEvent } from "react";
import { cn } from "../../lib/utils";

export interface MessageActionItem {
  id: string;
  label: string;
  icon: ComponentType<{ className?: string }>;
  onClick: (event: MouseEvent<HTMLButtonElement>) => void;
  onMouseDown?: (event: MouseEvent<HTMLButtonElement>) => void;
  testId?: string;
  danger?: boolean;
}

export interface MessageActionsProps {
  items: MessageActionItem[];
  visible?: boolean;
  className?: string;
}

export function MessageActions({
  items,
  visible = true,
  className,
}: MessageActionsProps) {
  return (
    <div
      data-testid="message-actions"
      className={cn(
        "flex items-center gap-0 transition-opacity duration-150",
        visible
          ? "opacity-100"
          : "pointer-events-none opacity-0 group-hover:pointer-events-auto group-hover:opacity-100 group-focus-within:pointer-events-auto group-focus-within:opacity-100 focus-within:pointer-events-auto focus-within:opacity-100",
        className,
      )}
    >
      {items.map((item) => {
        const Icon = item.icon;
        return (
          <button
            key={item.id}
            type="button"
            data-testid={item.testId}
            aria-label={item.label}
            title={item.label}
            onMouseDown={(event) => item.onMouseDown?.(event)}
            onClick={(event) => item.onClick(event)}
            className={cn(
              "inline-flex size-7 items-center justify-center rounded-full text-text-secondary transition-colors duration-150 hover:bg-fill-secondary hover:text-text-primary",
              item.danger && "text-text-destructive",
            )}
          >
            <Icon className="size-4" />
          </button>
        );
      })}
    </div>
  );
}
