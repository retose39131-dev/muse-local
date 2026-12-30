import * as React from "react";
import { cva, type VariantProps } from "class-variance-authority";
import { cn } from "../../lib/utils";
import type { InputProps, InputSize } from "./input";

const inputGroupVariants = cva(
  "relative flex w-full items-center border border-transparent bg-fill-secondary-elevated transition-colors duration-150 focus-within:border-accent focus-within:bg-fill-primary has-[[aria-invalid=true]]:border-text-destructive has-[:disabled]:opacity-60",
  {
    variants: {
      variant: {
        default: "rounded-12",
        search: "h-10 rounded-full",
      },
    },
    defaultVariants: {
      variant: "default",
    },
  },
);

export interface InputGroupProps
  extends React.HTMLAttributes<HTMLDivElement>,
    VariantProps<typeof inputGroupVariants> {}

export function InputGroup({
  className,
  variant = "default",
  ...props
}: InputGroupProps) {
  return (
    <div
      data-slot="input-group"
      className={cn(inputGroupVariants({ variant }), className)}
      {...props}
    />
  );
}

const inputSizeClasses: Record<InputSize, string> = {
  sm: "h-8 text-footnote",
  md: "h-9 text-subheadline",
  lg: "h-10 text-subheadline",
};

export const InputGroupInput = React.forwardRef<HTMLInputElement, InputProps>(
  ({ className, inputSize = "md", variant: _variant, ...props }, ref) => (
    <input
      ref={ref}
      data-slot="input-group-control"
      className={cn(
        "min-w-0 flex-1 border-0 bg-transparent px-3 text-text-primary shadow-none outline-none placeholder:text-text-tertiary disabled:cursor-not-allowed",
        inputSizeClasses[inputSize],
        className,
      )}
      {...props}
    />
  ),
);
InputGroupInput.displayName = "InputGroupInput";

export const InputGroupTextarea = React.forwardRef<
  HTMLTextAreaElement,
  React.TextareaHTMLAttributes<HTMLTextAreaElement>
>(({ className, ...props }, ref) => (
  <textarea
    ref={ref}
    data-slot="input-group-control"
    className={cn(
      "muse-scrollbar min-h-[80px] min-w-0 flex-1 resize-y border-0 bg-transparent px-3 py-2.5 text-subheadline text-text-primary shadow-none outline-none placeholder:text-text-tertiary disabled:cursor-not-allowed",
      className,
    )}
    {...props}
  />
));
InputGroupTextarea.displayName = "InputGroupTextarea";

export interface InputGroupAddonProps
  extends React.HTMLAttributes<HTMLSpanElement> {
  align?: "start" | "end";
}

export function InputGroupAddon({
  className,
  align = "end",
  ...props
}: InputGroupAddonProps) {
  return (
    <span
      data-slot="input-group-addon"
      data-align={align}
      className={cn(
        "inline-flex shrink-0 items-center text-text-secondary",
        align === "start" ? "order-first pl-3" : "order-last pr-1",
        className,
      )}
      {...props}
    />
  );
}
