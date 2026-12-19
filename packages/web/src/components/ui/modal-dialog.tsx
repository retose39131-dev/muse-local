import { useEffect, useId, useRef, type HTMLAttributes, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { cn } from "../../lib/utils";

export type ModalSize = "sm" | "md" | "lg" | "xl" | "shortcuts";

const sizeClasses: Record<ModalSize, string> = {
  sm: "max-w-[420px]",
  md: "max-w-[512px]",
  lg: "max-w-[800px]",
  xl: "max-w-[960px]",
  shortcuts: "max-w-[448px]",
};

let modalRenderSequence = 0;

const FOCUSABLE_SELECTOR = [
  "a[href]",
  "area[href]",
  "button:not([disabled])",
  'input:not([disabled]):not([type="hidden"])',
  "select:not([disabled])",
  "textarea:not([disabled])",
  "iframe",
  "object",
  "embed",
  '[contenteditable="true"]',
  '[tabindex]:not([tabindex="-1"])',
].join(",");

function focusableElements(container: HTMLElement): HTMLElement[] {
  return Array.from(container.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR)).filter(
    (element) => element.getAttribute("aria-hidden") !== "true" && element.tabIndex !== -1,
  );
}

export interface ModalDialogProps extends Omit<HTMLAttributes<HTMLDivElement>, "title"> {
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
  style,
  children,
  ...props
}: ModalDialogProps) {
  const titleId = useId();
  const rootRef = useRef<HTMLDivElement | null>(null);
  const panelRef = useRef<HTMLElement | null>(null);
  const restoreFocusRef = useRef<HTMLElement | null>(null);
  const orderRef = useRef<number | null>(null);
  if (orderRef.current === null) orderRef.current = ++modalRenderSequence;

  useEffect(() => {
    const previous = document.activeElement;
    restoreFocusRef.current =
      previous instanceof HTMLElement && previous !== document.body ? previous : null;
    const panel = panelRef.current;
    if (panel) {
      const initial = focusableElements(panel)[0] ?? panel;
      initial.focus({ preventScroll: true });
    }
    return () => {
      const target = restoreFocusRef.current;
      if (target && target.isConnected) {
        target.focus({ preventScroll: true });
      }
    };
  }, []);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      const root = rootRef.current;
      const dialogs = document.querySelectorAll<HTMLElement>('[role="dialog"][aria-modal="true"]');
      let topmost: HTMLElement | null = null;
      let topmostOrder = -Infinity;
      for (const dialog of dialogs) {
        const order = Number(dialog.dataset.modalOrder ?? 0);
        if (order > topmostOrder) {
          topmost = dialog;
          topmostOrder = order;
        }
      }
      if (!root || topmost !== root) return;
      if (event.key === "Escape" && closeOnEscape && onClose) {
        event.preventDefault();
        event.stopPropagation();
        event.stopImmediatePropagation();
        onClose();
        return;
      }
      if (event.key !== "Tab") return;
      const panel = panelRef.current;
      if (!panel) return;
      const items = focusableElements(panel);
      if (items.length === 0) {
        event.preventDefault();
        panel.focus({ preventScroll: true });
        return;
      }
      const first = items[0]!;
      const last = items[items.length - 1]!;
      const active = document.activeElement;
      if (event.shiftKey) {
        if (active === first || active === panel || !panel.contains(active)) {
          event.preventDefault();
          last.focus({ preventScroll: true });
        }
      } else if (active === last || !panel.contains(active)) {
        event.preventDefault();
        first.focus({ preventScroll: true });
      }
    };
    window.addEventListener("keydown", onKeyDown, true);
    return () => window.removeEventListener("keydown", onKeyDown, true);
  }, [closeOnEscape, onClose]);

  const content = (
    <div
      ref={rootRef}
      role="dialog"
      aria-modal="true"
      aria-labelledby={titleId}
      data-testid={testId}
      data-modal-order={orderRef.current}
      data-print-hidden
      style={{ zIndex: 60 + (orderRef.current ?? 0), ...style }}
      className={cn(
        "muse-backdrop-in fixed inset-0 flex items-center justify-center bg-fill-dialog-overlay p-3 sm:p-6",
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
        ref={panelRef}
        tabIndex={-1}
        className={cn(
          "muse-modal-card relative w-full rounded-32 bg-bg-primary text-text-primary shadow-elevation-3 outline-none",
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
  if (typeof document === "undefined") return content;
  return createPortal(content, document.body);
}
