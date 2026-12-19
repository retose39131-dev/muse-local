import type { ReactNode } from "react";
import { cn } from "../../lib/utils";

export interface WorkspaceHeaderProps {
  title: string;
  subtitle?: ReactNode;
  actions?: ReactNode;
  testId?: string;
  className?: string;
}

export function WorkspaceHeader({
  title,
  subtitle,
  actions,
  testId,
  className,
}: WorkspaceHeaderProps) {
  return (
    <header
      data-testid={testId}
      className={cn(
        "flex flex-col gap-3 sm:flex-row sm:items-start",
        className,
      )}
    >
      <div className="min-w-0 flex-1">
        <h1 className="text-page-title text-text-primary">{title}</h1>
        {subtitle ? (
          <p className="mt-2 max-w-[768px] text-title-3 text-text-primary">
            {subtitle}
          </p>
        ) : null}
      </div>
      {actions ? (
        <div className="flex w-full flex-wrap items-center gap-2 sm:w-auto sm:shrink-0 sm:pt-1">
          {actions}
        </div>
      ) : null}
    </header>
  );
}
