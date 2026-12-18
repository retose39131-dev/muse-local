import { cn } from "../../lib/utils";

export interface ProgressProps {
  value: number;
  label?: string;
  testId?: string;
  className?: string;
  tone?: "default" | "success" | "warning" | "danger";
}

export function Progress({
  value,
  label,
  testId,
  className,
  tone = "default",
}: ProgressProps) {
  const clamped = Math.max(0, Math.min(100, Math.round(value)));
  return (
    <div
      role="progressbar"
      aria-label={label}
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={clamped}
      data-testid={testId}
      className={cn(
        "h-1.5 w-full overflow-hidden rounded-full bg-fill-secondary",
        className,
      )}
    >
      <div
        style={{ width: `${clamped}%` }}
        className={cn(
          "h-full rounded-full transition-[width] duration-500 ease-out",
          tone === "default" && "bg-accent",
          tone === "success" && "bg-text-success",
          tone === "warning" && "bg-text-warning",
          tone === "danger" && "bg-text-destructive",
        )}
      />
    </div>
  );
}
