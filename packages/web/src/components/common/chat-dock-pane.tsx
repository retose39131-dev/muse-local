import type { ReactNode } from "react";
import { X } from "lucide-react";
import { cn } from "../../lib/utils";

export interface ChatDockPaneProps {
  open: boolean;
  onClose: () => void;
  title?: string;
  closeLabel?: string;
  children: ReactNode;
  composer?: ReactNode;
  testId?: string;
  className?: string;
}

/**
 * 378px left-docked discussion / side chat pane used by Feed and
 * side-by-side conversations. Flex sibling so the main content reflows.
 */
export function ChatDockPane({
  open,
  onClose,
  title,
  closeLabel = "Close",
  children,
  composer,
  testId = "chat-dock-pane",
  className,
}: ChatDockPaneProps) {
  if (!open) return null;
  return (
    <aside
      data-testid={testId}
      className={cn(
        "flex h-full w-[378px] shrink-0 flex-col border-r border-fill-divider bg-bg-primary text-text-primary",
        className,
      )}
    >
      {title ? (
        <header className="flex h-[60px] shrink-0 items-center gap-2 border-b border-fill-divider px-4">
          <h2 className="min-w-0 flex-1 truncate text-body-emphasized">
            {title}
          </h2>
          <button
            type="button"
            aria-label={closeLabel}
            onClick={onClose}
            className="inline-flex size-8 items-center justify-center rounded-full text-text-secondary transition-colors duration-150 hover:bg-fill-secondary hover:text-text-primary"
          >
            <X className="size-4" />
          </button>
        </header>
      ) : null}
      <div className="muse-scrollbar min-h-0 flex-1 overflow-y-auto px-4 py-4">
        {children}
      </div>
      {composer ? (
        <div className="shrink-0 px-4 pb-4 pt-2">{composer}</div>
      ) : null}
    </aside>
  );
}
