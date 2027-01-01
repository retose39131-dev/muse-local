import type { ReactNode } from "react";
import { ArrowLeft } from "lucide-react";
import { cn } from "../../lib/utils";
import { FieldLabel } from "../ui/form-field";
import { IconButton } from "../ui/icon-button";
import { Select } from "../ui/select";
import { Switch } from "../ui/switch";
import { SettingRowContent, settingRowClassName } from "./setting-row-layout";

// setting-row re-exports these controls while both modules stay acyclic by
// sharing the low-level row layout instead of importing each other.
export interface SettingsSelectOption {
  value: string;
  label: string;
  disabled?: boolean;
}

export interface SettingsSelectRowProps {
  id?: string;
  label: ReactNode;
  ariaLabel?: string;
  description?: ReactNode;
  icon?: ReactNode;
  value: string;
  options: readonly SettingsSelectOption[];
  onValueChange: (value: string) => void;
  disabled?: boolean;
  testId?: string;
  rowTestId?: string;
  className?: string;
}

export function SettingsSelectRow({
  id,
  label,
  ariaLabel,
  description,
  icon,
  value,
  options,
  onValueChange,
  disabled = false,
  testId,
  rowTestId,
  className,
}: SettingsSelectRowProps) {
  const resolvedAriaLabel =
    ariaLabel ?? (typeof label === "string" ? label : undefined);
  return (
    <div
      data-testid={rowTestId}
      className={cn(settingRowClassName(Boolean(description)), className)}
    >
      <SettingRowContent
        icon={icon}
        label={
          id ? (
            <FieldLabel
              htmlFor={id}
              className="text-body-muse font-normal text-text-primary"
            >
              {label}
            </FieldLabel>
          ) : (
            label
          )
        }
        description={description}
        control={
          <Select
            id={id}
            data-testid={testId}
            aria-label={resolvedAriaLabel}
            variant="inline"
            value={value}
            disabled={disabled}
            onChange={(event) => onValueChange(event.target.value)}
          >
            {options.map((option) => (
              <option
                key={option.value}
                value={option.value}
                disabled={option.disabled}
              >
                {option.label}
              </option>
            ))}
          </Select>
        }
      />
    </div>
  );
}

export interface SettingsToggleRowProps {
  id: string;
  label: ReactNode;
  ariaLabel?: string;
  description?: ReactNode;
  icon?: ReactNode;
  checked: boolean;
  onCheckedChange: (checked: boolean) => void;
  disabled?: boolean;
  testId?: string;
  rowTestId?: string;
  className?: string;
}

export function SettingsToggleRow({
  id,
  label,
  ariaLabel,
  description,
  icon,
  checked,
  onCheckedChange,
  disabled = false,
  testId,
  rowTestId,
  className,
}: SettingsToggleRowProps) {
  const resolvedAriaLabel =
    ariaLabel ?? (typeof label === "string" ? label : undefined);
  return (
    <div
      data-testid={rowTestId}
      className={cn(settingRowClassName(Boolean(description)), className)}
    >
      <SettingRowContent
        icon={icon}
        label={
          <FieldLabel
            htmlFor={id}
            className="cursor-pointer text-body-muse font-normal text-text-primary"
          >
            {label}
          </FieldLabel>
        }
        description={description}
        control={
          <Switch
            id={id}
            testId={testId}
            ariaLabel={resolvedAriaLabel}
            checked={checked}
            onCheckedChange={onCheckedChange}
            disabled={disabled}
          />
        }
      />
    </div>
  );
}

export interface SettingsSubpageHeaderProps {
  title: ReactNode;
  backLabel: string;
  onBack: () => void;
  action?: ReactNode;
  testId?: string;
  backTestId?: string;
  titleTestId?: string;
  className?: string;
}

export function SettingsSubpageHeader({
  title,
  backLabel,
  onBack,
  action,
  testId,
  backTestId,
  titleTestId,
  className,
}: SettingsSubpageHeaderProps) {
  return (
    <div
      data-testid={testId}
      className={cn("flex items-center gap-2 pb-1", className)}
    >
      <IconButton
        icon={ArrowLeft}
        size={28}
        variant="filled"
        label={backLabel}
        testId={backTestId}
        onClick={onBack}
      />
      <h3
        data-testid={titleTestId}
        className="min-w-0 flex-1 truncate text-body-emphasized text-text-primary"
      >
        {title}
      </h3>
      {action ? <div className="shrink-0">{action}</div> : null}
    </div>
  );
}
