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
        "relative inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-[11px] bg-zinc-900 text-white shadow-sm ring-1 ring-black/5 dark:bg-white dark:text-zinc-950 dark:ring-white/20",
        className,
      )}
    >
      <Sparkles
        className={cn("h-[18px] w-[18px]", iconClassName)}
        strokeWidth={2.1}
      />
      <span className="absolute -right-0.5 -top-0.5 h-2.5 w-2.5 rounded-full bg-gradient-to-br from-violet-400 via-fuchsia-500 to-amber-300 ring-2 ring-[#f6f6f4] dark:ring-zinc-950" />
    </span>
  );
}
