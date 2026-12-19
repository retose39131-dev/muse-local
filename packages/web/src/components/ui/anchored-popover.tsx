import { useEffect, useRef, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { cn } from "../../lib/utils";

export interface AnchoredPopoverProps {
  position: { x: number; y: number } | null;
  width: number;
  height?: number;
  onClose: () => void;
  testId?: string;
  role?: string;
  ariaLabel?: string;
  className?: string;
  children: ReactNode;
}

/**
 * Shared viewport-clamped portal popover with outside pointerdown and Escape
 * dismissal, used by both FloatingMenu and the emoji reaction picker.
 */
export function AnchoredPopover({
  position,
  width,
  height = 80,
  onClose,
  testId,
  role,
  ariaLabel,
  className,
  children,
}: AnchoredPopoverProps) {
  const popoverRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!position) return;
    const onPointerDown = (event: PointerEvent) => {
      if (
        popoverRef.current &&
        !popoverRef.current.contains(event.target as Node)
      ) {
        onClose();
      }
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        onClose();
      }
    };
    document.addEventListener("pointerdown", onPointerDown, true);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("pointerdown", onPointerDown, true);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [position, onClose]);

  if (!position) return null;
  const viewportWidth =
    typeof window !== "undefined" ? window.innerWidth : 1440;
  const viewportHeight = typeof window !== "undefined" ? window.innerHeight : 900;
  const left = Math.max(8, Math.min(position.x, viewportWidth - width - 8));
  const top = Math.max(8, Math.min(position.y, viewportHeight - height - 8));

  const content = (
    <div
      ref={popoverRef}
      data-testid={testId}
      role={role}
      aria-label={ariaLabel}
      style={{ left, top, width }}
      className={cn(
        "muse-backdrop-in fixed z-[90] bg-fill-blur-thick text-text-primary shadow-elevation-3 backdrop-blur-[36px]",
        className,
      )}
    >
      {children}
    </div>
  );
  if (typeof document === "undefined") return content;
  return createPortal(content, document.body);
}
