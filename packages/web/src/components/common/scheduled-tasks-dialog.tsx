import type { ComponentType } from "react";
import { Clock, X } from "lucide-react";
import { ModalDialog } from "../ui/modal-dialog";
import { IconButton } from "../ui/icon-button";

export interface ScheduledTaskItem {
  id: string;
  title: string;
  relative: string;
  cadence: string;
  icon?: ComponentType<{ className?: string }>;
}

export interface ScheduledTasksDialogProps {
  open: boolean;
  tasks: ScheduledTaskItem[];
  title: string;
  closeLabel: string;
  onClose: () => void;
}

export function ScheduledTasksDialog({
  open,
  tasks,
  title,
  closeLabel,
  onClose,
}: ScheduledTasksDialogProps) {
  if (!open) return null;
  return (
    <ModalDialog
      title={title}
      size="md"
      onClose={onClose}
      testId="scheduled-tasks-dialog"
      panelClassName="max-w-[512px] p-6 pt-5"
    >
      <div className="flex items-center justify-between gap-3">
        <h2 className="text-title-3-emphasized text-text-primary">{title}</h2>
        <IconButton
          icon={X}
          label={closeLabel}
          size={36}
          variant="elevated"
          testId="scheduled-tasks-close"
          onClick={onClose}
        />
      </div>
      <div className="mt-4 flex flex-col gap-1">
        {tasks.map((task) => {
          const Icon = task.icon ?? Clock;
          return (
            <div
              key={task.id}
              data-testid="scheduled-task-row"
              className="flex items-center gap-3 rounded-10 p-2"
            >
              <span className="inline-flex size-10 shrink-0 items-center justify-center rounded-10 bg-fill-secondary">
                <Icon className="size-[18px] text-text-primary" />
              </span>
              <span className="min-w-0 flex-1">
                <span className="block truncate text-subheadline-medium text-text-primary">
                  {task.title}
                </span>
                <span className="block truncate text-footnote text-text-secondary">
                  {task.relative}
                </span>
                <span className="block truncate text-caption-1 text-text-secondary">
                  {task.cadence}
                </span>
              </span>
            </div>
          );
        })}
      </div>
    </ModalDialog>
  );
}

