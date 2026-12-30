import { Sparkles } from "lucide-react";
import { cn } from "../lib/utils";

export function BrandMark({
  className,
  iconClassName,
}: {
  className?: string;
  iconClassName?: string;
}) {
  return (
    <span
      aria-hidden="true"
      className={cn(
        "relative inline-flex size-9 shrink-0 items-center justify-center rounded-[11px] bg-fill-inverted text-primary-foreground shadow-sm ring-1 ring-fill-divider",
        className,
      )}
    >
      <Sparkles className={cn("size-[18px]", iconClassName)} strokeWidth={2.1} />
      <span className="absolute -right-0.5 -top-0.5 size-2.5 rounded-full bg-accent ring-2 ring-fill-primary" />
    </span>
  );
}
