import { Children, Fragment, isValidElement, type ReactNode } from "react";
import { ArrowLeft, ArrowUpRight, ChevronRight } from "lucide-react";
import { cn } from "../../lib/utils";
import { FieldLabel } from "../ui/form-field";
import { IconButton } from "../ui/icon-button";
import { Select } from "../ui/select";
import { Separator } from "../ui/separator";
import { Switch } from "../ui/switch";

export interface SettingRowProps {
  label: ReactNode;
  description?: ReactNode;
  icon?: ReactNode;
  control?: ReactNode;
  disclosure?: "chevron" | "external";
  onClick?: () => void;
  href?: string;
  external?: boolean;
  disabled?: boolean;
  testId?: string;
  "data-testid"?: string;
  "data-current"?: string;
  "aria-busy"?: boolean;
  className?: string;
  danger?: boolean;
}

export function SettingRow({
  label,
  description,
  icon,
  control,
  disclosure,
  onClick,
  href,
  external = false,
  disabled = false,
  testId,
  "data-testid": dataTestId,
  "data-current": dataCurrent,
  "aria-busy": ariaBusy,
  className,
  danger = false,
}: SettingRowProps) {
  const resolvedTestId = testId ?? dataTestId;
  const heightClass = description ? "min-h-16" : "min-h-14";
  const baseClass = cn(
    "flex w-full items-center gap-3 rounded-12 px-3 py-2 text-left",
    heightClass,
  );
  const interactiveClass = cn(
    baseClass,
    "transition-colors duration-150 hover:bg-fill-secondary-elevated disabled:cursor-not-allowed disabled:opacity-50",
  );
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

  const content = (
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

  if (href) {
    return (
      <a
        data-testid={resolvedTestId}
        data-current={dataCurrent}
        aria-busy={ariaBusy}
        href={href}
        {...(external
          ? { target: "_blank", rel: "noreferrer noopener" }
          : {})}
        className={cn(interactiveClass, className)}
      >
        {content}
      </a>
    );
  }
  if (onClick) {
    return (
      <button
        type="button"
        data-testid={resolvedTestId}
        data-current={dataCurrent}
        aria-busy={ariaBusy}
        disabled={disabled}
        onClick={onClick}
        className={cn(interactiveClass, className)}
      >
        {content}
      </button>
    );
  }
  return (
    <div
      data-testid={resolvedTestId}
      data-current={dataCurrent}
      aria-busy={ariaBusy}
      className={cn(baseClass, className)}
    >
      {content}
    </div>
  );
}

export interface SettingsGroupProps {
  label?: ReactNode;
  action?: ReactNode;
  footer?: ReactNode;
  divided?: boolean;
  children: ReactNode;
  className?: string;
  testId?: string;
}

export function SettingsGroup({
  label,
  action,
  footer,
  divided = false,
  children,
  className,
  testId,
}: SettingsGroupProps) {
  const items = divided ? Children.toArray(children) : null;
  return (
    <section data-testid={testId} className={cn("flex flex-col", className)}>
      {label || action ? (
        <div className="mb-1.5 flex items-center justify-between gap-2">
          {label ? (
            <h3 className="text-subheadline-emphasized text-text-secondary">
              {label}
            </h3>
          ) : (
            <span />
          )}
          {action ? <div className="shrink-0">{action}</div> : null}
        </div>
      ) : null}
      <div className="flex flex-col rounded-16 bg-fill-secondary-elevated p-1.5">
        {items
          ? items.map((child, index) => (
              <Fragment
                key={isValidElement(child) && child.key !== null ? child.key : index}
              >
                {index > 0 ? <Separator className="mx-3 w-auto" /> : null}
                {child}
              </Fragment>
            ))
          : children}
      </div>
      {footer ? (
        <div className="mt-1.5 px-1 text-footnote text-text-secondary">
          {footer}
        </div>
      ) : null}
    </section>
  );
}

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
    <SettingRow
      testId={rowTestId}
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
      className={className}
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
    <SettingRow
      testId={rowTestId}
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
      className={className}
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
