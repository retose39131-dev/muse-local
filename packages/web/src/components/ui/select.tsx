import * as React from "react";
import { cva, type VariantProps } from "class-variance-authority";
import { cn } from "../../lib/utils";

const selectVariants = cva(
  "h-9 border text-text-primary outline-none transition-colors duration-150 focus:border-accent disabled:cursor-not-allowed disabled:opacity-60",
  {
    variants: {
      variant: {
        subtle:
          "rounded-12 border-transparent bg-fill-secondary-elevated px-2.5 text-footnote",
        outline:
          "flex w-full rounded-xl border-fill-divider bg-fill-primary px-3 text-sm focus:ring-2 focus:ring-accent/25",
      },
    },
    defaultVariants: {
      variant: "subtle",
    },
  },
);

export interface SelectProps
  extends React.SelectHTMLAttributes<HTMLSelectElement>,
    VariantProps<typeof selectVariants> {}

export const Select = React.forwardRef<HTMLSelectElement, SelectProps>(
  ({ className, variant, ...props }, ref) => {
    return (
      <select
        ref={ref}
        className={cn(selectVariants({ variant }), className)}
        {...props}
      />
    );
  },
);
Select.displayName = "Select";
