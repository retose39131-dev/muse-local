import * as React from "react";
import { cn } from "../../lib/utils";
import { Input, type InputProps } from "./input";

export interface InputGroupProps extends React.HTMLAttributes<HTMLDivElement> {}

export function InputGroup({ className, ...props }: InputGroupProps) {
  return (
    <div
      className={cn("relative flex w-full items-center", className)}
      {...props}
    />
  );
}

export const InputGroupInput = React.forwardRef<
  HTMLInputElement,
  InputProps
>(({ className, ...props }, ref) => (
  <Input ref={ref} className={cn("flex-1 pr-11", className)} {...props} />
));
InputGroupInput.displayName = "InputGroupInput";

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
      className={cn(
        "absolute inset-y-0 flex items-center",
        align === "end" ? "right-1" : "left-1",
        className,
      )}
      {...props}
    />
  );
}
