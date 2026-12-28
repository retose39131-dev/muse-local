import { useMemo, type ReactNode, type RefObject } from "react";
import * as PopoverPrimitive from "@radix-ui/react-popover";
import { cn } from "@/lib/utils";

export interface AnchoredPopoverProps {
  position: { x: number; y: number } | null;
  width: number;
  onClose: () => void;
  triggerRef?: RefObject<HTMLElement | null>;
  testId?: string;
  role?: string;
  ariaLabel?: string;
  className?: string;
  children: ReactNode;
}

/**
 * Shared viewport-clamped portal popover anchored to a viewport point, used by
 * the emoji reaction picker and other coordinate-positioned overlays.
 */
export function AnchoredPopover({
  position,
  width,
  onClose,
  triggerRef,
  testId,
  role,
  ariaLabel,
  className,
  children,
}: AnchoredPopoverProps) {
  const open = position !== null;
  const anchorRef = useMemo(
    () => ({
      current: {
        getBoundingClientRect: () => {
          const x = position?.x ?? 0;
          const y = position?.y ?? 0;
          return {
            x,
            y,
            left: x,
            top: y,
            right: x,
            bottom: y,
            width: 0,
            height: 0,
            toJSON: () => ({ x, y, left: x, top: y, right: x, bottom: y, width: 0, height: 0 }),
          } as DOMRect;
        },
      },
    }),
    [position?.x, position?.y],
  );

  return (
    <PopoverPrimitive.Root
      open={open}
      onOpenChange={(next) => {
        if (!next) onClose();
      }}
    >
      <PopoverPrimitive.Anchor virtualRef={anchorRef} />
      <PopoverPrimitive.Portal>
        <PopoverPrimitive.Content
          side="bottom"
          align="start"
          sideOffset={0}
          collisionPadding={8}
          role={role}
          aria-label={ariaLabel}
          data-testid={testId}
          style={{ width }}
          onOpenAutoFocus={(event) => event.preventDefault()}
          onCloseAutoFocus={(event) => event.preventDefault()}
          onPointerDownOutside={(event) => {
            const target = event.target as Node | null;
            if (target && triggerRef?.current?.contains(target)) {
              event.preventDefault();
            }
          }}
          onEscapeKeyDown={(event) => event.stopPropagation()}
          className={cn(
            "muse-backdrop-in bg-fill-blur-thick text-text-primary shadow-elevation-3 outline-none backdrop-blur-[36px]",
            className,
          )}
        >
          {children}
        </PopoverPrimitive.Content>
      </PopoverPrimitive.Portal>
    </PopoverPrimitive.Root>
  );
}
