import type { ReactNode } from "react";
import { cn } from "../../lib/utils";
import {
  DockedDiscussionPane,
  type DockedDiscussionPaneProps,
} from "./docked-discussion-pane";

export interface DockedDiscussionLayoutProps {
  discussion: DockedDiscussionPaneProps;
  children: ReactNode;
  overlays?: ReactNode;
  testId?: string;
  className?: string;
  stageClassName?: string;
}

/**
 * Pure presentational layout composing `<DockedDiscussionPane>` alongside a
 * main content stage, hiding the stage on mobile (`max-md:hidden`) while the
 * discussion pane is open.
 */
export function DockedDiscussionLayout({
  discussion,
  children,
  overlays,
  testId,
  className,
  stageClassName,
}: DockedDiscussionLayoutProps) {
  return (
    <div
      data-slot="docked-discussion-layout"
      data-discussion-open={discussion.open ? "true" : "false"}
      data-testid={testId}
      className={cn("flex min-h-full w-full", className)}
    >
      <DockedDiscussionPane {...discussion} />
      <div
        data-slot="docked-discussion-stage"
        className={cn(
          "min-w-0 flex-1",
          discussion.open && "max-md:hidden",
          stageClassName,
        )}
      >
        {children}
      </div>
      {overlays}
    </div>
  );
}
