import type { HTMLAttributes } from "react";
import { cva, type VariantProps } from "class-variance-authority";
import { cn } from "../../lib/utils";

const badgeVariants = cva(
  "inline-flex items-center gap-1 rounded-full whitespace-nowrap font-medium [&_svg]:size-3 [&_svg]:shrink-0",
  {
    variants: {
      tone: {
        neutral: "bg-fill-secondary text-text-secondary",
        accent: "bg-accent-soft text-accent",
        success: "bg-status-success-tint text-text-success",
        warning:
          "bg-[color-mix(in_srgb,var(--text-warning)_12%,transparent)] text-text-warning",
        danger:
          "bg-[color-mix(in_srgb,var(--text-destructive)_10%,transparent)] text-text-destructive",
        outline: "border border-fill-divider bg-transparent text-text-secondary",
      },
      size: {
        sm: "px-2 py-0.5 text-caption-2",
        md: "px-2.5 py-1 text-caption-1",
      },
      framed: {
        true: "border border-[color-mix(in_srgb,currentColor_25%,transparent)]",
        false: "",
      },
    },
    defaultVariants: {
      tone: "neutral",
      size: "sm",
      framed: false,
    },
  },
);

export type BadgeTone = NonNullable<VariantProps<typeof badgeVariants>["tone"]>;

export interface BadgeProps
  extends HTMLAttributes<HTMLSpanElement>,
    VariantProps<typeof badgeVariants> {}

export function Badge({
  className,
  tone,
  size,
  framed,
  ...props
}: BadgeProps) {
  return (
    <span
      className={cn(badgeVariants({ tone, size, framed }), className)}
      {...props}
    />
  );
}
