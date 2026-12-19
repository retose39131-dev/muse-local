import type { MouseEvent, ReactNode } from "react";
import { cn } from "../../lib/utils";

export interface ActivityRowProps {
  icon: ReactNode;
  title: string;
  meta?: string;
  timestamp?: string;
  highlight?: boolean;
  onClick?: () => void;
  testId?: string;
  dataRunId?: string;
  dataStatus?: string;
  dataRunKind?: string;
  trailing?: ReactNode;
  className?: string;
}

/**
 * 40×40 icon tile + 74px tall activity/scheduled row used in the drawer.
 */
export function ActivityRow({
  icon,
  title,
  meta,
  timestamp,
  highlight = false,
  onClick,
  testId,
  dataRunId,
  dataStatus,
  dataRunKind,
  trailing,
  className,
}: ActivityRowProps) {
  const content = (
    <>
      <span className="inline-flex size-10 shrink-0 items-center justify-center rounded-10 bg-fill-secondary text-text-primary">
        {icon}
      </span>
      <span className="flex min-w-0 flex-1 flex-col">
        <span className="truncate text-subheadline-medium leading-5 text-text-primary">
          {title}
        </span>
        {meta ? (
          <span className="truncate text-footnote leading-[18px] text-text-secondary">{meta}</span>
        ) : null}
        {timestamp ? (
          <span className="truncate text-caption-1 leading-4 tabular-nums text-text-secondary">
            {timestamp}
          </span>
        ) : null}
      </span>
    </>
  );
  return (
    <div className={cn("group relative -mx-2 flex items-center", className)}>
      <button
        type="button"
        data-testid={testId}
        data-run-id={dataRunId}
        data-status={dataStatus}
        data-run-kind={dataRunKind}
        onClick={onClick}
        className={cn(
          "flex min-h-[74px] w-[calc(100%+16px)] items-center gap-2 rounded-10 p-2 text-left transition-colors duration-150 hover:bg-fill-secondary",
          highlight && "bg-fill-secondary",
        )}
      >
        {content}
      </button>
      {trailing ? (
        <div className="absolute right-1 top-1/2 -translate-y-1/2">{trailing}</div>
      ) : null}
    </div>
  );
}

export interface ScheduledTaskRowProps {
  title: string;
  relative: string;
  cadence: string;
  icon?: ReactNode;
  scheduleType?: "cron" | "once";
  onClick?: (event: MouseEvent<HTMLButtonElement>) => void;
  testId?: string;
}

export function ScheduledTaskRow({
  title,
  relative,
  cadence,
  icon,
  scheduleType = "cron",
  onClick,
  testId = "drawer-routine-item",
}: ScheduledTaskRowProps) {
  return (
    <button
      type="button"
      data-testid={testId}
      data-schedule-type={scheduleType}
      onClick={onClick}
      className="-mx-2 flex min-h-[74px] w-[calc(100%+16px)] items-center gap-2 rounded-10 p-2 text-left transition-colors duration-150 hover:bg-fill-secondary"
    >
      <span className="inline-flex size-10 shrink-0 items-center justify-center rounded-10 bg-fill-secondary text-text-primary">
        {icon}
      </span>
      <span className="flex min-w-0 flex-1 flex-col">
        <span className="truncate text-subheadline-medium leading-5 text-text-primary">
          {title}
        </span>
        <span className="truncate text-footnote leading-[18px] text-text-secondary">
          {relative}
        </span>
        <span className="truncate text-caption-1 leading-4 text-text-secondary">{cadence}</span>
      </span>
    </button>
  );
}
