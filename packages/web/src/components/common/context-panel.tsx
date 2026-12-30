import type { ReactNode } from "react";
import { Search, X } from "lucide-react";
import { cn } from "../../lib/utils";
import { IconButton } from "../ui/icon-button";
import {
  InputGroup,
  InputGroupAddon,
  InputGroupInput,
} from "../ui/input-group";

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
 * Left context panel: 240px column for Chat threads and 280px column for
 * Library navigation (matching real Meta Muse). Becomes an overlay drawer on mobile.
 */
export function ContextPanel({
  variant = "chat",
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
  const isLibrary = variant === "library";
  return (
    <aside
      aria-label={ariaLabel}
      data-testid={testId}
      data-variant={variant}
      data-print-hidden
      data-collapsed={collapsed ? "true" : "false"}
      className={cn(
        "muse-context-sidebar fixed inset-y-0 left-0 z-50 flex max-w-[86vw] flex-col border-r border-fill-divider bg-bg-primary text-text-primary transition-[transform,width,opacity] duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] md:static md:z-auto md:max-w-none",
        isLibrary ? "w-[280px] md:w-[280px]" : "w-[240px] md:w-[240px]",
        collapsed
          ? "max-md:pointer-events-none max-md:-translate-x-full max-md:opacity-0 md:w-0 md:overflow-hidden md:border-r-0 md:opacity-0 md:pointer-events-none"
          : "max-md:translate-x-0 max-md:opacity-100 md:opacity-100",
      )}
    >
      <div className="flex h-[60px] shrink-0 items-center gap-1.5 px-3">
        <InputGroup
          variant="search"
          className="h-9 min-w-0 flex-1 border-fill-divider bg-fill-blur-thick backdrop-blur-[36px]"
        >
          <InputGroupAddon align="start">
            <Search
              aria-hidden="true"
              className="size-4 text-text-secondary"
              strokeWidth={1.8}
            />
          </InputGroupAddon>
          <InputGroupInput
            data-testid={searchTestId}
            aria-label={searchAriaLabel ?? searchPlaceholder}
            type={searchType}
            value={searchValue}
            placeholder={searchPlaceholder}
            onChange={(event) => onSearchChange(event.target.value)}
            className="pl-2 pr-3.5"
          />
        </InputGroup>
        {headerAction}
        {onClose && !headerAction ? (
          <IconButton
            icon={X}
            label={closeLabel}
            size={28}
            variant="plain"
            testId="sidebar-close"
            onClick={onClose}
            className="md:hidden"
          />
        ) : null}
      </div>
      <div className="muse-scrollbar flex min-h-0 flex-1 flex-col overflow-y-auto px-4 pb-3">
        {children}
      </div>
      {footer ? <div className="shrink-0 px-4 pb-4">{footer}</div> : null}
    </aside>
  );
}
