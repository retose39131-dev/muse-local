import { useEffect, useRef, type HTMLAttributes, type ReactNode } from "react";
import * as DialogPrimitive from "@radix-ui/react-dialog";
import { cn } from "@/lib/utils";

export type ModalSize = "sm" | "md" | "lg" | "xl" | "shortcuts";

const sizeClasses: Record<ModalSize, string> = {
  sm: "max-w-[420px]",
  md: "max-w-[512px]",
  lg: "max-w-[800px]",
  xl: "max-w-[960px]",
  shortcuts: "max-w-[448px]",
};

export interface ModalDialogProps extends Omit<HTMLAttributes<HTMLDivElement>, "title"> {
  /** Accessible dialog title. Rendered as a visually hidden heading. */
  title: string;
  /** Accessible description; defaults to an sr-only fallback derived from title. */
  description?: ReactNode;
  size?: ModalSize;
  onClose?: () => void;
  panelClassName?: string;
  overlayClassName?: string;
  closeOnBackdrop?: boolean;
  closeOnEscape?: boolean;
  testId?: string;
  children: ReactNode;
}

/**
 * Shared modal shell built on Radix Dialog: focus trap, layered Escape
 * dismissal, labelled dialog semantics and Meta Muse's frosted modal surface.
 */
export function ModalDialog({
  title,
  description,
  size = "md",
  onClose,
  panelClassName,
  overlayClassName,
  closeOnBackdrop = true,
  closeOnEscape = true,
  testId,
  className,
  style,
  onClick,
  children,
  ...props
}: ModalDialogProps) {
  const restoreFocusRef = useRef<HTMLElement | null>(null);

  useEffect(() => {
    const previous = document.activeElement;
    restoreFocusRef.current =
      previous instanceof HTMLElement && previous !== document.body ? previous : null;
    return () => {
      const target = restoreFocusRef.current;
      if (target && target.isConnected) {
        target.focus({ preventScroll: true });
      }
    };
  }, []);

  return (
    <DialogPrimitive.Root
      open
      onOpenChange={(next) => {
        if (!next) onClose?.();
      }}
    >
      <DialogPrimitive.Portal>
        <DialogPrimitive.Overlay
          data-print-hidden
          data-slot="dialog-overlay"
          data-testid={testId ? `${testId}-overlay` : "modal-dialog-overlay"}
          className={cn(
            "muse-backdrop-in fixed inset-0 bg-fill-dialog-overlay",
            overlayClassName,
          )}
        />
        <DialogPrimitive.Content
          aria-modal="true"
          data-testid={testId}
          data-print-hidden
          style={style}
          className={cn(
            "muse-backdrop-in fixed inset-0 flex items-center justify-center p-3 outline-none sm:p-6",
            className,
          )}
          onEscapeKeyDown={(event) => {
            event.stopPropagation();
            if (!closeOnEscape) event.preventDefault();
          }}
          onPointerDownOutside={(event) => {
            if (!closeOnBackdrop) event.preventDefault();
          }}
          onInteractOutside={(event) => {
            if (!closeOnBackdrop) event.preventDefault();
          }}
          onClick={(event) => {
            onClick?.(event);
            if (
              !event.defaultPrevented &&
              closeOnBackdrop &&
              event.target === event.currentTarget
            ) {
              onClose?.();
            }
          }}
          {...props}
        >
          <section
            tabIndex={-1}
            className={cn(
              "muse-modal-card relative w-full squircle-32 bg-bg-primary text-text-primary shadow-elevation-3 outline-none",
              sizeClasses[size],
              panelClassName,
            )}
          >
            <DialogPrimitive.Title asChild>
              <h2 className="sr-only">{title}</h2>
            </DialogPrimitive.Title>
            <DialogPrimitive.Description
              className={cn(
                description ? "text-body-muse text-text-secondary" : "sr-only",
              )}
            >
              {description ?? title}
            </DialogPrimitive.Description>
            {children}
          </section>
        </DialogPrimitive.Content>
      </DialogPrimitive.Portal>
    </DialogPrimitive.Root>
  );
}
