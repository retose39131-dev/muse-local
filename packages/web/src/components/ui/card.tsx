import type { HTMLAttributes, ReactNode } from "react";
import { Slot } from "@radix-ui/react-slot";
import { cva, type VariantProps } from "class-variance-authority";
import { cn } from "../../lib/utils";

const cardVariants = cva("text-text-primary", {
  variants: {
    variant: {
      grouped: "rounded-16 bg-fill-secondary-elevated p-1.5",
      outlined: "rounded-16 border border-fill-divider bg-fill-primary",
      glass:
        "rounded-2xl border border-fill-divider bg-fill-primary backdrop-blur",
      elevated:
        "rounded-16 bg-fill-primary shadow-elevation-1",
      plain: "bg-transparent",
    },
  },
  defaultVariants: {
    variant: "outlined",
  },
});

export interface CardProps
  extends HTMLAttributes<HTMLDivElement>,
    VariantProps<typeof cardVariants> {
  asChild?: boolean;
}

export function Card({
  className,
  variant,
  asChild = false,
  ...props
}: CardProps) {
  const Comp = asChild ? Slot : "div";
  return (
    <Comp className={cn(cardVariants({ variant }), className)} {...props} />
  );
}

export function CardHeader({
  className,
  ...props
}: HTMLAttributes<HTMLDivElement>) {
  return <div className={cn("flex flex-col gap-1 p-4", className)} {...props} />;
}

export function CardTitle({
  className,
  ...props
}: HTMLAttributes<HTMLHeadingElement>) {
  return (
    <h3
      className={cn("text-body-emphasized text-text-primary", className)}
      {...props}
    />
  );
}

export function CardDescription({
  className,
  ...props
}: HTMLAttributes<HTMLParagraphElement>) {
  return (
    <p
      className={cn("text-subheadline text-text-secondary", className)}
      {...props}
    />
  );
}

export function CardContent({
  className,
  ...props
}: HTMLAttributes<HTMLDivElement>) {
  return <div className={cn("px-4 pb-4", className)} {...props} />;
}

export function CardFooter({
  className,
  ...props
}: HTMLAttributes<HTMLDivElement>) {
  return (
    <div
      className={cn("flex items-center gap-2 px-4 pb-4", className)}
      {...props}
    />
  );
}

export interface SectionCardProps
  extends Omit<HTMLAttributes<HTMLElement>, "title"> {
  title?: ReactNode;
  description?: ReactNode;
  icon?: ReactNode;
  action?: ReactNode;
  headingLevel?: "h2" | "h3";
  children?: ReactNode;
}

/**
 * The muted rounded grouping card used across Settings and workspace panels.
 */
export function SectionCard({
  title,
  description,
  icon,
  action,
  headingLevel = "h3",
  className,
  children,
  ...props
}: SectionCardProps) {
  const Heading = headingLevel;
  const hasHeader = Boolean(title || description || icon || action);
  return (
    <section
      className={cn(
        "rounded-16 bg-fill-secondary-elevated p-1.5 text-text-primary",
        className,
      )}
      {...props}
    >
      {hasHeader ? (
        <div className="flex items-start gap-3 px-2.5 py-2.5">
          {icon ? (
            <span className="inline-flex size-10 shrink-0 items-center justify-center rounded-12 bg-fill-primary text-text-primary">
              {icon}
            </span>
          ) : null}
          <div className="min-w-0 flex-1">
            {title ? (
              <Heading className="text-body-emphasized text-text-primary">
                {title}
              </Heading>
            ) : null}
            {description ? (
              <p className="mt-0.5 text-subheadline text-text-secondary">
                {description}
              </p>
            ) : null}
          </div>
          {action ? <div className="shrink-0">{action}</div> : null}
        </div>
      ) : null}
      {children ? (
        <div className={cn(hasHeader && "mt-1")}>{children}</div>
      ) : null}
    </section>
  );
}

export { cardVariants };
