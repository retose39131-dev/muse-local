import * as React from "react";
import { cn } from "../../lib/utils";

export const Textarea = React.forwardRef<
  HTMLTextAreaElement,
  React.TextareaHTMLAttributes<HTMLTextAreaElement>
>(({ className, ...props }, ref) => {
  return (
    <textarea
      ref={ref}
      className={cn(
        "muse-scrollbar flex min-h-[96px] w-full resize-y rounded-16 border border-transparent bg-fill-secondary px-3 py-2.5 text-subheadline text-text-primary outline-none transition-colors duration-150 placeholder:text-text-tertiary focus:border-accent focus:bg-fill-primary disabled:cursor-not-allowed disabled:opacity-60",
        className,
      )}
      {...props}
    />
  );
});
Textarea.displayName = "Textarea";
