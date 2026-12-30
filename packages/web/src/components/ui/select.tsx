import * as React from "react";
import { cva, type VariantProps } from "class-variance-authority";
import { ChevronDown } from "lucide-react";
import { cn } from "../../lib/utils";

const selectVariants = cva(
  "text-text-primary outline-none transition-colors duration-150 disabled:cursor-not-allowed disabled:opacity-60 aria-[invalid=true]:border-text-destructive",
  {
    variants: {
      variant: {
        outline:
          "flex h-9 w-full rounded-12 border border-fill-divider bg-fill-primary px-3 text-subheadline focus:border-accent focus:ring-2 focus:ring-ring/25",
        subtle:
          "h-9 rounded-12 border border-transparent bg-fill-secondary-elevated px-2.5 text-footnote focus:border-accent",
        inline:
          "appearance-none rounded-10 border-0 bg-transparent py-1.5 pl-2.5 pr-6 text-right text-subheadline text-text-primary shadow-none hover:bg-fill-secondary-elevated focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/40",
      },
    },
    defaultVariants: {
      variant: "outline",
    },
  },
);

export interface SelectProps
  extends React.SelectHTMLAttributes<HTMLSelectElement>,
    VariantProps<typeof selectVariants> {}

export const Select = React.forwardRef<HTMLSelectElement, SelectProps>(
  ({ className, variant = "outline", ...props }, ref) => {
    const resolvedVariant = variant ?? "outline";
    const selectElement = (
      <select
        ref={ref}
        className={cn(selectVariants({ variant: resolvedVariant }), className)}
        {...props}
      />
    );
    if (resolvedVariant === "inline") {
      return (
        <span className="relative inline-flex items-center">
          {selectElement}
          <ChevronDown
            aria-hidden="true"
            className="pointer-events-none absolute right-1.5 size-4 text-text-secondary"
          />
        </span>
      );
    }
    return selectElement;
  },
);
Select.displayName = "Select";
