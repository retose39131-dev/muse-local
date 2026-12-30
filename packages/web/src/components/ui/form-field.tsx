import type {
  FieldsetHTMLAttributes,
  HTMLAttributes,
  LabelHTMLAttributes,
  ReactNode,
} from "react";
import { cn } from "../../lib/utils";

export function SectionLabel({
  className,
  ...props
}: HTMLAttributes<HTMLHeadingElement>) {
  return (
    <h3
      className={cn(
        "text-subheadline-emphasized text-text-secondary",
        className,
      )}
      {...props}
    />
  );
}

export function FieldSet({
  className,
  ...props
}: FieldsetHTMLAttributes<HTMLFieldSetElement>) {
  return (
    <fieldset
      data-slot="field-set"
      className={cn("m-0 flex min-w-0 flex-col gap-3 border-0 p-0", className)}
      {...props}
    />
  );
}

export interface FieldLegendProps extends HTMLAttributes<HTMLLegendElement> {
  variant?: "legend" | "label";
}

export function FieldLegend({
  className,
  variant = "legend",
  ...props
}: FieldLegendProps) {
  return (
    <legend
      data-slot="field-legend"
      data-variant={variant}
      className={cn(
        "mb-1.5",
        variant === "label"
          ? "text-footnote-medium text-text-primary"
          : "text-subheadline-emphasized text-text-secondary",
        className,
      )}
      {...props}
    />
  );
}

export function FieldTitle({
  className,
  ...props
}: HTMLAttributes<HTMLSpanElement>) {
  return (
    <span
      data-slot="field-title"
      className={cn("block text-footnote-medium text-text-primary", className)}
      {...props}
    />
  );
}

export interface FieldGroupProps extends HTMLAttributes<HTMLDivElement> {
  columns?: 1 | 2;
}

export function FieldGroup({
  className,
  columns = 1,
  ...props
}: FieldGroupProps) {
  return (
    <div
      data-slot="field-group"
      className={cn(
        columns === 2 ? "grid gap-3 sm:grid-cols-2" : "flex flex-col gap-4",
        className,
      )}
      {...props}
    />
  );
}

export function Field({
  className,
  invalid,
  disabled,
  orientation = "vertical",
  ...props
}: HTMLAttributes<HTMLDivElement> & {
  invalid?: boolean;
  disabled?: boolean;
  orientation?: "vertical" | "horizontal";
}) {
  const rawInvalid = (props as Record<string, unknown>)["data-invalid"];
  const isInvalid =
    invalid ?? (rawInvalid !== undefined && rawInvalid !== false && rawInvalid !== "false");
  const rawDisabled = (props as Record<string, unknown>)["data-disabled"];
  const isDisabled =
    disabled ?? (rawDisabled !== undefined && rawDisabled !== false && rawDisabled !== "false");
  return (
    <div
      {...props}
      data-slot="field"
      data-invalid={isInvalid ? "true" : undefined}
      data-disabled={isDisabled ? "true" : undefined}
      data-orientation={orientation}
      className={cn(
        orientation === "horizontal"
          ? "flex flex-row items-center gap-2"
          : "flex flex-col gap-1.5",
        "data-[disabled=true]:opacity-60 data-[invalid=true]:[&_input]:border-text-destructive data-[invalid=true]:[&_label]:text-text-destructive data-[invalid=true]:[&_select]:border-text-destructive data-[invalid=true]:[&_textarea]:border-text-destructive",
        className,
      )}
    />
  );
}

export function FieldLabel({
  className,
  ...props
}: LabelHTMLAttributes<HTMLLabelElement>) {
  return (
    <label
      data-slot="field-label"
      className={cn(
        "block text-footnote-medium text-text-primary",
        className,
      )}
      {...props}
    />
  );
}

export function FieldDescription({
  className,
  ...props
}: HTMLAttributes<HTMLParagraphElement>) {
  return (
    <p
      data-slot="field-description"
      className={cn("text-caption-1 text-text-secondary", className)}
      {...props}
    />
  );
}

export function FieldError({
  className,
  children,
  ...props
}: HTMLAttributes<HTMLParagraphElement> & { children?: ReactNode }) {
  if (!children) return null;
  return (
    <p
      role="alert"
      data-slot="field-error"
      className={cn("text-caption-1 text-text-destructive", className)}
      {...props}
    >
      {children}
    </p>
  );
}

export interface FormFieldProps {
  label: ReactNode;
  htmlFor?: string;
  description?: ReactNode;
  error?: ReactNode;
  required?: boolean;
  className?: string;
  children: ReactNode;
}

export function FormField({
  label,
  htmlFor,
  description,
  error,
  required,
  className,
  children,
}: FormFieldProps) {
  return (
    <Field invalid={Boolean(error)} className={className}>
      <FieldLabel htmlFor={htmlFor}>
        {label}
        {required ? <span aria-hidden="true"> *</span> : null}
      </FieldLabel>
      {children}
      {description ? <FieldDescription>{description}</FieldDescription> : null}
      <FieldError>{error}</FieldError>
    </Field>
  );
}
