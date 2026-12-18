import type { ReactNode } from "react";
import { Pencil } from "lucide-react";
import { cn } from "../../lib/utils";

export type AvatarSize = 24 | 32 | 40 | 64 | 88 | 128;
export type AvatarStatus = "online" | "idle" | "warming" | "offline";

export interface AvatarProps {
  src?: string | null;
  fallback?: ReactNode;
  alt?: string;
  size?: AvatarSize;
  status?: AvatarStatus;
  editable?: boolean;
  onEdit?: () => void;
  editLabel?: string;
  editTestId?: string;
  testId?: string;
  className?: string;
}

const boxSize: Record<AvatarSize, string> = {
  24: "size-6",
  32: "size-8",
  40: "size-10",
  64: "size-16",
  88: "size-[88px]",
  128: "size-32",
};

const statusDot: Record<AvatarStatus, string> = {
  online: "bg-text-success",
  idle: "bg-text-tertiary",
  warming: "bg-text-warning animate-pulse-soft",
  offline: "bg-text-tertiary",
};

export function Avatar({
  src,
  fallback,
  alt = "",
  size = 40,
  status,
  editable = false,
  onEdit,
  editLabel = "Edit",
  editTestId,
  testId,
  className,
}: AvatarProps) {
  return (
    <span
      data-testid={testId}
      className={cn("relative inline-flex shrink-0", boxSize[size], className)}
    >
      <span
        className={cn(
          "relative flex size-full items-center justify-center overflow-hidden rounded-full bg-fill-secondary text-text-secondary",
          size <= 32 ? "text-caption-1 font-medium" : "text-subheadline-medium",
        )}
      >
        {src ? (
          <img src={src} alt={alt} className="size-full object-cover" />
        ) : (
          (fallback ?? <span aria-hidden>{(alt || "M").slice(0, 1)}</span>)
        )}
        {status ? (
          <span
            aria-hidden
            className={cn(
              "absolute bottom-0 right-0 size-3 rounded-full ring-2 ring-fill-primary",
              statusDot[status],
            )}
          />
        ) : null}
      </span>
      {editable && onEdit ? (
        <button
          type="button"
          data-testid={editTestId}
          aria-label={editLabel}
          onClick={onEdit}
          className="absolute bottom-0 right-0 inline-flex size-8 items-center justify-center rounded-full bg-fill-primary text-text-primary shadow-elevation-1 transition-transform duration-150 hover:scale-105"
        >
          <Pencil className="size-[15px]" aria-hidden />
        </button>
      ) : null}
    </span>
  );
}
