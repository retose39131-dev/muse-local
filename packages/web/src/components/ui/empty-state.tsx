import type { ComponentType, ReactNode } from "react";
import { cn } from "../../lib/utils";

export type EmptyStateVariant =
  | "default"
  | "dashed"
  | "subtle"
  | "card"
  | "compact-dashed";

export interface EmptyStateProps {
  icon?: ComponentType<{ className?: string }>;
  title?: ReactNode;
  description?: ReactNode;
  action?: ReactNode;
  variant?: EmptyStateVariant;
  testId?: string;
  className?: string;
}

const variantClasses: Record<EmptyStateVariant, string> = {
  default: "items-center justify-center gap-2 px-4 py-10 text-center",
  dashed:
    "items-center justify-center gap-2 rounded-2xl border border-dashed border-fill-divider px-6 py-8 text-center",
  subtle: "items-start gap-1 px-3 py-2.5 text-left",
  card: "items-center gap-1 rounded-12 bg-fill-secondary px-3 py-4 text-center",
  "compact-dashed":
    "items-start gap-1 rounded-xl border border-dashed border-fill-divider px-3.5 py-4 text-left",
};

export function EmptyState({
  icon: Icon,
  title,
  description,
  action,
  variant = "default",
  testId,
  className,
}: EmptyStateProps) {
  const isCompact =
    variant === "subtle" || variant === "card" || variant === "compact-dashed";
  return (
    <div
      data-slot="empty-state"
      data-variant={variant}
      data-testid={testId}
      className={cn("flex flex-col", variantClasses[variant], className)}
    >
      {Icon ? (
        <Icon className="size-6 text-text-tertiary" />
      ) : null}
      {title ? (
        <p className="text-[15px] font-medium leading-5 text-text-primary">
          {title}
        </p>
      ) : null}
      {description ? (
        <p
          className={cn(
            "text-footnote text-text-secondary",
            !isCompact && "max-w-sm",
          )}
        >
          {description}
        </p>
      ) : null}
      {action ? <div className="mt-2">{action}</div> : null}
    </div>
  );
}
