import { X } from "lucide-react";
import { cn } from "../../lib/utils";
import { IconButton } from "./icon-button";

export interface DialogHeaderProps {
  title: string;
  closeLabel: string;
  onClose: () => void;
  closeTestId?: string;
  className?: string;
}

/**
 * Shared dialog header with a visible title and a frosted circular close
 * button. Composes the existing IconButton primitive.
 */
export function DialogHeader({
  title,
  closeLabel,
  onClose,
  closeTestId,
  className,
}: DialogHeaderProps) {
  return (
    <div className={cn("flex items-center gap-2", className)}>
      <h2 className="min-w-0 flex-1 truncate text-title-3-emphasized text-text-primary">
        {title}
      </h2>
      <IconButton
        icon={X}
        label={closeLabel}
        size={28}
        variant="elevated"
        testId={closeTestId}
        onClick={onClose}
        className="shadow-elevation-1"
      />
    </div>
  );
}
