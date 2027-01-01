import type { ReactNode } from "react";
import { ArrowUpRight, ChevronRight } from "lucide-react";
import { cn } from "../../lib/utils";

export function settingRowClassName(
  hasDescription: boolean,
  interactive = false,
): string {
  const baseClassName = cn(
    "flex w-full items-center gap-3 rounded-12 px-3 py-2 text-left",
    hasDescription ? "min-h-16" : "min-h-14",
  );
  return interactive
    ? cn(
        baseClassName,
        "transition-colors duration-150 hover:bg-fill-secondary-elevated disabled:cursor-not-allowed disabled:opacity-50",
      )
    : baseClassName;
}

export interface SettingRowContentProps {
  label: ReactNode;
  description?: ReactNode;
  icon?: ReactNode;
  control?: ReactNode;
  disclosure?: "chevron" | "external";
  danger?: boolean;
}

export function SettingRowContent({
  label,
  description,
  icon,
  control,
  disclosure,
  danger = false,
}: SettingRowContentProps) {
  const disclosureIcon =
    disclosure === "chevron" ? (
      <ChevronRight
        aria-hidden="true"
        className="size-4 shrink-0 text-text-tertiary"
      />
    ) : disclosure === "external" ? (
      <ArrowUpRight
        aria-hidden="true"
        className="size-4 shrink-0 text-text-tertiary"
      />
    ) : null;
  const trailing =
    control || disclosureIcon ? (
      <span className="flex shrink-0 items-center gap-1.5">
        {control}
        {disclosureIcon}
      </span>
    ) : null;

  return (
    <>
      {icon ? (
        <span
          className={cn(
            "inline-flex shrink-0 items-center justify-center [&>svg]:size-4",
            danger && "text-text-destructive",
          )}
        >
          {icon}
        </span>
      ) : null}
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
      {trailing}
    </>
  );
}
