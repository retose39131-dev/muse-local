import type { PolicyEffect } from "@muse/shared";
import { useI18n } from "../../lib/i18n";
import { cn } from "../../lib/utils";
import { Select, type SelectProps } from "../ui/select";

export type PolicyEffectFilterValue = PolicyEffect | "all";

export interface PolicyEffectOption<
  T extends PolicyEffectFilterValue = PolicyEffect,
> {
  value: T;
  label: string;
  disabled?: boolean;
}

export interface PolicyEffectSelectProps<
  T extends PolicyEffectFilterValue = PolicyEffect,
> {
  id?: string;
  value: T;
  onChange: (value: T) => void;
  disabled?: boolean;
  ariaLabel: string;
  testId?: string;
  size?: "sm" | "md";
  variant?: SelectProps["variant"];
  includeAll?: boolean;
  options?: readonly PolicyEffectOption<T>[];
  className?: string;
}

/**
 * Pure presentational Allow / Ask / Deny (and optional All) selector shared
 * across Sentinel Policy, Connector, MCP, and Browser permission surfaces.
 */
export function PolicyEffectSelect<
  T extends PolicyEffectFilterValue = PolicyEffect,
>({
  id,
  value,
  onChange,
  disabled = false,
  ariaLabel,
  testId,
  size = "md",
  variant = "inline",
  includeAll = false,
  options,
  className,
}: PolicyEffectSelectProps<T>) {
  const { t } = useI18n();
  const defaultOptions: readonly PolicyEffectOption<PolicyEffectFilterValue>[] =
    [
      ...(includeAll ? [{ value: "all" as const, label: t("All") }] : []),
      { value: "allow" as const, label: t("Allow") },
      { value: "ask" as const, label: t("Ask") },
      { value: "deny" as const, label: t("Deny") },
    ];
  const resolvedOptions = (options ??
    defaultOptions) as readonly PolicyEffectOption<T>[];
  const sizeClass =
    size === "sm"
      ? variant === "inline"
        ? "py-1 pl-2 pr-5 text-footnote"
        : "h-8 text-footnote"
      : undefined;

  return (
    <Select
      id={id}
      data-slot="policy-effect-select"
      data-testid={testId}
      aria-label={ariaLabel}
      variant={variant}
      value={value}
      disabled={disabled}
      onChange={(event) => {
        const matched = resolvedOptions.find(
          (option) => option.value === event.target.value,
        );
        if (matched) onChange(matched.value);
      }}
      className={cn(sizeClass, className)}
    >
      {resolvedOptions.map((option) => (
        <option
          key={option.value}
          value={option.value}
          disabled={option.disabled}
        >
          {option.label}
        </option>
      ))}
    </Select>
  );
}
