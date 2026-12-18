import type { ReactNode } from "react";
import { Zap } from "lucide-react";
import { cn } from "../../lib/utils";

export interface FloatingAssistantAvatarProps {
  name: string;
  statusLabel: string;
  avatarSlot: ReactNode;
  onOpen: () => void;
  open?: boolean;
  openLabel: string;
  testId?: string;
  className?: string;
}

export function FloatingAssistantAvatar({
  name,
  statusLabel,
  avatarSlot,
  onOpen,
  open = false,
  openLabel,
  testId = "floating-assistant-avatar",
  className,
}: FloatingAssistantAvatarProps) {
  return (
    <button
      type="button"
      data-testid={testId}
      data-open={open ? "true" : "false"}
      aria-label={openLabel}
      onClick={onOpen}
      className={cn(
        "group muse-floating-avatar pointer-events-auto flex flex-col items-center hover:-translate-y-0.5 active:scale-[0.98]",
        className,
      )}
    >
      <span className="relative -mb-3 flex size-16 items-center justify-center overflow-hidden rounded-full bg-fill-primary shadow-elevation-1 ring-1 ring-fill-divider transition-shadow duration-200 group-hover:shadow-elevation-2">
        {avatarSlot}
      </span>
      <span className="relative inline-flex max-w-[160px] flex-col items-center rounded-16 bg-fill-blur-thick px-3.5 py-1 text-text-primary shadow-elevation-1 backdrop-blur-[36px]">
        <span className="max-w-full truncate text-subheadline-medium leading-5">
          {name}
        </span>
        <span className="inline-flex items-center gap-1 text-caption-1 leading-4 text-text-secondary">
          <Zap className="size-3 shrink-0" aria-hidden />
          <span className="max-w-full truncate">{statusLabel}</span>
        </span>
      </span>
    </button>
  );
}
