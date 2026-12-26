import type { ReactNode } from "react";
import { X } from "lucide-react";
import { cn } from "../../lib/utils";

export interface ChatDockReplyContext {
  eyebrow: string;
  title: string;
  snippet?: string;
  ignoreLabel: string;
  onIgnore: () => void;
}

export interface ChatDockPaneProps {
  open: boolean;
  onClose: () => void;
  title?: string;
  closeLabel?: string;
  replyContext?: ChatDockReplyContext | null;
  children: ReactNode;
  composer?: ReactNode;
  testId?: string;
  className?: string;
}

/**
 * 378px left-docked discussion / side chat pane used by Feed, Ideas and
 * Goals. Rendered as a flex sibling so the main content column reflows.
 */
export function ChatDockPane({
  open,
  onClose,
  title,
  closeLabel = "Close",
  replyContext = null,
  children,
  composer,
  testId = "chat-dock-pane",
  className,
}: ChatDockPaneProps) {
  if (!open) return null;
  return (
    <aside
      data-testid={testId}
      data-open="true"
      className={cn(
        "muse-dock-pane flex h-full w-[378px] max-w-full shrink-0 flex-col overflow-hidden border-r border-fill-divider bg-bg-primary text-text-primary",
        className,
      )}
    >
      <header className="flex shrink-0 flex-col gap-2 border-b border-fill-divider px-4 py-3">
        <div className="flex items-center gap-2">
          {title ? (
            <h2 className="min-w-0 flex-1 truncate text-body-emphasized">
              {title}
            </h2>
          ) : (
            <span className="min-w-0 flex-1" />
          )}
          <button
            type="button"
            data-testid="dock-close"
            aria-label={closeLabel}
            onClick={onClose}
            className="inline-flex size-8 shrink-0 items-center justify-center rounded-full text-text-secondary transition-colors duration-150 hover:bg-fill-secondary hover:text-text-primary"
          >
            <X className="size-4" />
          </button>
        </div>
        {replyContext ? (
          <div
            data-testid="dock-reply-context"
            className="flex flex-col gap-1 rounded-12 bg-fill-secondary p-3"
          >
            <div className="flex items-center justify-between gap-2">
              <span className="text-footnote-medium text-text-primary">
                {replyContext.eyebrow}
              </span>
              <button
                type="button"
                data-testid="dock-ignore-quote"
                onClick={replyContext.onIgnore}
                className="inline-flex h-6 shrink-0 items-center rounded-full bg-fill-primary px-2.5 text-caption-1 font-medium text-text-primary shadow-elevation-1 transition-colors duration-150 hover:bg-fill-secondary-elevated"
              >
                {replyContext.ignoreLabel}
              </button>
            </div>
            <p
              data-testid="dock-quote-title"
              className="truncate text-subheadline-medium text-text-primary"
            >
              {replyContext.title}
            </p>
            {replyContext.snippet ? (
              <p
                data-testid="dock-quote-snippet"
                className="line-clamp-2 text-footnote text-text-secondary"
              >
                {replyContext.snippet}
              </p>
            ) : null}
          </div>
        ) : null}
      </header>
      <div className="muse-scrollbar min-h-0 flex-1 overflow-y-auto px-4 py-4">
        {children}
      </div>
      {composer ? (
        <div className="shrink-0 px-4 pb-4 pt-2">{composer}</div>
      ) : null}
    </aside>
  );
}
