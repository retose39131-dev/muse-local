import * as React from "react";
import { cn } from "../../lib/utils";

export type InputVariant = "default" | "pill" | "search";
export type InputSize = "sm" | "md" | "lg";

export interface InputProps
  extends Omit<React.InputHTMLAttributes<HTMLInputElement>, "size"> {
  variant?: InputVariant;
  inputSize?: InputSize;
}

const sizeClasses: Record<InputSize, string> = {
  sm: "h-8 text-footnote",
  md: "h-9 text-subheadline",
  lg: "h-10 text-subheadline",
};

const pillClasses =
  "rounded-full border border-fill-divider bg-fill-blur-thick pl-9 pr-4 text-subheadline-medium text-text-primary placeholder:text-text-tertiary backdrop-blur-[36px] focus:border-accent";

const variantClasses: Record<InputVariant, string> = {
  default:
    "rounded-12 border border-transparent bg-fill-secondary-elevated px-3 text-text-primary placeholder:text-text-tertiary focus:border-accent focus:bg-fill-primary",
  pill: pillClasses,
  search: pillClasses,
};

export const Input = React.forwardRef<HTMLInputElement, InputProps>(
  ({ className, variant = "default", inputSize = "md", ...props }, ref) => {
    return (
      <input
        ref={ref}
        className={cn(
          "flex w-full outline-none transition-colors duration-150 disabled:cursor-not-allowed disabled:opacity-60",
          sizeClasses[inputSize],
          variantClasses[variant],
          className,
        )}
        {...props}
      />
    );
  },
);
Input.displayName = "Input";
