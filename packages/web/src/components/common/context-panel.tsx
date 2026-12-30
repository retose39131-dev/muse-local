import type { ReactNode } from "react";
import { Search, X } from "lucide-react";
import { cn } from "../../lib/utils";

export interface ContextPanelProps {
  variant?: "chat" | "library";
  collapsed: boolean;
  ariaLabel: string;
  testId?: string;
  searchValue: string;
  onSearchChange: (value: string) => void;
  searchPlaceholder: string;
  searchTestId?: string;
  searchAriaLabel?: string;
  searchType?: string;
  onClose?: () => void;
  closeLabel?: string;
  headerAction?: ReactNode;
  children: ReactNode;
  footer?: ReactNode;
}

/**
 * Left context panel: uniform 240px column for both Chat threads and Library
 * navigation (matching real Meta Muse). Becomes an overlay drawer on mobile.
 */
export function ContextPanel({
  collapsed,
  ariaLabel,
  testId = "sidebar",
  searchValue,
  onSearchChange,
  searchPlaceholder,
  searchTestId,
  searchAriaLabel,
  searchType = "search",
  onClose,
  closeLabel = "Collapse sidebar",
  headerAction,
  children,
  footer,
}: ContextPanelProps) {
  return (
    <aside
      aria-label={ariaLabel}
      data-testid={testId}
      data-print-hidden
      data-collapsed={collapsed ? "true" : "false"}
      className={cn(
        "muse-context-sidebar fixed inset-y-0 left-0 z-50 flex w-[240px] max-w-[86vw] flex-col border-r border-fill-divider bg-bg-primary text-text-primary transition-[transform,width,opacity] duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] md:static md:z-auto md:max-w-none md:w-[240px]",
        collapsed
          ? "max-md:pointer-events-none max-md:-translate-x-full max-md:opacity-0 md:w-0 md:overflow-hidden md:border-r-0 md:opacity-0 md:pointer-events-none"
          : "max-md:translate-x-0 max-md:opacity-100 md:opacity-100",
      )}
    >
      <div className="flex h-[60px] shrink-0 items-center gap-1.5 px-3">
        <div className="relative min-w-0 flex-1">
          <Search
            className="pointer-events-none absolute left-3 top-1/2 z-10 size-4 -translate-y-1/2 text-text-secondary"
            strokeWidth={1.8}
          />
          <input
            data-testid={searchTestId}
            aria-label={searchAriaLabel ?? searchPlaceholder}
            type={searchType}
            value={searchValue}
            placeholder={searchPlaceholder}
            onChange={(event) => onSearchChange(event.target.value)}
            className="h-9 w-full rounded-full border border-fill-divider bg-fill-primary pl-9 pr-3.5 text-subheadline text-text-primary outline-none transition-colors duration-150 placeholder:text-text-tertiary focus:border-accent"
          />
        </div>
        {headerAction}
        {onClose && !headerAction ? (
          <button
            type="button"
            data-testid="sidebar-close"
            aria-label={closeLabel}
            title={closeLabel}
            onClick={onClose}
            className="inline-flex size-7 shrink-0 items-center justify-center rounded-full text-text-secondary transition-colors duration-150 hover:bg-fill-secondary hover:text-text-primary md:hidden"
          >
            <X className="size-4" />
          </button>
        ) : null}
      </div>
      <div className="muse-scrollbar flex min-h-0 flex-1 flex-col overflow-y-auto px-4 pb-3">
        {children}
      </div>
      {footer ? <div className="shrink-0 px-4 pb-4">{footer}</div> : null}
    </aside>
  );
}
