import type { ReactNode } from "react";
import { cn } from "../../lib/utils";

export interface SettingRowProps {
  label: ReactNode;
  description?: ReactNode;
  icon?: ReactNode;
  control?: ReactNode;
  onClick?: () => void;
  href?: string;
  external?: boolean;
  testId?: string;
  className?: string;
  danger?: boolean;
}

export function SettingRow({
  label,
  description,
  icon,
  control,
  onClick,
  href,
  external = false,
  testId,
  className,
  danger = false,
}: SettingRowProps) {
  const rowClass =
    "flex min-h-[54px] w-full items-center gap-3 rounded-12 px-3 py-2 text-left transition-colors duration-150 hover:bg-fill-secondary-elevated";
  const content = (
    <>
      {icon ? <span className="shrink-0">{icon}</span> : null}
      <span className="min-w-0 flex-1">
        <span
          className={cn(
            "block text-body-muse text-text-primary",
            danger && "text-text-destructive",
          )}
        >
          {label}
        </span>
        {description ? (
          <span className="mt-0.5 block text-subheadline text-text-secondary">
            {description}
          </span>
        ) : null}
      </span>
      {control ? <span className="shrink-0">{control}</span> : null}
    </>
  );
  if (href) {
    return (
      <a
        data-testid={testId}
        href={href}
        {...(external
          ? { target: "_blank", rel: "noreferrer noopener" }
          : {})}
        className={cn(rowClass, className)}
      >
        {content}
      </a>
    );
  }
  if (onClick) {
    return (
      <button
        type="button"
        data-testid={testId}
        onClick={onClick}
        className={cn(rowClass, className)}
      >
        {content}
      </button>
    );
  }
  return (
    <div
      data-testid={testId}
      className={cn(
        "flex min-h-[54px] w-full items-center gap-3 rounded-12 px-3 py-2",
        className,
      )}
    >
      {content}
    </div>
  );
}

export function SettingsGroup({
  label,
  children,
  className,
  testId,
}: {
  label?: string;
  children: ReactNode;
  className?: string;
  testId?: string;
}) {
  return (
    <section data-testid={testId} className={cn("flex flex-col gap-2", className)}>
      {label ? (
        <h3 className="px-1 text-subheadline-medium text-text-secondary">
          {label}
        </h3>
      ) : null}
      <div className="flex flex-col rounded-16 bg-fill-secondary-elevated p-1.5">
        {children}
      </div>
    </section>
  );
}

