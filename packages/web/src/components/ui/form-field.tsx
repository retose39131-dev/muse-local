import type { HTMLAttributes, LabelHTMLAttributes, ReactNode } from "react";
import { cn } from "../../lib/utils";

export function SectionLabel({
  className,
  ...props
}: HTMLAttributes<HTMLHeadingElement>) {
  return (
    <h3
      className={cn(
        "px-1 text-subheadline text-text-secondary",
        className,
      )}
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
  return (
    <div
      data-invalid={invalid ? "true" : undefined}
      data-disabled={disabled ? "true" : undefined}
      data-orientation={orientation}
      className={cn(
        orientation === "horizontal"
          ? "flex flex-row items-center gap-2"
          : "flex flex-col gap-1.5",
        className,
      )}
      {...props}
    />
  );
}

export function FieldLabel({
  className,
  ...props
}: LabelHTMLAttributes<HTMLLabelElement>) {
  return (
    <label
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
