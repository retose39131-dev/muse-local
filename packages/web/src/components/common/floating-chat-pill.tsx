import { Menu } from "lucide-react";
import { cn } from "../../lib/utils";
import { Button } from "../ui/button";

export interface FloatingChatPillProps {
  label: string;
  ariaLabel?: string;
  testId?: string;
  onClick: () => void;
  className?: string;
}

/**
 * Shared frosted glass "[≡ Chat]" pill used at the top-left of both full Main
 * Chat and the 411px Side-by-Side Chat column.
 */
export function FloatingChatPill({
  label,
  ariaLabel,
  testId,
  onClick,
  className,
}: FloatingChatPillProps) {
  return (
    <Button
      type="button"
      variant="ghost"
      size="default"
      data-testid={testId}
      aria-label={ariaLabel ?? label}
      title={ariaLabel ?? label}
      onClick={onClick}
      className={cn(
        "pointer-events-auto bg-fill-blur-thick text-text-primary shadow-elevation-1 backdrop-blur-[36px] hover:bg-fill-secondary",
        className,
      )}
    >
      <Menu data-icon="inline-start" strokeWidth={1.8} />
      <span>{label}</span>
    </Button>
  );
}
