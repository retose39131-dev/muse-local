import type { ReactNode } from "react";
import { cn } from "../../lib/utils";

export interface FloatingAssistantAvatarProps {
  name: string;
  statusLabel?: string;
  avatarSlot: ReactNode;
  onOpen: () => void;
  open?: boolean;
  openLabel: string;
  compact?: boolean;
  testId?: string;
  className?: string;
}

/**
 * Floating assistant badge at top-center of Main Chat & Side-by-Side Chat,
 * matching real Meta Muse: circular avatar overlapping a crisp white pill
 * displaying only the assistant name (status shown via tooltip / Drawer).
 */
export function FloatingAssistantAvatar({
  name,
  statusLabel,
  avatarSlot,
  onOpen,
  open = false,
  openLabel,
  compact = false,
  testId = "floating-assistant-avatar",
  className,
}: FloatingAssistantAvatarProps) {
  return (
    <button
      type="button"
      data-testid={testId}
      data-open={open ? "true" : "false"}
      aria-label={openLabel}
      title={statusLabel ? `${name} · ${statusLabel}` : name}
      onClick={onOpen}
      className={cn(
        "group muse-floating-avatar pointer-events-auto flex flex-col items-center hover:-translate-y-0.5 active:scale-[0.98]",
        className,
      )}
    >
      <span
        className={cn(
          "relative flex items-center justify-center overflow-hidden rounded-full bg-fill-primary shadow-elevation-1 ring-1 ring-fill-divider transition-shadow duration-200 group-hover:shadow-elevation-2",
          compact ? "-mb-2 size-12" : "-mb-2.5 size-14",
        )}
      >
        {avatarSlot}
      </span>
      <span className="relative inline-flex max-w-[140px] items-center justify-center rounded-full bg-fill-primary px-3 py-0.5 text-caption-1 font-semibold leading-5 text-text-primary shadow-elevation-1 ring-1 ring-fill-divider/60">
        <span className="max-w-full truncate">{name}</span>
      </span>
    </button>
  );
}
