import { cn } from "../../lib/utils";

export interface DateSeparatorProps {
  label: string;
  className?: string;
}

/**
 * Centered date divider between chat message groups from different calendar
 * days (for example "今天 10:59" or "12月17日 14:20").
 */
export function DateSeparator({ label, className }: DateSeparatorProps) {
  return (
    <div
      data-testid="date-separator"
      role="separator"
      aria-label={label}
      className={cn(
        "flex items-center justify-center py-1 text-caption-1 text-text-tertiary",
        className,
      )}
    >
      <span className="rounded-full bg-fill-secondary px-2.5 py-0.5">{label}</span>
    </div>
  );
}
