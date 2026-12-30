import * as React from "react";
import { Slot } from "@radix-ui/react-slot";
import { cva, type VariantProps } from "class-variance-authority";
import { cn } from "../../lib/utils";

const primaryVariant =
  "bg-[var(--accent-action)] text-accent-foreground hover:bg-[color-mix(in_srgb,var(--accent-action)_88%,black)]";
const dangerVariant =
  "bg-[var(--text-destructive)] text-destructive-foreground hover:bg-[color-mix(in_srgb,var(--text-destructive)_88%,black)]";

const buttonVariants = cva(
  "inline-flex shrink-0 items-center justify-center gap-1.5 whitespace-nowrap rounded-full text-subheadline-medium outline-none transition-colors duration-150 focus-visible:ring-2 focus-visible:ring-[color-mix(in_srgb,var(--accent)_55%,transparent)] focus-visible:ring-offset-2 focus-visible:ring-offset-bg-primary disabled:pointer-events-none disabled:opacity-45 [&_svg]:pointer-events-none [&_svg]:shrink-0",
  {
    variants: {
      variant: {
        default: primaryVariant,
        primary: primaryVariant,
        secondary:
          "bg-fill-secondary-elevated text-text-primary hover:bg-fill-secondary-elevated-hover",
        ghost:
          "bg-transparent text-text-secondary hover:bg-fill-secondary hover:text-text-primary",
        "ghost-destructive":
          "bg-transparent text-text-destructive hover:bg-fill-secondary",
        outline:
          "border border-fill-divider bg-fill-primary text-text-primary hover:bg-fill-secondary",
        danger: dangerVariant,
        destructive: dangerVariant,
        link: "bg-transparent px-0 text-accent hover:text-[var(--accent-hover)] hover:underline",
      },
      size: {
        default: "h-9 px-3.5 [&_svg:not([class*='size-'])]:size-4",
        sm: "h-8 px-3 text-footnote-medium [&_svg:not([class*='size-'])]:size-3.5",
        lg: "h-11 px-4 [&_svg:not([class*='size-'])]:size-4",
        icon: "size-9 p-0 [&_svg:not([class*='size-'])]:size-4",
        "icon-sm": "size-7 p-0 [&_svg:not([class*='size-'])]:size-3.5",
      },
    },
    defaultVariants: {
      variant: "primary",
      size: "default",
    },
  },
);

export interface ButtonProps
  extends React.ButtonHTMLAttributes<HTMLButtonElement>,
    VariantProps<typeof buttonVariants> {
  asChild?: boolean;
}

export const Button = React.forwardRef<HTMLButtonElement, ButtonProps>(
  ({ className, variant, size, asChild = false, ...props }, ref) => {
    const Comp = asChild ? Slot : "button";
    return (
      <Comp
        ref={ref}
        className={cn(buttonVariants({ variant, size }), className)}
        {...props}
      />
    );
  },
);
Button.displayName = "Button";
