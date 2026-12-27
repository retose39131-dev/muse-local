import {
  forwardRef,
  type ButtonHTMLAttributes,
  type ComponentType,
} from "react";
import { cn } from "../../lib/utils";

export type IconButtonSize = 24 | 28 | 32 | 36;
export type IconButtonVariant = "plain" | "filled" | "elevated";

export interface IconButtonProps
  extends Omit<ButtonHTMLAttributes<HTMLButtonElement>, "children"> {
  icon: ComponentType<{ className?: string; "aria-hidden"?: boolean }>;
  label: string;
  size?: IconButtonSize;
  variant?: IconButtonVariant;
  testId?: string;
}

const sizeClasses: Record<IconButtonSize, string> = {
  24: "size-6",
  28: "size-7",
  32: "size-8",
  36: "size-9",
};

const iconSizeClasses: Record<IconButtonSize, string> = {
  24: "size-3.5",
  28: "size-4",
  32: "size-[18px]",
  36: "size-[21px]",
};

const variantClasses: Record<IconButtonVariant, string> = {
  plain:
    "bg-transparent text-text-secondary hover:bg-fill-secondary hover:text-text-primary",
  filled:
    "bg-fill-secondary-elevated text-text-primary hover:bg-fill-secondary-elevated-hover",
  elevated:
    "bg-fill-blur-thick text-text-primary shadow-elevation-1 backdrop-blur-[36px] hover:bg-fill-primary",
};

export const IconButton = forwardRef<HTMLButtonElement, IconButtonProps>(
  function IconButton(
    {
      icon: Icon,
      label,
      size = 32,
      variant = "plain",
      testId,
      className,
      type = "button",
      ...props
    },
    ref,
  ) {
    return (
      <button
        ref={ref}
        type={type}
        data-testid={testId}
        aria-label={label}
        title={props.title ?? label}
        className={cn(
          "inline-flex shrink-0 items-center justify-center rounded-full outline-none transition-colors duration-150 disabled:pointer-events-none disabled:opacity-40",
          sizeClasses[size],
          variantClasses[variant],
          className,
        )}
        {...props}
      >
        <Icon className={iconSizeClasses[size]} aria-hidden />
      </button>
    );
  },
);
IconButton.displayName = "IconButton";
