import {
  useEffect,
  useId,
  type HTMLAttributes,
  type ReactNode,
} from "react";
import { cn } from "../../lib/utils";

export type ModalSize = "sm" | "md" | "lg" | "xl" | "shortcuts";

const sizeClasses: Record<ModalSize, string> = {
  sm: "max-w-[420px]",
  md: "max-w-[512px]",
  lg: "max-w-[800px]",
  xl: "max-w-[960px]",
  shortcuts: "max-w-[448px]",
};

export interface ModalDialogProps
  extends Omit<HTMLAttributes<HTMLDivElement>, "title"> {
  /** Accessible dialog title. Rendered as a visually hidden heading. */
  title: string;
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
 * Shared modal shell: backdrop click, Escape handling, focus-safe labelled
 * dialog semantics and Meta Muse's frosted large-radius modal surface.
 */
export function ModalDialog({
  title,
  size = "md",
  onClose,
  panelClassName,
  overlayClassName,
  closeOnBackdrop = true,
  closeOnEscape = true,
  testId,
  className,
  children,
  ...props
}: ModalDialogProps) {
  const titleId = useId();

  useEffect(() => {
    if (!closeOnEscape || !onClose) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [closeOnEscape, onClose]);

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby={titleId}
      data-testid={testId}
      className={cn(
        "muse-backdrop-in fixed inset-0 z-[60] flex items-center justify-center bg-fill-dialog-overlay p-3 sm:p-6",
        overlayClassName,
        className,
      )}
      onClick={(event) => {
        if (closeOnBackdrop && event.target === event.currentTarget) {
          onClose?.();
        }
      }}
      {...props}
    >
      <section
        className={cn(
          "muse-modal-card relative w-full rounded-32 bg-bg-primary text-text-primary shadow-elevation-3",
          sizeClasses[size],
          panelClassName,
        )}
      >
        <h2 id={titleId} className="sr-only">
          {title}
        </h2>
        {children}
      </section>
    </div>
  );
}
