import { Children, Fragment, type ReactNode, isValidElement } from "react";
import { cn } from "../../lib/utils";
import { Separator } from "../ui/separator";
import { SettingRowContent, settingRowClassName } from "./setting-row-layout";

export {
  SettingsSelectRow,
  SettingsSubpageHeader,
  SettingsToggleRow,
  type SettingsSelectOption,
  type SettingsSelectRowProps,
  type SettingsSubpageHeaderProps,
  type SettingsToggleRowProps,
} from "./settings-controls";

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
  const interactive = Boolean(href || onClick);
  const rowClassName = cn(
    settingRowClassName(Boolean(description), interactive),
    className,
  );
  const content = (
    <SettingRowContent
      label={label}
      description={description}
      icon={icon}
      control={control}
      disclosure={disclosure}
      danger={danger}
    />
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
        className={rowClassName}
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
        className={rowClassName}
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
      className={rowClassName}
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
